import type { Tx } from "../db/client";
import {
  findPlanById,
  findSubscriptionWithPlan,
  type PlanRow,
} from "../repositories/plan.repository";

export const ACTIVE_STATUSES = ["active", "trialing"];
const PAYMENT_PROBLEM_STATUSES = ["past_due", "unpaid"];

export type Entitlement = {
  plan: PlanRow;
  paymentProblemStatus?: string;
};

export async function resolveEntitlement(
  tx: Tx,
  tenantId: string,
): Promise<Entitlement> {
  const subscription = await findSubscriptionWithPlan(tx, tenantId);

  if (subscription && ACTIVE_STATUSES.includes(subscription.status)) {
    return { plan: subscription.plan };
  }
  if (subscription && PAYMENT_PROBLEM_STATUSES.includes(subscription.status)) {
    return {
      plan: subscription.plan,
      paymentProblemStatus: subscription.status,
    };
  }

  const freePlan = await findPlanById(tx, "free");

  return { plan: freePlan! };
}
