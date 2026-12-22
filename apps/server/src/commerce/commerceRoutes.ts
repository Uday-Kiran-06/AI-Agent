import crypto from 'node:crypto';
import type { Express, Response } from 'express';
import {
  AddToCartInputSchema,
  CancelOrderInputSchema,
  DietSchema,
  PlaceOrderInputSchema,
  PreviewOrderInputSchema,
  SearchRestaurantsInputSchema,
  UpdateCartItemInputSchema,
} from '@twiggy/contracts';
import { getConfig } from '@twiggy/config';
import { getPrisma } from '@twiggy/database';
import { normalizeAllergens } from '@twiggy/shared';
import { requireAuth } from '../auth/authMiddleware.js';
import { CommerceError } from '../guardrails/guardrails.js';
import { sseBus } from '../realtime/sseBus.js';
import {
  addToCart,
  cancelOrder,
  clearCart,
  getMenu,
  getUserPreferences,
  listFavorites,
  placeOrder,
  previewOrder,
  searchRestaurants,
  toggleFavorite,
  trackOrder,
  updateCartItem,
  viewCart,
} from './commerceService.js';

function handleCommerceError(res: Response, err: unknown) {
  if (err instanceof CommerceError) {
    res.status(err.httpStatus).json({ error: err.code, message: err.message, details: err.details });
    return;
  }
  res.status(500).json({
    error: 'INTERNAL_ERROR',
    message: err instanceof Error ? err.message : 'Unexpected commerce error.',
  });
}

export function mountCommerceRoutes(app: Express) {
  // Search restaurants
  app.get('/api/restaurants', requireAuth, async (req, res) => {
    const parsed = SearchRestaurantsInputSchema.safeParse({
      city: typeof req.query.city === 'string' ? req.query.city : undefined,
      cuisine: typeof req.query.cuisine === 'string' ? req.query.cuisine : undefined,
      query: typeof req.query.query === 'string' ? req.query.query : undefined,
      veg_only: req.query.veg_only === 'true',
      jain_only: req.query.jain_only === 'true',
      spice_level: typeof req.query.spice_level === 'string' ? req.query.spice_level : undefined,
      max_price_inr: req.query.max_price ? Number(req.query.max_price) : undefined,
      min_rating: req.query.min_rating ? Number(req.query.min_rating) : undefined,
      max_eta_minutes: req.query.max_eta ? Number(req.query.max_eta) : undefined,
      open_only: req.query.open_only !== 'false',
      limit: req.query.limit ? Number(req.query.limit) : 12,
    });
    if (!parsed.success) {
      res.status(400).json({ error: 'INVALID_QUERY', details: parsed.error.flatten() });
      return;
    }
    try {
      const restaurants = await searchRestaurants(req.user!, parsed.data);
      res.json({ restaurants });
    } catch (err) {
      handleCommerceError(res, err);
    }
  });

  // Restaurant details & menu
  app.get('/api/restaurants/:id/menu', requireAuth, async (req, res) => {
    try {
      const menu = await getMenu(req.user!, String(req.params.id), {
        query: typeof req.query.query === 'string' ? req.query.query : undefined,
        max_price_inr: req.query.max_price ? Number(req.query.max_price) : undefined,
        include_unsafe: req.query.include_unsafe === 'true',
      });
      res.json(menu);
    } catch (err) {
      handleCommerceError(res, err);
    }
  });

  // Contextual Recommendations (Time-of-day + Live Weather + Preferences + Usual Order)
  app.get('/api/recommendations', requireAuth, async (req, res) => {
    try {
      const hour = new Date().getHours();
      const period =
        hour >= 6 && hour < 11
          ? 'breakfast'
          : hour >= 11 && hour < 16
          ? 'lunch'
          : hour >= 16 && hour < 19
          ? 'snack'
          : 'dinner';

      const CITY_COORDS: Record<string, { lat: number; lng: number }> = {
        Bengaluru: { lat: 12.9716, lng: 77.5946 },
        Mumbai: { lat: 19.076, lng: 72.8777 },
        Delhi: { lat: 28.6139, lng: 77.209 },
        Hyderabad: { lat: 17.385, lng: 78.4867 },
        Chennai: { lat: 13.0827, lng: 80.2707 },
        Pune: { lat: 18.5204, lng: 73.8567 },
      };

      const wmoToCondition = (code: number): string => {
        if (code === 0) return 'Clear';
        if (code <= 3) return 'Partly Cloudy';
        if (code <= 48) return 'Foggy';
        if (code <= 67 || (code >= 80 && code <= 82)) return 'Rainy';
        if (code >= 95) return 'Thunderstorm';
        return 'Cloudy';
      };

      let weather: { available: boolean; condition?: string; tempC?: number } = { available: false };
      const weatherKey = getConfig().WEATHER_API_KEY;
      if (weatherKey) {
        try {
          const wRes = await fetch(
            `https://api.openweathermap.org/data/2.5/weather?q=${encodeURIComponent(req.user!.city)},IN&units=metric&appid=${weatherKey}`,
            { signal: AbortSignal.timeout(3000) }
          );
          if (wRes.ok) {
            const wData = (await wRes.json()) as { weather?: Array<{ main: string }>; main?: { temp: number } };
            weather = {
              available: true,
              condition: wData.weather?.[0]?.main,
              tempC: wData.main?.temp !== undefined ? Math.round(wData.main.temp) : undefined,
            };
          }
        } catch {
          weather = { available: false };
        }
      }

      if (!weather.available) {
        const coords = CITY_COORDS[req.user!.city] ?? CITY_COORDS.Bengaluru;
        try {
          const omRes = await fetch(
            `https://api.open-meteo.com/v1/forecast?latitude=${coords.lat}&longitude=${coords.lng}&current=temperature_2m,weather_code`,
            { signal: AbortSignal.timeout(2500) }
          );
          if (omRes.ok) {
            const omData = (await omRes.json()) as {
              current?: { temperature_2m?: number; weather_code?: number };
            };
            if (omData.current?.temperature_2m !== undefined) {
              weather = {
                available: true,
                tempC: Math.round(omData.current.temperature_2m),
                condition: wmoToCondition(omData.current.weather_code ?? 0),
              };
            }
          }
        } catch {
          weather = { available: false };
        }
      }

      const isRainy = weather.condition === 'Rainy' || weather.condition === 'Thunderstorm';
      const isHot = (weather.tempC ?? 25) >= 31;
      const cravingTip = isRainy
        ? `Rainy ${period} in ${req.user!.city} — warm comfort food hits best`
        : isHot
        ? `Warm ${weather.tempC}°C in ${req.user!.city} — try something refreshing or light`
        : `${period.charAt(0).toUpperCase() + period.slice(1)} pick in ${req.user!.city}`;
      const suggestedPrompt = isRainy
        ? 'Order hot spicy snacks or chai under ₹300'
        : isHot && period === 'snack'
        ? 'Order cold coffee or ice cream under ₹250'
        : period === 'breakfast'
        ? 'Order dosa or idli for breakfast under ₹250'
        : period === 'lunch'
        ? 'Order a quick lunch meal under ₹350'
        : period === 'snack'
        ? 'Order evening snacks under ₹250'
        : 'Order dinner under ₹400';

      const restaurants = await searchRestaurants(req.user!, {
        city: req.user!.city,
        limit: 6,
      });
      const prefs = await getUserPreferences(req.user!);

      const prisma = await getPrisma();
      const recentOrder = await prisma.order.findFirst({
        where: { userId: req.user!.id, status: { not: 'CANCELLED' } },
        orderBy: { createdAt: 'desc' },
        include: {
          items: { take: 1, select: { dishName: true, pricePaise: true } },
        },
      });
      const usualOrder =
        recentOrder && recentOrder.items[0]
          ? {
              restaurantName: recentOrder.restaurantName,
              dishName: recentOrder.items[0].dishName,
              priceInr: Math.round(recentOrder.items[0].pricePaise / 100),
            }
          : null;

      res.json({
        period,
        weather,
        cravingTip,
        suggestedPrompt,
        usualOrder,
        preferences: prefs,
        restaurants,
      });
    } catch (err) {
      handleCommerceError(res, err);
    }
  });

  // Favorites
  app.get('/api/favorites', requireAuth, async (req, res) => {
    try {
      res.json({ favorites: await listFavorites(req.user!) });
    } catch (err) {
      handleCommerceError(res, err);
    }
  });

  app.post('/api/favorites/:restaurantId', requireAuth, async (req, res) => {
    try {
      res.json(await toggleFavorite(req.user!, String(req.params.restaurantId)));
    } catch (err) {
      handleCommerceError(res, err);
    }
  });

  // Cart endpoints
  app.get('/api/cart', requireAuth, async (req, res) => {
    try {
      res.json(await viewCart(req.user!));
    } catch (err) {
      handleCommerceError(res, err);
    }
  });

  app.post('/api/cart/items', requireAuth, async (req, res) => {
    const parsed = AddToCartInputSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'INVALID_PAYLOAD', details: parsed.error.flatten() });
      return;
    }
    try {
      res.json(await addToCart(req.user!, parsed.data));
    } catch (err) {
      handleCommerceError(res, err);
    }
  });

  app.patch('/api/cart/items/:dishId', requireAuth, async (req, res) => {
    const parsed = UpdateCartItemInputSchema.safeParse({
      dish_id: req.params.dishId,
      quantity: req.body?.quantity,
    });
    if (!parsed.success) {
      res.status(400).json({ error: 'INVALID_PAYLOAD', details: parsed.error.flatten() });
      return;
    }
    try {
      res.json(await updateCartItem(req.user!, parsed.data.dish_id, parsed.data.quantity));
    } catch (err) {
      handleCommerceError(res, err);
    }
  });

  app.delete('/api/cart', requireAuth, async (req, res) => {
    try {
      res.json(await clearCart(req.user!));
    } catch (err) {
      handleCommerceError(res, err);
    }
  });

  // Order Preview & Placement
  app.post('/api/orders/preview', requireAuth, async (req, res) => {
    const parsed = PreviewOrderInputSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'INVALID_PAYLOAD', details: parsed.error.flatten() });
      return;
    }
    try {
      res.json(
        await previewOrder(req.user!, {
          highValueAcknowledged: parsed.data.high_value_acknowledged,
          budgetLimitInr: parsed.data.budget_limit_inr,
        })
      );
    } catch (err) {
      handleCommerceError(res, err);
    }
  });

  app.post('/api/orders', requireAuth, async (req, res) => {
    const parsed = PlaceOrderInputSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'INVALID_PAYLOAD', details: parsed.error.flatten() });
      return;
    }
    try {
      const order = await placeOrder(req.user!, parsed.data);
      res.status(201).json(order);
    } catch (err) {
      handleCommerceError(res, err);
    }
  });

  // Live SSE Order Updates
  app.get('/api/orders/stream', requireAuth, (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    const userId = req.user!.id;
    const onOrder = (payload: unknown) => {
      res.write(`event: order_update\ndata: ${JSON.stringify(payload)}\n\n`);
    };

    sseBus.on(`order:${userId}`, onOrder);
    const heartbeat = setInterval(() => res.write(': ping\n\n'), 15000);

    req.on('close', () => {
      clearInterval(heartbeat);
      sseBus.off(`order:${userId}`, onOrder);
    });
  });

  app.get('/api/orders', requireAuth, async (req, res) => {
    try {
      res.json({ orders: await trackOrder(req.user!) });
    } catch (err) {
      handleCommerceError(res, err);
    }
  });

  app.get('/api/orders/:id', requireAuth, async (req, res) => {
    try {
      res.json(await trackOrder(req.user!, String(req.params.id)));
    } catch (err) {
      handleCommerceError(res, err);
    }
  });

  app.post('/api/orders/:id/cancel', requireAuth, async (req, res) => {
    const parsed = CancelOrderInputSchema.safeParse({
      order_id: req.params.id,
      reason: req.body?.reason,
    });
    if (!parsed.success) {
      res.status(400).json({ error: 'INVALID_PAYLOAD' });
      return;
    }
    try {
      res.json(await cancelOrder(req.user!, parsed.data.order_id, parsed.data.reason));
    } catch (err) {
      handleCommerceError(res, err);
    }
  });

  // Group Orders (Bonus Feature with Participant-Level Diet/Allergen Enforcement)
  app.post('/api/group-orders', requireAuth, async (req, res) => {
    const prisma = await getPrisma();
    const code = crypto.randomBytes(4).toString('hex').toUpperCase();
    const group = await prisma.groupOrder.create({
      data: {
        code,
        hostUserId: req.user!.id,
        city: req.user!.city,
        status: 'OPEN',
      },
    });
    res.status(201).json({ code: group.code, city: group.city, share_path: `/group/${group.code}` });
  });

  app.get('/api/group-orders/:code', async (req, res) => {
    const prisma = await getPrisma();
    const group = await prisma.groupOrder.findUnique({
      where: { code: String(req.params.code).toUpperCase() },
      include: { members: true },
    });
    if (!group) {
      res.status(404).json({ error: 'GROUP_NOT_FOUND', message: 'Group order not found.' });
      return;
    }
    res.json({
      code: group.code,
      city: group.city,
      status: group.status,
      members: group.members.map((m) => ({
        id: m.id,
        guestName: m.guestName,
        diet: m.diet,
        allergens: m.allergens,
        items: m.itemsJson,
      })),
    });
  });

  app.post('/api/group-orders/:code/items', async (req, res) => {
    const prisma = await getPrisma();
    const group = await prisma.groupOrder.findUnique({
      where: { code: String(req.params.code).toUpperCase() },
    });
    if (!group || group.status !== 'OPEN') {
      res.status(404).json({ error: 'GROUP_NOT_FOUND', message: 'Open group order not found.' });
      return;
    }

    const guestName = String(req.body?.guest_name || '').trim();
    const dishId = String(req.body?.dish_id || '').trim();
    const quantity = Number(req.body?.quantity || 1);
    const dietParsed = DietSchema.safeParse(req.body?.diet || 'veg');
    const guestDiet = dietParsed.success ? dietParsed.data : 'veg';
    const guestAllergens = normalizeAllergens(Array.isArray(req.body?.allergens) ? req.body.allergens : []);

    if (!guestName || !dishId) {
      res.status(400).json({ error: 'INVALID_PAYLOAD', message: 'guest_name and dish_id are required.' });
      return;
    }

    const dish = await prisma.menuItem.findFirst({
      where: { externalId: dishId },
      include: { allergens: { include: { allergen: true } }, restaurant: true },
    });
    if (!dish) {
      res.status(404).json({ error: 'DISH_NOT_FOUND' });
      return;
    }

    // Enforce participant-level dietary & allergen restrictions!
    try {
      const { assertDietCompatible, assertAllergenSafe, assertRestaurantOpen } = await import(
        '../guardrails/guardrails.js'
      );
      assertRestaurantOpen(dish.restaurant.name, dish.restaurant.isOpen, dish.restaurant.openHours);
      assertDietCompatible(guestDiet, dish.name, dish.diet, dish.isJain);
      assertAllergenSafe(
        guestAllergens,
        dish.name,
        dish.allergens.map((a) => a.allergen.name),
        dish.allergenVerified
      );
    } catch (err) {
      handleCommerceError(res, err);
      return;
    }

    const member = await prisma.groupOrderMember.create({
      data: {
        groupOrderId: group.id,
        guestName,
        diet: guestDiet,
        allergens: guestAllergens,
        itemsJson: [{ dishId: dish.externalId, dishName: dish.name, pricePaise: dish.pricePaise, quantity }],
      },
    });
    res.status(201).json({ ok: true, memberId: member.id });
  });

  app.post('/api/group-orders/:code/import', requireAuth, async (req, res) => {
    const prisma = await getPrisma();
    const group = await prisma.groupOrder.findUnique({
      where: { code: String(req.params.code).toUpperCase() },
      include: { members: true },
    });
    if (!group || group.hostUserId !== req.user!.id) {
      res.status(403).json({ error: 'FORBIDDEN', message: 'Only the group host can import & checkout.' });
      return;
    }

    const imported: string[] = [];
    const skipped: Array<{ dishId: string; guestName: string; reason: string }> = [];

    for (const m of group.members) {
      const items = (m.itemsJson as Array<{ dishId: string; quantity: number }>) || [];
      for (const it of items) {
        try {
          await addToCart(req.user!, {
            dish_id: it.dishId,
            quantity: it.quantity,
            added_by: m.guestName,
          });
          imported.push(it.dishId);
        } catch (err) {
          skipped.push({
            dishId: it.dishId,
            guestName: m.guestName,
            reason: err instanceof Error ? err.message : String(err),
          });
        }
      }
    }

    res.json({ imported, skipped, cart: await viewCart(req.user!) });
  });
}
