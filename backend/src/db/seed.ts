import { eq, inArray } from "drizzle-orm";
import { env } from "../config/env";
import { hashApiKey } from "../utils/apiKey";
import { db, pool } from "./client";
import { plans, subscriptions, tenants } from "./schema";

const planRows = [
  {
    id: "free",
    name: "Free",
    apiCallLimit: 1_000,
    tokenLimit: 100_000,
    monthlyPriceCents: 0,
    stripePriceId: null,
  },
  {
    id: "pro",
    name: "Pro",
    apiCallLimit: 10_000,
    tokenLimit: 1_000_000,
    monthlyPriceCents: 2_000,
    stripePriceId: env.STRIPE_PRO_PRICE_ID,
  },
];

const demoTenants = [
  { name: "Demo Tenant A", apiKey: "demo_key_tenant_a" },
  { name: "Demo Tenant B", apiKey: "demo_key_tenant_b" },
  { name: "Demo Tenant C", apiKey: "demo_key_tenant_c" },
];

const pastDueDemo = {
  apiKey: "demo_key_tenant_c",
  stripeSubscriptionId: "sub_demo_past_due",
};

try {
  await db.transaction(async (tx) => {
    for (const plan of planRows) {
      await tx
        .insert(plans)
        .values(plan)
        .onConflictDoUpdate({ target: plans.id, set: plan });
    }

    await tx
      .insert(tenants)
      .values(
        demoTenants.map((t) => ({
          name: t.name,
          apiKeyHash: hashApiKey(t.apiKey),
        })),
      )
      .onConflictDoNothing({ target: tenants.apiKeyHash });

    const [pastDueTenant] = await tx
      .select({ id: tenants.id })
      .from(tenants)
      .where(eq(tenants.apiKeyHash, hashApiKey(pastDueDemo.apiKey)));

    await tx
      .insert(subscriptions)
      .values({
        tenantId: pastDueTenant!.id,
        planId: "pro",
        stripeSubscriptionId: pastDueDemo.stripeSubscriptionId,
        status: "past_due",
      })
      .onConflictDoNothing({ target: subscriptions.tenantId });
  });

  const seededPlans = await db.select().from(plans);
  const seededTenants = await db
    .select({ id: tenants.id, apiKeyHash: tenants.apiKeyHash })
    .from(tenants)
    .where(
      inArray(
        tenants.apiKeyHash,
        demoTenants.map((t) => hashApiKey(t.apiKey)),
      ),
    );

  console.log("Plans:");
  console.table(seededPlans);
  console.log("Demo tenants (send the key as the X-API-Key header):");
  console.table(
    demoTenants.map((t) => ({
      name: t.name,
      id: seededTenants.find((s) => s.apiKeyHash === hashApiKey(t.apiKey))?.id,
      apiKey: t.apiKey,
    })),
  );
} catch (err) {
  console.error("Seed failed:", err);
  process.exitCode = 1;
} finally {
  await pool.end();
}
