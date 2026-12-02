import { and, eq, gte, lt, sql } from "drizzle-orm";
import type { Tx } from "../db/client";
import { usageEvents } from "../db/schema";

export async function findUsageEventByKey(
  tx: Tx,
  tenantId: string,
  idempotencyKey: string,
) {
  const [row] = await tx
    .select({
      requestHash: usageEvents.requestHash,
      responseStatus: usageEvents.responseStatus,
      responseBody: usageEvents.responseBody,
    })
    .from(usageEvents)
    .where(
      and(
        eq(usageEvents.tenantId, tenantId),
        eq(usageEvents.idempotencyKey, idempotencyKey),
      ),
    );
  return row;
}

export async function sumUsage(
  tx: Tx,
  tenantId: string,
  start: Date,
  end: Date,
): Promise<{ api_calls: number; ai_tokens: number; cost_nanodollars: number }> {
  const [row] = await tx
    .select({
      api_calls: sql<number>`coalesce(sum(${usageEvents.apiCalls}), 0)`.mapWith(
        Number,
      ),
      ai_tokens:
        sql<number>`coalesce(sum(${usageEvents.inputTokens} + ${usageEvents.outputTokens}), 0)`.mapWith(
          Number,
        ),
      cost_nanodollars:
        sql<number>`coalesce(sum(${usageEvents.costNanodollars}), 0)`.mapWith(
          Number,
        ),
    })
    .from(usageEvents)
    .where(
      and(
        eq(usageEvents.tenantId, tenantId),
        gte(usageEvents.createdAt, start),
        lt(usageEvents.createdAt, end),
      ),
    );
  return row ?? { api_calls: 0, ai_tokens: 0, cost_nanodollars: 0 };
}

export async function insertUsageEvent(
  tx: Tx,
  event: typeof usageEvents.$inferInsert,
): Promise<void> {
  await tx.insert(usageEvents).values(event);
}
