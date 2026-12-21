# Twiggy Genie — System Architecture

## 1. System Architecture Diagram

```mermaid
flowchart LR
  User["User (Next.js Web / Voice / Hinglish)"] -->|"HTTPS / SSE"| Web["apps/web (Next.js App Router)"]
  ExtClient["External AI (Claude / Cursor / Inspector)"] -->|"POST /mcp (Bearer Token)"| MCP["apps/server (/mcp Streamable HTTP)"]
  Web -->|"POST /api/chat (SSE)"| Agent["Genie Agent (Gemini + MCP Client)"]
  Agent -->|"Authenticated MCP Calls"| MCP
  Web -->|"REST + SSE /api/orders/stream"| Commerce["Commerce Service + Guardrails"]
  MCP --> Commerce
  Commerce --> DB[("PostgreSQL + Prisma ORM (21 Models)")]
  Sim["DB-Backed Order Simulator"] -->|"Polls nextTransitionAt"| DB
  Sim -->|"SSE order_update"| Web
```

## 2. Database ER Diagram (Core Models)

```mermaid
erDiagram
  User ||--|| UserProfile : has
  User ||--o{ Address : has
  User ||--|| Cart : owns
  User ||--o{ Order : places
  User ||--o{ OrderConfirmation : requests
  Restaurant ||--o{ MenuItem : serves
  MenuItem ||--o{ MenuItemAllergen : contains
  Allergen ||--o{ MenuItemAllergen : referenced_by
  Cart ||--o{ CartItem : holds
  Order ||--o{ OrderItem : snapshots
  Order ||--o{ OrderStatusEvent : logs
```

## 3. Authentication & MCP Request Lifecycle

1. **Auth**: Passwords hashed with **Argon2id**. `POST /api/auth/login`, `POST /api/auth/signup`, and `POST /api/eval/token` issue signed **JWT** bearer tokens.
2. **Isolation**: `requireAuth` and `authenticateMcpRequest` derive `AuthenticatedUser` exclusively from the verified JWT — never from model-supplied IDs.
3. **MCP**: Every `/mcp` request authenticates the Bearer token, binds a `McpServer` instance to that `AuthenticatedUser`, and routes tool calls through `commerceService.ts`.

## 4. Order Confirmation Sequence Diagram

```mermaid
sequenceDiagram
  participant U as User
  participant G as Genie Agent (MCP Client)
  participant M as /mcp Server
  participant DB as PostgreSQL (Prisma)

  U->>G: "Order spicy veg under ₹300"
  G->>M: search_restaurants(...)
  G->>M: add_to_cart(dish_id, qty=1)
  M->>DB: Validate open + diet + allergens, increment Cart.revision
  G->>M: preview_order()
  M->>DB: Create OrderConfirmation (tokenHash, cartRevision, cartSnapshotHash, expiresAt)
  M-->>G: confirmation_id + total + ETA
  G-->>U: Show preview & wait for "yes"
  U->>G: "yes"
  G->>M: place_order(confirmation_id)
  M->>DB: Atomic $transaction: verify tokenHash, revision, snapshotHash, consume token, create Order
  M-->>G: Order TWG-... (PLACED)
```

## 5. Order State Machine

```mermaid
stateDiagram-v2
  [*] --> PLACED
  PLACED --> ACCEPTED
  ACCEPTED --> PREPARING
  PREPARING --> OUT_FOR_DELIVERY
  OUT_FOR_DELIVERY --> DELIVERED
  PLACED --> CANCELLED
  ACCEPTED --> CANCELLED
  PREPARING --> CANCELLED
```

## 6. Guardrail Architecture & Trade-offs

- **Why `confirmation_id` lives in code**: Prompts alone cannot prevent an LLM from calling `place_order` prematurely. `OrderConfirmation` stores a SHA-256 `tokenHash`, `cartRevision`, `cartSnapshotHash`, `totalPaise`, and `expiresAt` in PostgreSQL. Any cart mutation increments `Cart.revision` and invalidates prior confirmations.
- **Integer paise**: All prices, fees, taxes, and budgets are stored as integer paise (`100 paise = ₹1`) to eliminate floating-point rounding drift.
- **Prompt injection defense**: `sanitizeUntrustedText` strips injection payloads before text reaches the LLM, and all safety checks run deterministically against structured database columns.
- **Failure recovery**: Order lifecycle transitions persist `nextTransitionAt` in PostgreSQL so the simulator worker recovers cleanly across server restarts.
- **Known limitations**: Local dev/test runs against in-process PGlite PostgreSQL 16 (`USE_PGLITE=true`) when no Docker/Postgres daemon is running; official challenge dataset is not yet present in `data/official/`.
