import { eq } from "drizzle-orm";
import type { Tx } from "../db/client";
import { subscriptions } from "../db/schema";

export async function upsertSubscription(
  tx: Tx,
  subscription: {
    tenantId: string;
    planId: string;
    stripeSubscriptionId: string;
    status: string;
  },
  options: { replaceOtherSubscription: boolean },
): Promise<void> {
  await tx
    .insert(subscriptions)
    .values(subscription)
    .onConflictDoUpdate({
      target: subscriptions.tenantId,
      set: {
        planId: subscription.planId,
        stripeSubscriptionId: subscription.stripeSubscriptionId,
        status: subscription.status,
        updatedAt: new Date(),
      },
      setWhere: options.replaceOtherSubscription
        ? undefined
        : eq(
            subscriptions.stripeSubscriptionId,
            subscription.stripeSubscriptionId,
          ),
    });
}
