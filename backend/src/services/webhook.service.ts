import type Stripe from "stripe";
import { env } from "../config/env";
import { stripe } from "../config/stripe";
import { AppError } from "../errors/AppError";
import { insertStripeEvent } from "../repositories/stripeEvent.repository";

export const HANDLED_EVENT_TYPES = [
  "checkout.session.completed",
  "customer.subscription.updated",
  "customer.subscription.deleted",
];

export type WebhookResult = {
  received: true;
  status: "queued" | "duplicate" | "ignored";
};

export async function receiveStripeWebhook(
  rawBody: Buffer,
  signature: string | undefined,
): Promise<WebhookResult> {
  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(
      rawBody,
      signature ?? "",
      env.STRIPE_WEBHOOK_SECRET,
    );
  } catch (cause) {
    throw new AppError(
      400,
      "INVALID_SIGNATURE",
      "Stripe webhook signature verification failed",
      { cause },
    );
  }

  if (!HANDLED_EVENT_TYPES.includes(event.type)) {
    return { received: true, status: "ignored" };
  }

  const isNew = await insertStripeEvent({
    id: event.id,
    type: event.type,
    payload: event,
  });
  return { received: true, status: isNew ? "queued" : "duplicate" };
}
