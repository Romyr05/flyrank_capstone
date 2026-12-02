import type { HealthResponse } from "@capstone/shared";
import { AppError } from "../errors/AppError";
import { pingDatabase } from "../repositories/health.repository";

// Logic layer: decides what "healthy" means. Knows nothing about req/res.
export async function checkHealth(): Promise<HealthResponse> {
  try {
    await pingDatabase();
  } catch (cause) {
    throw new AppError(503, "DB_UNAVAILABLE", "Database is unreachable", {
      cause,
    });
  }
  return { status: "ok" };
}
