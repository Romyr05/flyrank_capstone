import type { RequestHandler } from "express";
import { receiveStripeWebhook } from "../services/webhook.service";

export const postStripeWebhook: RequestHandler = async (req, res) => {
  const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
  res.json(await receiveStripeWebhook(rawBody, req.get("Stripe-Signature")));
};
