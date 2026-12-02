# EVIDENCE

Transcripts captured on 2026-12-02 against a freshly seeded database (both demo tenants at zero usage), API on
`localhost:3001`. Response headers trimmed to the relevant ones.

```bash
U=http://localhost:3001; J='Content-Type: application/json'
A='X-API-Key: demo_key_tenant_a'; B='X-API-Key: demo_key_tenant_b'
```

## Metering

### A billable action creates exactly one usage event, even under retries

Same request sent twice with one `Idempotency-Key`:

```bash
curl -si $U/generate -H "$A" -H "$J" -H 'Idempotency-Key: ev-k1' \
  -d '{"input_tokens":10000,"cached_input_tokens":4000,"output_tokens":3000,"reasoning_tokens":1000}'
```

```
HTTP/1.1 200 OK
{"id":"46df1166-e0ef-48a6-9e69-febd28edfe69","output":"Simulated AI response","usage":{"input_tokens":10000,"cached_input_tokens":4000,"output_tokens":3000,"reasoning_tokens":1000},"cost":{"nanodollars":19000000},"quota":{"api_calls":{"used":1,"limit":1000},"ai_tokens":{"used":13000,"limit":100000}}}
```

Retry, same key and body:

```
HTTP/1.1 200 OK
Idempotent-Replayed: true
{"id":"46df1166-e0ef-48a6-9e69-febd28edfe69","cost":{"nanodollars":19000000},"quota":{"ai_tokens":{"used":13000,"limit":100000},"api_calls":{"used":1,"limit":1000}},"usage":{"input_tokens":10000,"output_tokens":3000,"reasoning_tokens":1000,"cached_input_tokens":4000},"output":"Simulated AI response"}
```

Same `id`, same values, `Idempotent-Replayed: true`. Rows stored for the key:

```
$ psql -c "select count(*) from usage_events where idempotency_key='ev-k1'"
1
```

### Proof that double-counting cannot happen under concurrency

10 identical requests (same key) fired in parallel:

```bash
for i in $(seq 10); do
  curl -s -o /dev/null -w '%{http_code}\n' $U/generate -H "$A" -H "$J" \
    -H 'Idempotency-Key: ev-k2' -d '{"input_tokens":1000,"output_tokens":0}' &
done | sort | uniq -c; wait
```

```
     10 200
$ psql -c "select count(*) from usage_events where idempotency_key='ev-k2'"
1
```

All 10 callers got a success; one event was recorded. The tenant row lock (`SELECT … FOR UPDATE`) serialises the
requests, so the later ones find the stored event and replay it.

### Same key, different body is rejected

```
$ curl -si $U/generate -H "$A" -H "$J" -H 'Idempotency-Key: ev-k1' -d '{"input_tokens":1,"output_tokens":1}'
HTTP/1.1 422 Unprocessable Entity
{"error":{"code":"IDEMPOTENCY_KEY_REUSED","message":"This Idempotency-Key was already used with a different request body"}}
```

## Validation at the boundary (bad input → clean 4xx)

```
# missing Idempotency-Key
{"error":{"code":"IDEMPOTENCY_KEY_REQUIRED","message":"Send an Idempotency-Key header of 1-255 characters"}}

# X-API-Key: wrong
{"error":{"code":"UNAUTHORIZED","message":"Invalid API key"}}

# {"input_tokens":10,"cached_input_tokens":11,"output_tokens":0}
{"error":{"code":"VALIDATION_ERROR","message":"Request input is invalid","details":[{"path":"cached_input_tokens","message":"cached_input_tokens cannot exceed input_tokens"}]}}

# {"input_tokens":1.5,"output_tokens":0}
{"error":{"code":"VALIDATION_ERROR","message":"Request input is invalid","details":[{"path":"input_tokens","message":"Invalid input: expected int, received number"}]}}
```

## Quotas

Documented rule: a request is allowed when `used + requested ≤ limit`, for both meters.

### Token boundary (tenant B, Free = 100,000 tokens)

```
# 99,999 tokens → 200
{"id":"9c5e522f-…","quota":{"api_calls":{"used":1,"limit":1000},"ai_tokens":{"used":99999,"limit":100000}}, …}

# +1 token → exactly 100,000 → 200 (the boundary request is allowed)
{"id":"8049bd79-…","quota":{"api_calls":{"used":2,"limit":1000},"ai_tokens":{"used":100000,"limit":100000}}, …}

# +1 token → 100,001 → 429
HTTP/1.1 429 Too Many Requests
Retry-After: 2562279
{"error":{"code":"QUOTA_EXCEEDED","message":"Monthly ai_tokens quota exceeded. Upgrade to Pro for higher limits, or wait until it resets at 2027-01-01T00:00:00.000Z.","details":{"plan":"free","exceeded":[{"meter":"ai_tokens","used":100000,"requested":1,"limit":100000}],"resets_at":"2027-01-01T00:00:00.000Z"}}}
```

### API-call boundary under concurrency (tenant B, Free = 1,000 calls)

Tenant B filled to 999 calls with zero-token requests, then 5 different requests fired in parallel:

```
$ psql -c "select sum(api_calls) … where tenant = 'Demo Tenant B'"
999

# 5 concurrent requests, distinct keys
      1 200
      4 429

$ psql -c "select sum(api_calls) … where tenant = 'Demo Tenant B'"
1000
```

Exactly one request took the last call; the total never passed 1,000. The next request:

```
HTTP/1.1 429 Too Many Requests
Retry-After: 2562262
{"error":{"code":"QUOTA_EXCEEDED","message":"Monthly api_calls quota exceeded. Upgrade to Pro for higher limits, or wait until it resets at 2027-01-01T00:00:00.000Z.","details":{"plan":"free","exceeded":[{"meter":"api_calls","used":1000,"requested":1,"limit":1000}],"resets_at":"2027-01-01T00:00:00.000Z"}}}
```

`GET /usage` for tenant B afterwards:

```
{"tenant_id":"8083898b-5364-4f19-a3b4-c53ad0f339a4","plan":"free",…,"api_calls":{"used":1000,"limit":1000},"ai_tokens":{"used":100000,"limit":100000},"cost":{"token_cost_nanodollars":100000000,"token_cost_cents":10,"subscription_cents":0,"total_cents":10}}
```

### Payment problem → 402 (tenant C, seeded `past_due` Pro subscription)

Captured 2026-12-03. Tenant C is far below its Pro limits, but its subscription is `past_due`, so the request is
blocked before the quota check and nothing is recorded:

```
$ curl -si $U/generate -H 'X-API-Key: demo_key_tenant_c' -H "$J" -H 'Idempotency-Key: ev-402' \
    -d '{"input_tokens":10,"output_tokens":5}'
HTTP/1.1 402 Payment Required
{"error":{"code":"PAYMENT_REQUIRED","message":"Your subscription is past_due. Update your payment method to continue.","details":{"subscription_status":"past_due"}}}

$ psql -c "select count(*) from usage_events … where tenant = 'Demo Tenant C'"
0
```

`GET /usage` for tenant C (Pro limits, nothing used):

```
{"tenant_id":"6baee591-3868-4ab0-8b6b-9da43ebe3011","plan":"pro",…,"api_calls":{"used":0,"limit":10000},"ai_tokens":{"used":0,"limit":1000000},"cost":{"token_cost_nanodollars":0,"token_cost_cents":0,"subscription_cents":2000,"total_cents":2000}}
```

## Stripe

Captured 2026-12-03 in Stripe **test mode** (API `2026-11-18.endive`), with webhooks forwarded by:

```bash
stripe listen --events checkout.session.completed,customer.subscription.updated,customer.subscription.deleted \
  --forward-to localhost:3001/webhooks/stripe
```

`stripe listen` prints local time (UTC+8); database timestamps are UTC.

### Subscription checkout works end-to-end (Probe 3: Free → Pro)

Before checkout, tenant A is on Free:

```
{"tenant_id":"c64a563b-…","plan":"free",…,"api_calls":{"used":5,"limit":1000},"ai_tokens":{"used":17503,"limit":100000},…}
```

Start a Checkout session and pay on the hosted page with test card `4242 4242 4242 4242`:

```
$ curl -s -X POST $U/billing/checkout -H "$A"
{"url":"https://checkout.stripe.com/g/pay/cs_test_…"}
```

Stripe delivers the signed event, and the API stores it and answers `200` right away:

```
2026-12-03 00:53:56   --> checkout.session.completed [evt_1UiGn0AeEChgX3wT9KJRXa6s]
2026-12-03 00:53:56  <--  [200] POST http://localhost:3001/webhooks/stripe [evt_1UiGn0AeEChgX3wT9KJRXa6s]
```

The background worker processes it about 0.6 s later (first try, no retries) and writes the subscription it fetched from
Stripe:

```
              id              |            type            |  status   | attempts |          received_at          |        processed_at
------------------------------+----------------------------+-----------+----------+-------------------------------+----------------------------
 evt_1UiGn0AeEChgX3wT9KJRXa6s | checkout.session.completed | processed |        0 | 2026-12-02 16:53:56.127174+00 | 2026-12-02 16:53:56.692+00

     name      | plan_id | status |    stripe_subscription_id
---------------+---------+--------+------------------------------
 Demo Tenant A | pro     | active | sub_1UiGmzAeEChgX3wT3UB38RRS

     name      | stripe_customer_id
---------------+--------------------
 Demo Tenant A | cus_VjkHaqaLl9wEci
```

`GET /usage` now shows the Pro limits and the $20 subscription:

```
{"tenant_id":"c64a563b-…","plan":"pro",…,"api_calls":{"used":5,"limit":10000},"ai_tokens":{"used":17503,"limit":1000000},"cost":{"token_cost_nanodollars":30252250,"token_cost_cents":3,"subscription_cents":2000,"total_cents":2003}}
```

A second checkout for the same tenant is refused:

```
HTTP/1.1 409 Conflict
{"error":{"code":"ALREADY_SUBSCRIBED","message":"This tenant already has a Pro subscription"}}
```

### Forged webhooks are rejected (Probe 4)

A fake "subscription deleted" event for tenant A's real subscription, with an invalid signature, and one with no
signature at all:

```
$ psql -c "select count(*) from stripe_events"
1

$ curl -si -X POST $U/webhooks/stripe -H "$J" \
    -H 'Stripe-Signature: t=1700000000,v1=0000000000000000000000000000000000000000000000000000000000000000' \
    -d '{"id":"evt_forged","type":"customer.subscription.deleted","data":{"object":{"id":"sub_1UiGmzAeEChgX3wT3UB38RRS"}}}'
HTTP/1.1 400 Bad Request
{"error":{"code":"INVALID_SIGNATURE","message":"Stripe webhook signature verification failed"}}

$ curl -si -X POST $U/webhooks/stripe -H "$J" -d '{}'
HTTP/1.1 400 Bad Request
{"error":{"code":"INVALID_SIGNATURE","message":"Stripe webhook signature verification failed"}}

$ psql -c "select count(*) from stripe_events"
1
$ psql -c "select status from subscriptions where stripe_subscription_id = 'sub_1UiGmzAeEChgX3wT3UB38RRS'"
active
```

Nothing was stored and the subscription is unchanged.

### A replayed event is processed once (Probe 4)

Stripe re-delivers the real event (`stripe events resend evt_1UiGn0AeEChgX3wT9KJRXa6s`):

```
2026-12-03 00:55:15   --> checkout.session.completed [evt_1UiGn0AeEChgX3wT9KJRXa6s]
2026-12-03 00:55:15  <--  [200] POST http://localhost:3001/webhooks/stripe [evt_1UiGn0AeEChgX3wT9KJRXa6s]
```

The same event, validly signed, sent once more to show the response body:

```
200 {"received":true,"status":"duplicate"}
```

Still one row, `attempts` 0 and the original `processed_at`; the subscription's `updated_at` did not move:

```
              id              |  status   | attempts |        processed_at
------------------------------+-----------+----------+----------------------------
 evt_1UiGn0AeEChgX3wT9KJRXa6s | processed |        0 | 2026-12-02 16:53:56.692+00

     name      | plan_id | status |          updated_at
---------------+---------+--------+-------------------------------
 Demo Tenant A | pro     | active | 2026-12-02 16:53:56.191013+00
```

### Cancellation updates the plan (Pro → Free)

```
$ stripe subscriptions cancel sub_1UiGmzAeEChgX3wT3UB38RRS --confirm

2026-12-03 00:56:13   --> customer.subscription.deleted [evt_1UiGpEAeEChgX3wTmEiOm8QT]
2026-12-03 00:56:13  <--  [200] POST http://localhost:3001/webhooks/stripe [evt_1UiGpEAeEChgX3wTmEiOm8QT]
```

```
              id              |             type              |  status   | attempts |        processed_at
------------------------------+-------------------------------+-----------+----------+----------------------------
 evt_1UiGn0AeEChgX3wT9KJRXa6s | checkout.session.completed    | processed |        0 | 2026-12-02 16:53:56.692+00
 evt_1UiGpEAeEChgX3wTmEiOm8QT | customer.subscription.deleted | processed |        0 | 2026-12-02 16:56:15.129+00

     name      | plan_id |  status  |    stripe_subscription_id
---------------+---------+----------+------------------------------
 Demo Tenant A | pro     | canceled | sub_1UiGmzAeEChgX3wT3UB38RRS
```

`GET /usage` is back on Free limits with no subscription charge:

```
{"tenant_id":"c64a563b-…","plan":"free",…,"api_calls":{"used":5,"limit":1000},"ai_tokens":{"used":17503,"limit":100000},"cost":{"token_cost_nanodollars":30252250,"token_cost_cents":3,"subscription_cents":0,"total_cents":3}}
```

## Costing Calculation Evidence

Pinned rates (`backend/src/config/pricing.ts`), nano-dollars per token: input 1,000 · cached input 250 · output 4,000.
Formula (nested counts): `(input − cached) × 1,000 + cached × 250 + output × 4,000`. Reasoning tokens are inside
`output_tokens` and are not added again.

| #   | input  | cached | output | reasoning | Hand calculation                         | Expected n$ | `/generate` returned |
| --- | ------ | ------ | ------ | --------- | ---------------------------------------- | ----------- | -------------------- |
| 1   | 10,000 | 4,000  | 3,000  | 1,000     | 6,000×1,000 + 4,000×250 + 3,000×4,000    | 19,000,000  | 19,000,000           |
| 2   | 1,000  | 0      | 0      | 0         | 1,000×1,000                              | 1,000,000   | (ev-k2 above)        |
| 3   | 1,000  | 1,000  | 0      | 0         | 0 + 1,000×250                            | 250,000     | 250,000              |
| 4   | 0      | 0      | 2,500  | 2,500     | 2,500×4,000 (reasoning billed as output) | 10,000,000  | 10,000,000           |
| 5   | 3      | 1      | 0      | 0         | 2×1,000 + 1×250                          | 2,250       | 2,250                |

Adding every category naively for vector 1 (10,000 + 4,000 input, 3,000 + 1,000 output) would give 27,000,000 n$, a
42% overcharge.

Expected month for tenant A: 19,000,000 + 1,000,000 + 250,000 + 10,000,000 + 2,250 = **30,252,250 n$** →
30,252,250 / 10,000,000 = 3.03¢ → **3¢** (rounded half up, once). Tokens: 13,000 + 1,000 + 1,000 + 2,500 + 3 =
**17,503**.

`GET /usage` for tenant A:

```
{"tenant_id":"c64a563b-8f95-4d1e-af88-9364f78049f9","plan":"free","period":{"start":"2026-12-01T00:00:00.000Z","end":"2027-01-01T00:00:00.000Z"},"api_calls":{"used":5,"limit":1000},"ai_tokens":{"used":17503,"limit":100000},"cost":{"token_cost_nanodollars":30252250,"token_cost_cents":3,"subscription_cents":0,"total_cents":3}}
```

Cross-check straight from the database (`count`, `sum(cost_nanodollars)`, `sum(input_tokens + output_tokens)`):

```
5|30252250|17503
```

Hand calculation, `GET /usage` and the database agree.
