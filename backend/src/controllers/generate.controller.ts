import type { RequestHandler } from "express";
import { z } from "zod";
import type { GenerateRequest } from "@capstone/shared";
import { AppError } from "../errors/AppError";
import { getTenantId } from "../middleware/authenticate";
import { recordGeneration } from "../services/meter.service";

const idempotencyKeySchema = z.string().min(1).max(255);

export const postGenerate: RequestHandler = async (req, res) => {
  const idempotencyKey = idempotencyKeySchema.safeParse(
    req.get("Idempotency-Key"),
  );
  if (!idempotencyKey.success) {
    throw new AppError(
      400,
      "IDEMPOTENCY_KEY_REQUIRED",
      "Send an Idempotency-Key header of 1-255 characters",
    );
  }

  const result = await recordGeneration(
    getTenantId(req),
    idempotencyKey.data,
    req.body as GenerateRequest,
  );

  if (result.replayed) res.set("Idempotent-Replayed", "true");
  res.status(result.status).json(result.body);
};
