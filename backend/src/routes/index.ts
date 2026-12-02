import { Router } from "express";
import { generateRouter } from "./generate.routes";
import { healthRouter } from "./health.routes";

// Mount every feature router here.
export const router = Router();

router.use("/health", healthRouter);
router.use("/generate", generateRouter);
