import type { UsageType } from "@capstone/shared";

export type MeterValues = Record<UsageType, number>;

export type ExceededMeter = {
  meter: UsageType;
  used: number;
  requested: number;
  limit: number;
};

export function evaluateQuota(
  used: MeterValues,
  requested: MeterValues,
  limits: MeterValues,
): ExceededMeter[] {
  const meters: UsageType[] = ["api_calls", "ai_tokens"];
  return meters
    .filter((meter) => used[meter] + requested[meter] > limits[meter])
    .map((meter) => ({
      meter,
      used: used[meter],
      requested: requested[meter],
      limit: limits[meter],
    }));
}
