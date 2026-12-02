import express, { Router } from "express";
import { postStripeWebhook } from "../controllers/webhook.controller";

export const webhookRouter = Router();

webhookRouter.post(
  "/stripe",
  express.raw({ type: "application/json" }),
  postStripeWebhook,
);
