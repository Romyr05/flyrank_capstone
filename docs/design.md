# Design — Usage Metering & Billing Engine

One-page design for Phase 1

## Problem

A SaaS backend must answer three questions per tenant: how much has it used, what does that cost, and has it hit its plan
limit? It must stay correct under retries, concurrent requests, quota boundaries and duplicated Stripe webhooks.

## Plans

| Plan | API calls / month | AI tokens / month | Price                     |
| ---- | ----------------- | ----------------- | ------------------------- |
| Free | 1,000             | 100,000           | $0                        |
| Pro  | 10,000            | 1,000,000         | $20 / month (2,000 cents) |

Quota period: **calendar month, UTC** (resets 00:00 UTC on the 1st).

## Data model

- `plans`: id (`free`/`pro`), limits, monthly price in cents, Stripe price id.
- `tenants`: name, hashed API key, Stripe customer id.
- `subscriptions`: at most one per tenant, mirrored from Stripe webhooks (plan, status).
- `usage_events`: one row per accepted billable request: 1 API call + nested token counts + exact cost in nano-dollars +
  stored response. `UNIQUE (tenant_id, idempotency_key)`.
- `stripe_events`: one row per Stripe event id; doubles as the background-job queue (status, attempts, next attempt).

## API surface

| Method | Path                | Purpose                                                  |
| ------ | ------------------- | -------------------------------------------------------- |
| POST   | `/generate`         | Dummy billable action (simulated AI call). Metered.      |
| GET    | `/usage`            | This month's `{ used, limit, cost }` for the caller.     |
| POST   | `/billing/checkout` | Creates a Stripe Checkout session for Pro → returns URL. |
| POST   | `/webhooks/stripe`  | Signed Stripe events.                                    |
| GET    | `/health`           | Liveness.                                                |

Tenants authenticate with `X-API-Key`. `POST /generate` requires an `Idempotency-Key` header.

## Key rules

- **Idempotency:** same tenant + same key + same body → one event; the replay returns the stored response. Same key,
  different body → `422`. Rejected requests are not stored, so a retry after a rejection is evaluated again.
- **Order, in one transaction with a per-tenant lock:** idempotency lookup → payment status → quota check → insert.
- **Quota:** allowed if `used + requested ≤ limit`, checked for both API calls and tokens. The whole request is rejected
  if it does not fit; there is no partial usage.
- **Status codes:** `429` = quota exceeded on any plan (with `Retry-After` = seconds to the month reset). `402` = subscription
  not in good standing (`past_due` / `unpaid`).
- **Tokens (nested, OpenAI style):** `cached ≤ input`, `reasoning ≤ output`. Cost =
  `(input − cached) × input_rate + cached × cached_rate + output × output_rate`. Reasoning is already inside output and
  is never added a second time.
- **Money:** integers only. Token rates pinned in `config/pricing.ts` as nano-dollars per token: input 1,000 · cached 250 ·
  output 4,000 ($1.00 / $0.25 / $4.00 per 1M). Converted to cents once, at display, rounding half up.
- **Stripe:** test mode only. Webhooks are signature-verified (forged → `400`), deduplicated by event id, then applied
  by a background worker with retries. Stripe is the payment truth; the DB mirrors it.

## Layers

`routes → controllers (HTTP) → services (rules) → repositories (SQL)`. Pricing and quota math are pure functions in
services, so they can be tested without a database.

## Non-goal

**No overage billing, invoicing or proration.** Usage beyond quota is rejected, never charged. Stripe collects only the
flat Pro subscription.
