import type { RequestHandler } from "express";
import { getTenantId } from "../middleware/authenticate";
import { createCheckoutSession } from "../services/billing.service";

export const postCheckout: RequestHandler = async (req, res) => {
  res.json(await createCheckoutSession(getTenantId(req)));
};

export const getCheckoutSuccess: RequestHandler = (_req, res) => {
  res.json({
    status: "checkout_complete",
    message:
      "Payment received by Stripe. Your plan changes to Pro once the webhook is processed; check GET /usage.",
  });
};

export const getCheckoutCancel: RequestHandler = (_req, res) => {
  res.json({
    status: "checkout_canceled",
    message: "Checkout was canceled. Your plan has not changed.",
  });
};
