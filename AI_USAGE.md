# AI Usage Log — Twiggy Genie

## Assistance Used
- **Architecture & Monorepo Scaffolding**: Used Antigravity (Gemini) to design the `pnpm` workspace monorepo (`apps/server`, `apps/web`, `packages/database`, `packages/contracts`, `packages/config`, `packages/shared`), Prisma 21-model PostgreSQL schema, and Next.js App Router UI.
- **MCP & Guardrail Implementation**: Designed and implemented the Streamable HTTP MCP server (`/mcp`), authenticated MCP client (`AuthenticatedMcpClient`), and deterministic backend guardrails (diet, allergen synonyms, ₹2,000+ confirmation gate, `OrderConfirmation` snapshot hashing, and prompt-injection stripping).
- **Test & Eval Harness**: Created Vitest + Supertest integration tests and the end-to-end evaluation runner (`evals/run-evals.ts`).

## Manual Verification & Engineering Decisions
- Verified all TypeScript builds (`pnpm build`), Prisma schema & SQL migration generation (`0001_init/migration.sql`), and integration tests against an in-process PostgreSQL 16 engine (`@electric-sql/pglite`) with a custom Prisma 6.19 `SqlDriverAdapterFactory` compatibility wrapper.
- Identified missing official challenge dataset as a blocker; kept synthetic development fixtures strictly separated in `data/fixtures/` and labeled as `synthetic_fixtures` in evaluation outputs.

## Areas Requiring Human Review
1. Dropping the official dataset (`restaurants.json`, `dishes.json`, `sample_intents.json`) into `data/official/` and re-running `pnpm db:seed` and `pnpm eval`.
2. Setting `GEMINI_API_KEY` and `DATABASE_URL` in production (Vercel + Render/Railway + Supabase/Neon).
3. Verifying external MCP client connectivity (Claude Desktop / Cursor / MCP Inspector) against the deployed HTTPS `/mcp` URL.
