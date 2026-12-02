import type Stripe from "stripe";
import { stripe } from "../config/stripe";
import { type Tx, withTransaction } from "../db/client";
import { findPlanByStripePriceId } from "../repositories/plan.repository";
import {
  claimNextStripeEvent,
  markStripeEventProcessed,
  recordStripeEventFailure,
} from "../repositories/stripeEvent.repository";
import { upsertSubscription } from "../repositories/subscription.repository";
import { setTenantStripeCustomerId } from "../repositories/tenant.repository";
import { ACTIVE_STATUSES } from "./entitlement.service";

const MAX_ATTEMPTS = 5;
const BASE_RETRY_SECONDS = 10;

type ClaimedEvent = { id: string; type: string; attempts: number };

export async function processNextStripeEvent(): Promise<boolean> {
  const state: { claimed?: ClaimedEvent } = {};

  try {
    return await withTransaction(async (tx) => {
      const event = await claimNextStripeEvent(tx);
      if (!event) return false;

      state.claimed = event;
      await applyStripeEvent(tx, event.payload as Stripe.Event);
      await markStripeEventProcessed(tx, event.id);
      return true;
    });
  } catch (err) {
    if (!state.claimed) throw err;
    await recordFailure(state.claimed, err);
    return true;
  }
}

async function applyStripeEvent(tx: Tx, event: Stripe.Event): Promise<void> {
  let subscriptionId: string | undefined;
  let tenantIdFromSession: string | undefined;

  if (event.type === "checkout.session.completed") {
    const session = event.data.object;
    if (session.mode !== "subscription") return;
    subscriptionId =
      typeof session.subscription === "string"
        ? session.subscription
        : session.subscription?.id;
    tenantIdFromSession = session.client_reference_id ?? undefined;
  } else if (
    event.type === "customer.subscription.updated" ||
    event.type === "customer.subscription.deleted"
  ) {
    subscriptionId = event.data.object.id;
  } else {
    return;
  }

  if (!subscriptionId) {
    throw new Error(`${event.type} ${event.id} has no subscription id`);
  }

  const subscription = await stripe.subscriptions.retrieve(subscriptionId);

  const tenantId = subscription.metadata.tenant_id ?? tenantIdFromSession;
  if (!tenantId) {
    throw new Error(`Subscription ${subscription.id} has no tenant_id`);
  }

  const priceId = subscription.items.data[0]?.price.id;
  const plan = priceId ? await findPlanByStripePriceId(tx, priceId) : undefined;
  if (!plan) {
    throw new Error(`No plan matches Stripe price ${priceId ?? "(none)"}`);
  }

  await upsertSubscription(
    tx,
    {
      tenantId,
      planId: plan.id,
      stripeSubscriptionId: subscription.id,
      status: subscription.status,
    },
    {
      replaceOtherSubscription: ACTIVE_STATUSES.includes(subscription.status),
    },
  );
  await setTenantStripeCustomerId(
    tx,
    tenantId,
    typeof subscription.customer === "string"
      ? subscription.customer
      : subscription.customer.id,
  );
}

async function recordFailure(event: ClaimedEvent, err: unknown): Promise<void> {
  const attempts = event.attempts + 1;
  const failed = attempts >= MAX_ATTEMPTS;
  const message = err instanceof Error ? err.message : String(err);

  await recordStripeEventFailure(event.id, {
    attempts,
    lastError: message,
    status: failed ? "failed" : "received",
    nextAttemptAt: new Date(
      Date.now() + BASE_RETRY_SECONDS * 1000 * 2 ** event.attempts,
    ),
  });

  if (failed) {
    console.error(
      `[ALERT] Stripe event ${event.id} (${event.type}) failed permanently after ${attempts} attempts: ${message}`,
    );
  } else {
    console.warn(
      `Stripe event ${event.id} (${event.type}) failed, attempt ${attempts}/${MAX_ATTEMPTS}; retrying: ${message}`,
    );
  }
}
