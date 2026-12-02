import { env } from "../config/env";
import { stripe } from "../config/stripe";
import { withTransaction } from "../db/client";
import { AppError } from "../errors/AppError";
import { resolveEntitlement } from "./entitlement.service";

export async function createCheckoutSession(
  tenantId: string,
): Promise<{ url: string }> {
  const { plan } = await withTransaction((tx) =>
    resolveEntitlement(tx, tenantId),
  );
  if (plan.id !== "free") {
    throw new AppError(
      409,
      "ALREADY_SUBSCRIBED",
      `This tenant already has a ${plan.name} subscription`,
    );
  }

  let url: string | null;
  try {
    const session = await stripe.checkout.sessions.create({
      mode: "subscription",
      line_items: [{ price: env.STRIPE_PRO_PRICE_ID, quantity: 1 }],
      client_reference_id: tenantId,
      subscription_data: { metadata: { tenant_id: tenantId } },
      success_url: `${env.APP_BASE_URL}/billing/success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${env.APP_BASE_URL}/billing/cancel`,
    });
    url = session.url;
  } catch (cause) {
    throw new AppError(
      502,
      "PAYMENT_PROVIDER_ERROR",
      "Could not create a Stripe Checkout session",
      { cause },
    );
  }

  if (!url) {
    throw new AppError(
      502,
      "PAYMENT_PROVIDER_ERROR",
      "Stripe did not return a Checkout URL",
    );
  }
  return { url };
}
