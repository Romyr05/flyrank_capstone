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
cp .env.example .env    # placeholders boot the API; real Stripe test keys are only needed for checkout
pnpm start              # start Postgres in Docker, apply migrations, run the API on http://localhost:3000
pnpm db:seed            # in a second terminal: insert the plans and the demo tenants
```

`pnpm start` runs `pnpm db:up` (which waits until Postgres is healthy), `pnpm db:migrate` and the API, in that order. For
development with reload, run those steps yourself and use `pnpm --filter @capstone/backend dev` instead.

Postgres is published on host port **5433** (not the default 5432), so it doesn't clash with another local Postgres.
Re-running `pnpm db:seed` is safe: plans are updated and existing demo tenants are left alone.

Check it is up: `curl http://localhost:3000/health` → `{"status":"ok"}`.

### Stripe (test mode only)

Metering, quotas and `/usage` work without Stripe. For the checkout flow:

1. In the Stripe dashboard (test mode), create a product "Pro" with a recurring $20 / month price.
2. Put the test secret key (`sk_test_…`) in `STRIPE_SECRET` and the price ID (`price_…`) in `STRIPE_PRO_PRICE_ID`, then
   re-run `pnpm db:seed` so the Pro plan points at that price.
3. Forward webhooks with the [Stripe CLI](https://docs.stripe.com/stripe-cli) and copy the printed `whsec_…` into
   `STRIPE_WEBHOOK_SECRET`, then restart the API:

   ```bash
   stripe listen \
     --events checkout.session.completed,customer.subscription.updated,customer.subscription.deleted \
     --forward-to localhost:3000/webhooks/stripe
   ```

The app refuses to start with a key that is not `sk_test_…`, so live mode cannot be used by accident.

## Demo tenants

The seed creates three tenants. Send the key in the `X-API-Key` header.

| Tenant        | API key             | Starts as                                       |
| ------------- | ------------------- | ----------------------------------------------- |
| Demo Tenant A | `demo_key_tenant_a` | Free                                            |
| Demo Tenant B | `demo_key_tenant_b` | Free                                            |
| Demo Tenant C | `demo_key_tenant_c` | Pro, `past_due`: every `POST /generate` → `402` |

Tenant C's subscription row is seeded demo data (`sub_demo_past_due`), not a real Stripe subscription. It exists so the
`402` path can be probed without a Stripe account. Every other subscription row comes from Stripe through the webhook.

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

### `POST /billing/checkout`

Starts a Stripe Checkout for the Pro plan and returns its URL. Open it and pay with the test card
`4242 4242 4242 4242`, any future expiry, any CVC.

```bash
curl -X POST http://localhost:3000/billing/checkout -H 'X-API-Key: demo_key_tenant_a'
# {"url":"https://checkout.stripe.com/c/pay/cs_test_…"}
```

| Status | Code                     | When                                 |
| ------ | ------------------------ | ------------------------------------ |
| 409    | `ALREADY_SUBSCRIBED`     | The tenant is already on a paid plan |
| 502    | `PAYMENT_PROVIDER_ERROR` | Stripe could not create the session  |

After payment the tenant is on Pro within a few seconds (see the payment-sync path below), and `GET /usage` shows the
Pro limits.

### `POST /webhooks/stripe`

Called by Stripe, not by clients. Handles `checkout.session.completed`, `customer.subscription.updated` and
`customer.subscription.deleted`.

| Status | Meaning                                                                                             |
| ------ | --------------------------------------------------------------------------------------------------- |
| 200    | `{"received":true,"status":"queued"}`, `"duplicate"` (already received) or `"ignored"` (other type) |
| 400    | `INVALID_SIGNATURE`: the `Stripe-Signature` header does not match the raw body                      |

## Architecture

```
Client ── X-API-Key, Idempotency-Key ──▶ Express
                                           │
   routes ─▶ middleware ─▶ controllers ─▶ services ─▶ repositories ─▶ PostgreSQL
             (auth, zod)    (HTTP only)    (rules)      (SQL only)        ▲
                                                                          │
Stripe ── signed webhook ──▶ /webhooks/stripe ──▶ stripe_events ──────────┤
                             (verify, dedupe)       (queue table)         │
                                                          │               │
                             worker (every 2 s) ◀── claim ┘               │
                               └─▶ fetch subscription from Stripe ─▶ upsert subscriptions
```

Three paths, each small:

- **Metering path:** `POST /generate`, described below.
- **Read path:** `GET /usage` sums this month's `usage_events` for the tenant and prices them.
- **Payment-sync path:** Stripe → `POST /webhooks/stripe` → `stripe_events` → background worker → `subscriptions`.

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

The payment-sync path:

```
POST /webhooks/stripe
  ─▶ verify the signature against the raw body       forged → 400, nothing stored
  ─▶ INSERT stripe_events … ON CONFLICT DO NOTHING    replayed event id → "duplicate", nothing stored
  ─▶ 200 right away

worker, every 2 s, one transaction per event:
  claim the oldest due event (SELECT … FOR UPDATE SKIP LOCKED)
  ─▶ fetch the subscription from Stripe (current state, not the event snapshot)
  ─▶ tenant from metadata.tenant_id, plan from the price id
  ─▶ upsert the tenant's subscription row, mark the event processed
  on error: roll back, retry after 10 s, 20 s, 40 s, 80 s; after 5 failures mark it failed and log [ALERT]
```

The database only changes through verified events. A tenant's plan comes from its subscription row: `active` /
`trialing` → that plan, `past_due` / `unpaid` → `402`, anything else (or no row) → Free.

| Folder                     | Contents                                                           |
| -------------------------- | ------------------------------------------------------------------ |
| `backend/src/routes`       | Path → middleware → controller wiring                              |
| `backend/src/middleware`   | Authentication, validation, central error handler                  |
| `backend/src/controllers`  | Read the request, call a service, send the response                |
| `backend/src/services`     | Metering, quota, pricing, entitlement and usage rules              |
| `backend/src/repositories` | All database queries                                               |
| `backend/src/workers`      | Background job that applies queued Stripe events                   |
| `backend/src/config`       | Environment validation, Stripe client and pinned pricing constants |
| `backend/src/db`           | Drizzle schema, client and seed; migrations in `backend/drizzle/`  |
| `shared/src`               | API contracts shared by backend and frontend (zod schemas)         |

## Scripts

| Command                               | Does                                               |
| ------------------------------------- | -------------------------------------------------- |
| `pnpm start`                          | Start Postgres, apply migrations and run the API   |
| `pnpm db:up` / `pnpm db:down`         | Start / stop the Postgres container (data is kept) |
| `pnpm db:generate`                    | Generate a migration after editing the schema      |
| `pnpm db:migrate`                     | Apply pending migrations                           |
| `pnpm db:seed`                        | Insert plans and demo tenants                      |
| `pnpm db:studio`                      | Browse the database in the browser                 |
| `pnpm --filter @capstone/backend dev` | Run the API with reload                            |
| `pnpm dev`                            | Run backend and frontend together                  |
| `pnpm typecheck` / `pnpm lint`        | Type-check / lint every package                    |

## Limitations

- **Token cost is reported, not charged.** Stripe only collects the $20 Pro subscription. The per-request token cost is
  calculated and shown in `/usage`, but there is no invoicing, overage billing or proration.
- **AI usage is simulated.** The client sends the token counts; no model is called, so the counts are trusted as sent.
- **Idempotency keys never expire.** A real system would drop them after about 24 hours.
- **Replayed responses are equal, not byte-identical.** Stored responses are `jsonb`, which reorders keys, so a replay
  has the same values in a different key order.
- **The worker runs inside the API process.** It is safe to run several instances (`SKIP LOCKED`), but there is no
  separate worker deployment.
- **The failure alert is a log line.** After 5 failed attempts an event is marked `failed` and an `[ALERT]` line is
  logged; nothing pages anyone, and failed events are not retried automatically after that.
- **No reconciliation job.** If a webhook is never delivered, the database stays out of date until the next event for
  that subscription.
- **One subscription row per tenant.** A newer subscription replaces the old one. An older subscription's late event
  can only update the row while it is still that tenant's current subscription.
- **Usage is summed on every request.** Fine at this scale; a large tenant would need a running total.
- **Local development only.** Demo API keys are fixed and printed in this README; there is no tenant sign-up.
