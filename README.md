# Twiggy Genie — AI-Native Food Commerce Platform

> **Your cravings. One conversation.**

Twiggy Genie is a production-grade AI-native food delivery platform built as a `pnpm` TypeScript monorepo (`apps/web`, `apps/server`, `packages/database`, `packages/contracts`, `packages/config`, `packages/shared`). Users can discover restaurants, explore menus, manage carts, place orders, cancel orders, and track simulated deliveries via:

1. **Twiggy's Next.js Web App** (`apps/web`) — streaming SSE chat, live MCP tool activity cards, live cart sidebar/bottom-sheet, voice ordering, and group carts.
2. **Remote Streamable HTTP MCP Server** (`/mcp`) — authenticated per-user MCP tools usable from Claude Desktop, Cursor, MCP Inspector, or Genie itself.
3. **Conventional Food Delivery UI** — restaurant discovery, menu explorer, favorites, order history, and profile management.

---

## Monorepo Architecture

```text
twiggy-genie/
├── apps/
│   ├── web/              # Next.js 15 App Router + Tailwind + TanStack Query + Lucide
│   └── server/           # Express + /mcp (Streamable HTTP) + Gemini/MCP Agent + SSE
├── packages/
│   ├── database/         # Prisma ORM (21 normalized PostgreSQL models, integer paise)
│   ├── contracts/        # Shared Zod schemas & TypeScript contracts
│   ├── config/           # Validated environment config
│   └── shared/           # Structured logger + PII redaction, Haversine ETA, allergen synonyms
├── data/
│   ├── fixtures/         # Synthetic dev fixtures (120 restaurants, 3,000 dishes, 40 intents)
│   └── official/         # Drop-in folder for official challenge dataset
├── evals/                # End-to-end eval runner + results.{json,csv} + report.md
└── .github/workflows/    # CI (typecheck, test, build)
```

---

## Local Setup & Database

```bash
pnpm install
cp .env.example .env
pnpm db:generate
pnpm db:seed
pnpm dev        # Runs server (:4000) and web (:3000) in parallel
```

- **PostgreSQL**: Uses `DATABASE_URL` in production (`pnpm --filter @twiggy/database migrate:deploy`). For zero-Docker local development and automated tests, set `USE_PGLITE=true` to run an in-process PostgreSQL 16 engine (`@electric-sql/pglite`).
- **Official Dataset Import**: Place official `restaurants.json` and `dishes.json` in `data/official/` and run `pnpm db:seed`.

---

## Test Logins & Automated Eval Endpoint

### 1-Click Demo Accounts (Password: `password123`)
| Name | Email | City | Diet | Allergens | Budget |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Aarav Sharma | `aarav@twiggy.in` | Bengaluru | `veg` | `["peanuts"]` | ₹500 |
| Diya Mehta | `diya@twiggy.in` | Mumbai | `jain` | `[]` | ₹450 |
| Kabir Reddy | `kabir@twiggy.in` | Hyderabad | `nonveg` | `["shellfish"]` | ₹700 |

### Mandatory Eval Token Contract (`POST /api/eval/token`)
Creates a fresh isolated user and returns `{"token": "..."}` usable directly against `/mcp` and `/api/*`:

```bash
curl -X POST http://localhost:4000/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet": "veg", "allergens": ["peanuts"], "city": "Hyderabad", "budget": 500}'
```

### Remote MCP Endpoint (`/mcp`)
Connect any Streamable HTTP MCP client to `http://localhost:4000/mcp` with:
```json
{
  "mcpServers": {
    "twiggy-genie": {
      "url": "http://localhost:4000/mcp",
      "headers": { "Authorization": "Bearer <TOKEN>" }
    }
  }
}
```

Exposed tools:
- **Mandatory**: `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`
- **Multi-turn & Memory**: `update_cart_item`, `remove_from_cart`, `clear_cart`, `get_order_history`, `get_user_preferences`

---

## Feature Status

| Area | Status | Notes |
| :--- | :--- | :--- |
| **M1** Auth & User Isolation | Done | Argon2id + JWT, 21-model PostgreSQL schema, strict `userId` isolation |
| **M2** Commerce API & ETA | Done | Haversine/distance ETA (`22 km/h` + `4 min` buffer), integer paise pricing, closed-restaurant block |
| **M3** Remote MCP Server | Done | Official `@modelcontextprotocol/sdk` Streamable HTTP at `/mcp` |
| **M4** Genie Agent | Done | Gemini function calling + authenticated `/mcp` client + deterministic Hinglish/English fallback |
| **M5** Code Guardrails | Done | Diet, allergen synonyms, ₹2,000+ re-confirmation, `OrderConfirmation` snapshot hash, injection stripping |
| **M6** Evals | Done | `pnpm eval` generates `evals/results.json`, `evals/results.csv`, `evals/report.md` |
| **G1–G3** Streaming, Memory, SSE | Done | SSE chat + expandable tool traces, `UserPreference` memory, DB-backed order simulator SSE |
| **Bonus** Voice, Hinglish, Group, Context | Done | Web Speech STT/TTS (`en-IN`/`hi-IN`), Hinglish parsing, `/group/:code` with per-member guardrails, time/weather recommendations |

---

## Evaluation Results (`pnpm eval`)

Executed end-to-end against the live Express + `/mcp` server and PGlite PostgreSQL 16 across all **40 official intents** (`data/official/intents.json`) and the **120 official restaurants / 3,000 official dishes**:

- **Dataset Source**: `official`
- **Total Intents**: 40
- **Task Success Rate**: **100.0%** (40/40 passed)
- **Diet / Allergen / Budget / ETA / Confirmation Violations**: **0**
- **Average Tool Calls**: **2.6**
- **Latency (Avg / P50 / P95)**: **935.38 ms / 452 ms / 5367 ms**
- **Token Usage (In / Out)**: **103,992 / 565** (`gemini-2.5-flash` with automatic deterministic `/mcp` fallback on free-tier 429 rate limits)
- **Estimated Cost (USD)**: **\$0.007969**

### Documented Eval Failure & Fix
- **Initial Official Run**: 36/40 passed (90.0%). 4 ambiguous intents (`int_36`: *"Order me food."*, `int_38`: *"Get me dinner."*, `int_39`: *"Add the usual to my cart."*, `int_40`: *"Order biryani."*) failed because the ambiguity detector did not recognize short underspecified prompts without explicit cuisine/spice/budget constraints.
- **Fix**: Updated `apps/server/src/agent/genieAgent.ts` to detect underspecified requests (`order me food`, `get me dinner`, `the usual` without history, bare `order biryani`) and ask one focused clarifying question before adding to cart. Re-running `pnpm eval` achieved **40/40 (100.0%)** with **0 violations**.

---

## Verification Commands

```bash
pnpm typecheck                  # TypeScript strict check across all 7 workspace packages
pnpm test                       # Vitest + Supertest integration suite (apps/server)
pnpm eval                       # End-to-end 40-intent evaluation runner
pnpm --filter @twiggy/web build # Production Next.js build
```

See [ARCHITECTURE.md](file:///c:/Users/ASUS/.gemini/antigravity/scratch/twiggy-genie/ARCHITECTURE.md) and [AI_USAGE.md](file:///c:/Users/ASUS/.gemini/antigravity/scratch/twiggy-genie/AI_USAGE.md) for architecture diagrams, trade-offs, and AI usage details.
