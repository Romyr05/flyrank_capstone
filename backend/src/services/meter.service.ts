import { createHash, randomUUID } from "node:crypto";
import type { GenerateRequest } from "@capstone/shared";
import { withTransaction } from "../db/client";
import { AppError } from "../errors/AppError";
import { lockTenant } from "../repositories/tenant.repository";
import {
  findUsageEventByKey,
  insertUsageEvent,
  sumUsage,
} from "../repositories/usage.repository";
import { currentMonthUtc, secondsUntil } from "../utils/period";
import { resolveEntitlement } from "./entitlement.service";
import { calculateTokenCost } from "./pricing.service";
import { evaluateQuota } from "./quota.service";

export type MeterResult = {
  status: number;
  body: unknown;
  replayed: boolean;
};

export async function recordGeneration(
  tenantId: string,
  idempotencyKey: string,
  request: GenerateRequest,
): Promise<MeterResult> {
  const requestHash = createHash("sha256")
    .update(JSON.stringify(request))
    .digest("hex");
  const now = new Date();

  return withTransaction(async (tx) => {
    await lockTenant(tx, tenantId);

    const existing = await findUsageEventByKey(tx, tenantId, idempotencyKey);
    if (existing) {
      if (existing.requestHash !== requestHash) {
        throw new AppError(
          422,
          "IDEMPOTENCY_KEY_REUSED",
          "This Idempotency-Key was already used with a different request body",
        );
      }
      return {
        status: existing.responseStatus,
        body: existing.responseBody,
        replayed: true,
      };
    }

    const { plan, paymentProblemStatus } = await resolveEntitlement(
      tx,
      tenantId,
    );
    if (paymentProblemStatus) {
      throw new AppError(
        402,
        "PAYMENT_REQUIRED",
        `Your subscription is ${paymentProblemStatus}. Update your payment method to continue.`,
        { details: { subscription_status: paymentProblemStatus } },
      );
    }

    const period = currentMonthUtc(now);
    const used = await sumUsage(tx, tenantId, period.start, period.end);
    const requested = {
      api_calls: 1,
      ai_tokens: request.input_tokens + request.output_tokens,
    };
    const limits = { api_calls: plan.apiCallLimit, ai_tokens: plan.tokenLimit };

    const exceeded = evaluateQuota(used, requested, limits);
    if (exceeded.length > 0) {
      const meters = exceeded.map((e) => e.meter).join(" and ");
      const advice =
        plan.id === "free"
          ? "Upgrade to Pro for higher limits, or wait"
          : "Wait";
      throw new AppError(
        429,
        "QUOTA_EXCEEDED",
        `Monthly ${meters} quota exceeded. ${advice} until it resets at ${period.end.toISOString()}.`,
        {
          details: {
            plan: plan.id,
            exceeded,
            resets_at: period.end.toISOString(),
          },
          headers: { "Retry-After": String(secondsUntil(period.end, now)) },
        },
      );
    }

    const id = randomUUID();
    const costNanodollars = calculateTokenCost({
      inputTokens: request.input_tokens,
      cachedInputTokens: request.cached_input_tokens,
      outputTokens: request.output_tokens,
      reasoningTokens: request.reasoning_tokens,
    });
    const body = {
      id,
      output: "Simulated AI response",
      usage: request,
      cost: { nanodollars: costNanodollars },
      quota: {
        api_calls: {
          used: used.api_calls + requested.api_calls,
          limit: limits.api_calls,
        },
        ai_tokens: {
          used: used.ai_tokens + requested.ai_tokens,
          limit: limits.ai_tokens,
        },
      },
    };

    await insertUsageEvent(tx, {
      id,
      tenantId,
      idempotencyKey,
      requestHash,
      apiCalls: requested.api_calls,
      inputTokens: request.input_tokens,
      cachedInputTokens: request.cached_input_tokens,
      outputTokens: request.output_tokens,
      reasoningTokens: request.reasoning_tokens,
      costNanodollars,
      responseStatus: 200,
      responseBody: body,
      createdAt: now,
    });

    return { status: 200, body, replayed: false };
  });
}
