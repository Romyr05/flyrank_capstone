# Usage Metering & Billing Engine

A backend service that answers three questions for every tenant of a SaaS product: **how much has it used, what does
that cost, and has it reached its plan limit?** Billable requests are metered exactly once (even when retried), checked
against monthly quotas before they run, and priced with integer-only money math, including cached-input and reasoning
token rules.

Built for the FlyRank Backend Track capstone. AI token counts are simulated: the client sends them, no model is called.

## Tech stack

Node.js + TypeScript · Express 5 · PostgreSQL 18 (Docker) · Drizzle ORM · zod · pnpm workspaces (`backend`, `shared`,
`frontend`).

## Setup

Requirements: Node.js 22.9+, pnpm, Docker.

```bash
pnpm install
cp .env.example .env                       # defaults work as-is for local development
pnpm db:up                                 # start Postgres in Docker
pnpm db:migrate                            # create the tables
pnpm db:seed                               # insert the plans and the demo tenants
pnpm --filter @capstone/backend dev        # API on http://localhost:3000
```

Postgres is published on host port **5433** (not the default 5432), so it doesn't clash with another local Postgres.
Re-running `pnpm db:seed` is safe: plans are updated and existing demo tenants are left alone.

Check it is up: `curl http://localhost:3000/health` → `{"status":"ok"}`.

## Demo tenants

The seed creates two tenants, both on the Free plan. Send the key in the `X-API-Key` header.

| Tenant        | API key             |
| ------------- | ------------------- |
| Demo Tenant A | `demo_key_tenant_a` |
| Demo Tenant B | `demo_key_tenant_b` |

These keys are for local demo data only. Only their SHA-256 hashes are stored in the database.

## Plans and pricing

| Plan | API calls / month | AI tokens / month | Subscription |
| ---- | ----------------- | ----------------- | ------------ |
| Free | 1,000             | 100,000           | $0           |
| Pro  | 10,000            | 1,000,000         | $20 / month  |

Quotas reset at 00:00 UTC on the 1st of each month. Token rates are pinned in `backend/src/config/pricing.ts`:

| Token category              | Per 1M tokens | Nano-dollars per token |
| --------------------------- | ------------- | ---------------------- |
| Input (uncached)            | $1.00         | 1,000                  |
| Cached input                | $0.25         | 250                    |
| Output (includes reasoning) | $4.00         | 4,000                  |

Token counts are **nested**: `input_tokens` includes `cached_input_tokens`, and `output_tokens` includes
`reasoning_tokens`. So a request costs:

```
(input − cached) × 1,000 + cached × 250 + output × 4,000   nano-dollars
```

Reasoning tokens are billed at the output rate through `output_tokens` and are never added a second time. Money is
stored as integers (nano-dollars, 1 USD = 10⁹) and converted to cents only once, for display, rounding half up.

Example: 10,000 input (4,000 cached) + 3,000 output (1,000 reasoning) = 6,000,000 + 1,000,000 + 12,000,000 =
**19,000,000 n$ = $0.019**.

## API

All errors have the shape `{ "error": { "code", "message", "details?" } }`.

### `POST /generate`

The billable action. Records one usage event per request and returns a simulated AI response.

Headers: `X-API-Key`, `Idempotency-Key` (1–255 characters), `Content-Type: application/json`.

```bash
curl -i http://localhost:3000/generate \
  -H 'X-API-Key: demo_key_tenant_a' \
  -H 'Idempotency-Key: order-123' \
  -H 'Content-Type: application/json' \
  -d '{"input_tokens":10000,"cached_input_tokens":4000,"output_tokens":3000,"reasoning_tokens":1000}'
```

`cached_input_tokens` and `reasoning_tokens` are optional (default 0). Each count is a whole number from 0 to
1,000,000.

**Idempotency:** sending the same request again with the same `Idempotency-Key` returns the original response (with
header `Idempotent-Replayed: true`) and records nothing new. Keys are scoped per tenant.

**Quota rule:** a request is allowed when `used + requested ≤ limit` for both API calls (1 per request) and AI tokens
(`input_tokens + output_tokens`). At 999 of 1,000 calls the next call is allowed; at 1,000 of 1,000 it is rejected. A
request that does not fit is rejected whole and records nothing.

| Status | Code                       | When                                                                    |
| ------ | -------------------------- | ----------------------------------------------------------------------- |
| 200    |                            | Recorded (or replayed)                                                  |
| 400    | `VALIDATION_ERROR`         | Invalid body, e.g. `cached_input_tokens` > `input_tokens`               |
| 400    | `IDEMPOTENCY_KEY_REQUIRED` | `Idempotency-Key` header missing or longer than 255 characters          |
| 401    | `UNAUTHORIZED`             | Missing or unknown `X-API-Key`                                          |
| 402    | `PAYMENT_REQUIRED`         | Subscription is `past_due` or `unpaid`                                  |
| 422    | `IDEMPOTENCY_KEY_REUSED`   | Same `Idempotency-Key` sent with a different body                       |
| 429    | `QUOTA_EXCEEDED`           | Monthly quota exceeded; `Retry-After` gives the seconds until it resets |

### `GET /usage`

This month's usage, limits and cost for the calling tenant.

```bash
curl http://localhost:3000/usage -H 'X-API-Key: demo_key_tenant_a'
```

```json
{
  "tenant_id": "…",
  "plan": "free",
  "period": {
    "start": "2026-12-01T00:00:00.000Z",
    "end": "2027-01-01T00:00:00.000Z"
  },
  "api_calls": { "used": 1, "limit": 1000 },
  "ai_tokens": { "used": 13000, "limit": 100000 },
  "cost": {
    "token_cost_nanodollars": 19000000,
    "token_cost_cents": 2,
    "subscription_cents": 0,
    "total_cents": 2
  }
}
```

### `GET /health`

`200 {"status":"ok"}` when the API can reach the database, `503 DB_UNAVAILABLE` otherwise.

## Architecture

```
Client ── X-API-Key, Idempotency-Key ──▶ Express
                                           │
   routes ─▶ middleware ─▶ controllers ─▶ services ─▶ repositories ─▶ PostgreSQL
             (auth, zod)    (HTTP only)    (rules)      (SQL only)
```

`POST /generate` runs as one database transaction:

```
lock tenant row (SELECT … FOR UPDATE)
  ─▶ idempotency key already stored?   same body → replay stored response · different body → 422
  ─▶ subscription past_due / unpaid?   → 402
  ─▶ sum this month's usage + quota    → 429 if over
  ─▶ price the request, insert the usage event with its response
commit (lock released)
```

The per-tenant row lock makes "check, then insert" one step, so concurrent retries cannot record two events and two
requests at 999/1,000 cannot both pass. A unique constraint on `(tenant_id, idempotency_key)` backs this up at the
database level.

| Folder                     | Contents                                                          |
| -------------------------- | ----------------------------------------------------------------- |
| `backend/src/routes`       | Path → middleware → controller wiring                             |
| `backend/src/middleware`   | Authentication, validation, central error handler                 |
| `backend/src/controllers`  | Read the request, call a service, send the response               |
| `backend/src/services`     | Metering, quota, pricing, entitlement and usage rules             |
| `backend/src/repositories` | All database queries                                              |
| `backend/src/config`       | Environment validation and pinned pricing constants               |
| `backend/src/db`           | Drizzle schema, client and seed; migrations in `backend/drizzle/` |
| `shared/src`               | API contracts shared by backend and frontend (zod schemas)        |

## Scripts

| Command                               | Does                                               |
| ------------------------------------- | -------------------------------------------------- |
| `pnpm db:up` / `pnpm db:down`         | Start / stop the Postgres container (data is kept) |
| `pnpm db:generate`                    | Generate a migration after editing the schema      |
| `pnpm db:migrate`                     | Apply pending migrations                           |
| `pnpm db:seed`                        | Insert plans and demo tenants                      |
| `pnpm db:studio`                      | Browse the database in the browser                 |
| `pnpm --filter @capstone/backend dev` | Run the API with reload                            |
| `pnpm dev`                            | Run backend and frontend together                  |
| `pnpm typecheck` / `pnpm lint`        | Type-check / lint every package                    |
