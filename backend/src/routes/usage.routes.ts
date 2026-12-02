import { Router } from "express";
import { getUsageHandler } from "../controllers/usage.controller";
import { authenticate } from "../middleware/authenticate";

export const usageRouter = Router();

usageRouter.get("/", authenticate, getUsageHandler);
