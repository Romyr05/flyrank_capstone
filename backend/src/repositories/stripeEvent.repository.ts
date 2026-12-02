import { and, eq, lte, sql } from "drizzle-orm";
import { db, type Tx } from "../db/client";
import { stripeEvents } from "../db/schema";

export async function insertStripeEvent(event: {
  id: string;
  type: string;
  payload: unknown;
}): Promise<boolean> {
  const inserted = await db
    .insert(stripeEvents)
    .values(event)
    .onConflictDoNothing({ target: stripeEvents.id })
    .returning({ id: stripeEvents.id });
  return inserted.length > 0;
}

export async function claimNextStripeEvent(tx: Tx) {
  const [row] = await tx
    .select({
      id: stripeEvents.id,
      type: stripeEvents.type,
      payload: stripeEvents.payload,
      attempts: stripeEvents.attempts,
    })
    .from(stripeEvents)
    .where(
      and(
        eq(stripeEvents.status, "received"),
        lte(stripeEvents.nextAttemptAt, sql`now()`),
      ),
    )
    .orderBy(stripeEvents.receivedAt)
    .limit(1)
    .for("update", { skipLocked: true });
  return row;
}

export async function markStripeEventProcessed(
  tx: Tx,
  id: string,
): Promise<void> {
  await tx
    .update(stripeEvents)
    .set({ status: "processed", processedAt: new Date() })
    .where(eq(stripeEvents.id, id));
}

export async function recordStripeEventFailure(
  id: string,
  failure: {
    attempts: number;
    lastError: string;
    nextAttemptAt: Date;
    status: "received" | "failed";
  },
): Promise<void> {
  await db.update(stripeEvents).set(failure).where(eq(stripeEvents.id, id));
}
