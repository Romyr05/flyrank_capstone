import { withTransaction } from "../db/client";
import { sumUsage } from "../repositories/usage.repository";
import { currentMonthUtc } from "../utils/period";
import { resolveEntitlement } from "./entitlement.service";
import { nanodollarsToCents } from "./pricing.service";

export async function getUsage(tenantId: string, now: Date) {
  const period = currentMonthUtc(now);

  return withTransaction(async (tx) => {
    const { plan } = await resolveEntitlement(tx, tenantId);
    const used = await sumUsage(tx, tenantId, period.start, period.end);

    const tokenCostCents = nanodollarsToCents(used.cost_nanodollars);

    return {
      tenant_id: tenantId,
      plan: plan.id,
      period: {
        start: period.start.toISOString(),
        end: period.end.toISOString(),
      },
      api_calls: { used: used.api_calls, limit: plan.apiCallLimit },
      ai_tokens: { used: used.ai_tokens, limit: plan.tokenLimit },
      cost: {
        token_cost_nanodollars: used.cost_nanodollars,
        token_cost_cents: tokenCostCents,
        subscription_cents: plan.monthlyPriceCents,
        total_cents: plan.monthlyPriceCents + tokenCostCents,
      },
    };
  });
}
