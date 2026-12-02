import { Router } from "express";
import { generateRequestSchema } from "@capstone/shared";
import { postGenerate } from "../controllers/generate.controller";
import { authenticate } from "../middleware/authenticate";
import { validate } from "../middleware/validate";

export const generateRouter = Router();

generateRouter.post(
  "/",
  authenticate,
  validate({ body: generateRequestSchema }),
  postGenerate,
);
