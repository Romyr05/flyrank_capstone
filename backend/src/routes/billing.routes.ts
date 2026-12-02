import { Router } from "express";
import {
  getCheckoutCancel,
  getCheckoutSuccess,
  postCheckout,
} from "../controllers/billing.controller";
import { authenticate } from "../middleware/authenticate";

export const billingRouter = Router();

billingRouter.post("/checkout", authenticate, postCheckout);
billingRouter.get("/success", getCheckoutSuccess);
billingRouter.get("/cancel", getCheckoutCancel);
