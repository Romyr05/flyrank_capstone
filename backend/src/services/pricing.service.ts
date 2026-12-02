import { NANODOLLARS_PER_CENT, NANODOLLARS_PER_TOKEN } from "../config/pricing";

export type TokenUsage = {
  inputTokens: number;
  cachedInputTokens: number;
  outputTokens: number;
  reasoningTokens: number;
};

export function calculateTokenCost(usage: TokenUsage): number {
  const uncachedInputTokens = usage.inputTokens - usage.cachedInputTokens;
  return (
    uncachedInputTokens * NANODOLLARS_PER_TOKEN.input +
    usage.cachedInputTokens * NANODOLLARS_PER_TOKEN.cachedInput +
    usage.outputTokens * NANODOLLARS_PER_TOKEN.output
  );
}

export function nanodollarsToCents(nanodollars: number): number {
  return Math.floor(
    (nanodollars + NANODOLLARS_PER_CENT / 2) / NANODOLLARS_PER_CENT,
  );
}
