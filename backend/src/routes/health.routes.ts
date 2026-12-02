import { Router } from "express";
import { getHealth } from "../controllers/health.controller";

// Routes only map paths + middleware to controllers.
export const healthRouter = Router();

healthRouter.get("/", getHealth);
