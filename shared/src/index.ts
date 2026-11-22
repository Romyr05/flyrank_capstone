import { z } from "zod";

// Contracts that both backend and frontend must agree on.
// Server-only rules (pricing constants, quota math, secrets) do NOT belong here.

export const planSchema = z.enum(["free", "pro"]);
export type Plan = z.infer<typeof planSchema>;

export const usageTypeSchema = z.enum(["api_calls", "ai_tokens"]);
export type UsageType = z.infer<typeof usageTypeSchema>;

export const healthResponseSchema = z.object({
  status: z.literal("ok"),
});
export type HealthResponse = z.infer<typeof healthResponseSchema>;
