import { eq } from "drizzle-orm";
import type { Tx } from "../db/client";
import { plans, subscriptions } from "../db/schema";

export type PlanRow = typeof plans.$inferSelect;

export async function findPlanById(
  tx: Tx,
  planId: string,
): Promise<PlanRow | undefined> {
  const [row] = await tx.select().from(plans).where(eq(plans.id, planId));
  return row;
}

export async function findPlanByStripePriceId(
  tx: Tx,
  stripePriceId: string,
): Promise<PlanRow | undefined> {
  const [row] = await tx
    .select()
    .from(plans)
    .where(eq(plans.stripePriceId, stripePriceId));
  return row;
}

export async function findSubscriptionWithPlan(tx: Tx, tenantId: string) {
  const [row] = await tx
    .select({ status: subscriptions.status, plan: plans })
    .from(subscriptions)
    .innerJoin(plans, eq(subscriptions.planId, plans.id))
    .where(eq(subscriptions.tenantId, tenantId));
  return row;
}
