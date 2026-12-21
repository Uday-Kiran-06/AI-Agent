import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { redactSensitive } from '@twiggy/shared';

export interface McpToolTrace {
  tool: string;
  label: string;
  args: Record<string, unknown>;
  result: unknown;
  durationMs: number;
  success: boolean;
  blockedByGuardrail?: string;
}

const TOOL_LABELS: Record<string, string> = {
  search_restaurants: 'Searching restaurants',
  get_menu: 'Checking menu & dietary safety',
  add_to_cart: 'Updating your cart',
  update_cart_item: 'Updating item quantity',
  remove_from_cart: 'Removing item from cart',
  clear_cart: 'Clearing cart',
  view_cart: 'Checking your cart',
  preview_order: 'Preparing order preview',
  place_order: 'Placing order',
  track_order: 'Checking live order status',
  cancel_order: 'Cancelling order',
  get_order_history: 'Checking order history',
  get_user_preferences: 'Loading your preferences',
};

export class AuthenticatedMcpClient {
  private client: Client | null = null;
  private transport: StreamableHTTPClientTransport | null = null;

  constructor(
    private readonly mcpUrl: string,
    private readonly bearerToken: string
  ) {}

  async connect() {
    if (this.client) return;
    this.transport = new StreamableHTTPClientTransport(new URL(this.mcpUrl), {
      requestInit: {
        headers: {
          Authorization: `Bearer ${this.bearerToken}`,
        },
      },
    });
    this.client = new Client({ name: 'twiggy-genie-agent', version: '2.0.0' });
    await this.client.connect(this.transport);
  }

  async listTools() {
    await this.connect();
    return await this.client!.listTools();
  }

  async callTool(
    name: string,
    args: Record<string, unknown>
  ): Promise<{ ok: boolean; data: unknown; trace: McpToolTrace }> {
    await this.connect();
    const start = Date.now();
    const label = TOOL_LABELS[name] || `Running ${name}`;

    try {
      const res = await this.client!.callTool({ name, arguments: args });
      const textPart = Array.isArray(res.content)
        ? (res.content.find((c: { type: string }) => c.type === 'text') as { text?: string } | undefined)
        : undefined;
      let parsed: unknown = textPart?.text ?? res;
      if (typeof parsed === 'string') {
        try {
          parsed = JSON.parse(parsed);
        } catch {
          // keep text
        }
      }

      const isError = Boolean(res.isError);
      const errObj = isError && typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : null;
      const errCode = errObj?.error ? String(errObj.error) : undefined;
      const blocked =
        errCode &&
        [
          'ALLERGEN_VIOLATION',
          'UNKNOWN_ALLERGEN_RISK',
          'DIET_VIOLATION',
          'RESTAURANT_CLOSED',
          'HIGH_VALUE_CONFIRMATION_REQUIRED',
          'CONFIRMATION_REQUIRED',
        ].includes(errCode)
          ? errCode
          : undefined;

      const trace: McpToolTrace = {
        tool: name,
        label,
        args: redactSensitive(args) as Record<string, unknown>,
        result: redactSensitive(parsed),
        durationMs: Date.now() - start,
        success: !isError,
        blockedByGuardrail: blocked,
      };

      return { ok: !isError, data: parsed, trace };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const trace: McpToolTrace = {
        tool: name,
        label,
        args: redactSensitive(args) as Record<string, unknown>,
        result: { error: 'MCP_CALL_FAILED', message },
        durationMs: Date.now() - start,
        success: false,
      };
      return { ok: false, data: { error: 'MCP_CALL_FAILED', message }, trace };
    }
  }

  async close() {
    if (this.transport) {
      await this.transport.close().catch(() => {});
      this.transport = null;
      this.client = null;
    }
  }
}
