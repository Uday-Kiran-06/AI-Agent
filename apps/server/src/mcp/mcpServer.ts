import crypto from 'node:crypto';
import type { Express, Request, Response } from 'express';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import {
  AddToCartInputSchema,
  CancelOrderInputSchema,
  GetMenuInputSchema,
  PlaceOrderInputSchema,
  PreviewOrderInputSchema,
  RemoveFromCartInputSchema,
  SearchRestaurantsInputSchema,
  TrackOrderInputSchema,
  UpdateCartItemInputSchema,
  type AuthenticatedUser,
} from '@twiggy/contracts';
import { z } from 'zod';
import { extractBearerToken } from '../auth/authMiddleware.js';
import { verifyBearerToken } from '../auth/authService.js';
import {
  addToCart,
  cancelOrder,
  clearCart,
  getMenu,
  getUserPreferences,
  placeOrder,
  previewOrder,
  searchRestaurants,
  trackOrder,
  updateCartItem,
  viewCart,
} from '../commerce/commerceService.js';
import { CommerceError } from '../guardrails/guardrails.js';

function toolSuccess(data: unknown) {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }],
  };
}

function toolFailure(err: unknown) {
  const payload =
    err instanceof CommerceError
      ? { error: err.code, message: err.message, details: err.details }
      : { error: 'INTERNAL_ERROR', message: err instanceof Error ? err.message : String(err) };
  return {
    isError: true,
    content: [{ type: 'text' as const, text: JSON.stringify(payload, null, 2) }],
  };
}

export function createMcpServerForUser(user: AuthenticatedUser): McpServer {
  const server = new McpServer({
    name: 'twiggy-genie-mcp',
    version: '2.0.0',
  });

  // 1. Mandatory: search_restaurants
  server.tool(
    'search_restaurants',
    'Search open restaurants and safe dishes in a city using user dietary/allergen constraints and request filters.',
    SearchRestaurantsInputSchema.shape,
    async (args) => {
      try {
        const restaurants = await searchRestaurants(user, args);
        return toolSuccess({ count: restaurants.length, restaurants });
      } catch (err) {
        return toolFailure(err);
      }
    }
  );

  // 2. Mandatory: get_menu
  server.tool(
    'get_menu',
    'Retrieve restaurant menu items with dietary compatibility, allergen safety flags, and delivery ETA.',
    GetMenuInputSchema.shape,
    async (args) => {
      try {
        const menu = await getMenu(user, args.restaurant_id, args);
        return toolSuccess(menu);
      } catch (err) {
        return toolFailure(err);
      }
    }
  );

  // 3. Mandatory: add_to_cart
  server.tool(
    'add_to_cart',
    'Add a dish to the authenticated user cart. Enforces open restaurant, diet, and allergen guardrails in code.',
    AddToCartInputSchema.shape,
    async (args) => {
      try {
        const cart = await addToCart(user, args);
        return toolSuccess(cart);
      } catch (err) {
        return toolFailure(err);
      }
    }
  );

  // 4. Mandatory: view_cart
  server.tool(
    'view_cart',
    'View the authenticated user current cart with item quantities, subtotal, fees, taxes, total, budget status, and ETA.',
    {},
    async () => {
      try {
        return toolSuccess(await viewCart(user));
      } catch (err) {
        return toolFailure(err);
      }
    }
  );

  // 5. Mandatory: preview_order
  server.tool(
    'preview_order',
    'Validate the current cart and generate a short-lived confirmation_id bound to cart revision and total.',
    PreviewOrderInputSchema.shape,
    async (args) => {
      try {
        return toolSuccess(
          await previewOrder(user, {
            highValueAcknowledged: args.high_value_acknowledged,
            budgetLimitInr: args.budget_limit_inr,
          })
        );
      } catch (err) {
        return toolFailure(err);
      }
    }
  );

  // 6. Mandatory: place_order
  server.tool(
    'place_order',
    'Place an order atomically. Requires a valid, unexpired confirmation_id from preview_order.',
    PlaceOrderInputSchema.shape,
    async (args) => {
      try {
        const order = await placeOrder(user, args);
        return toolSuccess(order);
      } catch (err) {
        return toolFailure(err);
      }
    }
  );

  // 7. Mandatory: track_order
  server.tool(
    'track_order',
    'Track the authenticated user order status and status transition history.',
    TrackOrderInputSchema.shape,
    async (args) => {
      try {
        const result = await trackOrder(user, args.order_id);
        return toolSuccess({ orders: Array.isArray(result) ? result : [result] });
      } catch (err) {
        return toolFailure(err);
      }
    }
  );

  // 8. Mandatory: cancel_order
  server.tool(
    'cancel_order',
    'Cancel an eligible order owned by the authenticated user before OUT_FOR_DELIVERY.',
    CancelOrderInputSchema.shape,
    async (args) => {
      try {
        return toolSuccess(await cancelOrder(user, args.order_id, args.reason));
      } catch (err) {
        return toolFailure(err);
      }
    }
  );

  // Additional multi-turn & preference tools
  server.tool(
    'update_cart_item',
    'Update quantity of a dish in the cart (quantity=0 removes it).',
    UpdateCartItemInputSchema.shape,
    async (args) => {
      try {
        return toolSuccess(await updateCartItem(user, args.dish_id, args.quantity));
      } catch (err) {
        return toolFailure(err);
      }
    }
  );

  server.tool(
    'remove_from_cart',
    'Remove a dish completely from the cart.',
    RemoveFromCartInputSchema.shape,
    async (args) => {
      try {
        return toolSuccess(await updateCartItem(user, args.dish_id, 0));
      } catch (err) {
        return toolFailure(err);
      }
    }
  );

  server.tool('clear_cart', 'Clear all items from the current cart.', {}, async () => {
    try {
      return toolSuccess(await clearCart(user));
    } catch (err) {
      return toolFailure(err);
    }
  });

  server.tool(
    'get_order_history',
    'Retrieve recent orders for the authenticated user.',
    { limit: z.number().int().min(1).max(20).optional() },
    async () => {
      try {
        const orders = await trackOrder(user);
        return toolSuccess({ orders });
      } catch (err) {
        return toolFailure(err);
      }
    }
  );

  server.tool(
    'get_user_preferences',
    'Retrieve user dietary restrictions, allergens, budget, and learned preferences from past orders.',
    {},
    async () => {
      try {
        return toolSuccess(await getUserPreferences(user));
      } catch (err) {
        return toolFailure(err);
      }
    }
  );

  return server;
}

const activeSessions = new Map<
  string,
  { transport: StreamableHTTPServerTransport; userId: string }
>();

async function authenticateMcpRequest(req: Request, res: Response): Promise<AuthenticatedUser | null> {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({
      jsonrpc: '2.0',
      error: { code: -32001, message: 'Unauthorized: Missing Bearer token' },
      id: null,
    });
    return null;
  }
  const user = await verifyBearerToken(token);
  if (!user) {
    res.status(401).json({
      jsonrpc: '2.0',
      error: { code: -32001, message: 'Unauthorized: Invalid or expired Bearer token' },
      id: null,
    });
    return null;
  }
  return user;
}

export function mountMcpRoutes(app: Express) {
  app.post('/mcp', async (req: Request, res: Response) => {
    const user = await authenticateMcpRequest(req, res);
    if (!user) return;

    const sessionId = req.headers['mcp-session-id'] as string | undefined;
    if (sessionId && activeSessions.has(sessionId)) {
      const entry = activeSessions.get(sessionId)!;
      if (entry.userId !== user.id) {
        res.status(403).json({
          jsonrpc: '2.0',
          error: { code: -32003, message: 'Forbidden: Session belongs to another user' },
          id: null,
        });
        return;
      }
      await entry.transport.handleRequest(req, res, req.body);
      return;
    }

    const server = createMcpServerForUser(user);
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: () => crypto.randomUUID(),
      onsessioninitialized: (sid) => {
        activeSessions.set(sid, { transport, userId: user.id });
      },
    });

    transport.onclose = () => {
      if (transport.sessionId) {
        activeSessions.delete(transport.sessionId);
      }
    };

    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  });

  app.get('/mcp', async (req: Request, res: Response) => {
    const user = await authenticateMcpRequest(req, res);
    if (!user) return;

    const sessionId = req.headers['mcp-session-id'] as string | undefined;
    if (!sessionId || !activeSessions.has(sessionId)) {
      res.status(400).json({ error: 'Invalid or missing mcp-session-id' });
      return;
    }
    const entry = activeSessions.get(sessionId)!;
    if (entry.userId !== user.id) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }
    await entry.transport.handleRequest(req, res);
  });

  app.delete('/mcp', async (req: Request, res: Response) => {
    const user = await authenticateMcpRequest(req, res);
    if (!user) return;

    const sessionId = req.headers['mcp-session-id'] as string | undefined;
    if (sessionId && activeSessions.has(sessionId)) {
      const entry = activeSessions.get(sessionId)!;
      if (entry.userId === user.id) {
        await entry.transport.close();
        activeSessions.delete(sessionId);
      }
    }
    res.status(200).json({ closed: true });
  });
}
