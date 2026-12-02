import { sql } from "drizzle-orm";
import {
  bigint,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

export const plans = pgTable("plans", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  apiCallLimit: integer("api_call_limit").notNull(),
  tokenLimit: integer("token_limit").notNull(),
  monthlyPriceCents: integer("monthly_price_cents").notNull(),
  stripePriceId: text("stripe_price_id").unique(),
});

export const tenants = pgTable("tenants", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  apiKeyHash: text("api_key_hash").notNull().unique(),
  stripeCustomerId: text("stripe_customer_id").unique(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const subscriptions = pgTable("subscriptions", {
  id: uuid("id").primaryKey().defaultRandom(),
  tenantId: uuid("tenant_id")
    .notNull()
    .unique()
    .references(() => tenants.id),
  planId: text("plan_id")
    .notNull()
    .references(() => plans.id),
  stripeSubscriptionId: text("stripe_subscription_id").notNull().unique(),
  status: text("status").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const usageEvents = pgTable(
  "usage_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id),
    idempotencyKey: text("idempotency_key").notNull(),
    requestHash: text("request_hash").notNull(),
    apiCalls: integer("api_calls").notNull(),
    inputTokens: integer("input_tokens").notNull(),
    cachedInputTokens: integer("cached_input_tokens").notNull(),
    outputTokens: integer("output_tokens").notNull(),
    reasoningTokens: integer("reasoning_tokens").notNull(),
    costNanodollars: bigint("cost_nanodollars", { mode: "number" }).notNull(),
    responseStatus: integer("response_status").notNull(),
    responseBody: jsonb("response_body").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    unique("usage_events_tenant_idempotency_key_unique").on(
      t.tenantId,
      t.idempotencyKey,
    ),
    index("usage_events_tenant_created_at_idx").on(t.tenantId, t.createdAt),
    check(
      "usage_events_counts_non_negative",
      sql`${t.apiCalls} >= 0 AND ${t.inputTokens} >= 0 AND ${t.cachedInputTokens} >= 0 AND ${t.outputTokens} >= 0 AND ${t.reasoningTokens} >= 0 AND ${t.costNanodollars} >= 0`,
    ),
    check(
      "usage_events_cached_within_input",
      sql`${t.cachedInputTokens} <= ${t.inputTokens}`,
    ),
    check(
      "usage_events_reasoning_within_output",
      sql`${t.reasoningTokens} <= ${t.outputTokens}`,
    ),
  ],
);

export const stripeEvents = pgTable(
  "stripe_events",
  {
    id: text("id").primaryKey(),
    type: text("type").notNull(),
    payload: jsonb("payload").notNull(),
    status: text("status").notNull().default("received"),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    lastError: text("last_error"),
    receivedAt: timestamp("received_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    processedAt: timestamp("processed_at", { withTimezone: true }),
  },
  (t) => [
    index("stripe_events_status_next_attempt_idx").on(
      t.status,
      t.nextAttemptAt,
    ),
    check(
      "stripe_events_status_valid",
      sql`${t.status} IN ('received', 'processed', 'failed')`,
    ),
  ],
);
