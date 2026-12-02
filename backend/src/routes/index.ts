import { Router } from "express";
import { healthRouter } from "./health.routes";

// Mount every feature router here.
export const router = Router();

router.use("/health", healthRouter);
