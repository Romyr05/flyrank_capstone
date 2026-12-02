import { z } from "zod";

// Contracts that both backend and frontend must agree on.
// Server-only rules (pricing constants, quota math, secrets) do NOT belong here.

export const planSchema = z.enum(["free", "pro"]);
export type Plan = z.infer<typeof planSchema>;

export const usageTypeSchema = z.enum(["api_calls", "ai_tokens"]);
export type UsageType = z.infer<typeof usageTypeSchema>;

const tokenCountSchema = z.number().int().min(0).max(1_000_000);

export const generateRequestSchema = z
  .object({
    input_tokens: tokenCountSchema,
    cached_input_tokens: tokenCountSchema.default(0),
    output_tokens: tokenCountSchema,
    reasoning_tokens: tokenCountSchema.default(0),
  })
  .refine((body) => body.cached_input_tokens <= body.input_tokens, {
    message: "cached_input_tokens cannot exceed input_tokens",
    path: ["cached_input_tokens"],
  })
  .refine((body) => body.reasoning_tokens <= body.output_tokens, {
    message: "reasoning_tokens cannot exceed output_tokens",
    path: ["reasoning_tokens"],
  });
export type GenerateRequest = z.infer<typeof generateRequestSchema>;

export const healthResponseSchema = z.object({
  status: z.literal("ok"),
});
export type HealthResponse = z.infer<typeof healthResponseSchema>;

// Shape of every error the backend sends (built by its central error handler).
export const errorResponseSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.unknown().optional(),
  }),
});
export type ErrorResponse = z.infer<typeof errorResponseSchema>;
