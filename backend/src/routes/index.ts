import { Router } from "express";
import { billingRouter } from "./billing.routes";
import { generateRouter } from "./generate.routes";
import { healthRouter } from "./health.routes";
import { usageRouter } from "./usage.routes";

// Mount every feature router here.
export const router = Router();

router.use("/health", healthRouter);
router.use("/generate", generateRouter);
router.use("/usage", usageRouter);
router.use("/billing", billingRouter);
