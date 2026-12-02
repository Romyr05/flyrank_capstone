import { eq } from "drizzle-orm";
import { db, type Tx } from "../db/client";
import { tenants } from "../db/schema";

export async function lockTenant(tx: Tx, tenantId: string): Promise<void> {
  await tx
    .select({ id: tenants.id })
    .from(tenants)
    .where(eq(tenants.id, tenantId))
    .for("update");
}

export async function setTenantStripeCustomerId(
  tx: Tx,
  tenantId: string,
  stripeCustomerId: string,
): Promise<void> {
  await tx
    .update(tenants)
    .set({ stripeCustomerId })
    .where(eq(tenants.id, tenantId));
}

export async function findTenantIdByApiKeyHash(
  apiKeyHash: string,
): Promise<string | undefined> {
  const [row] = await db
    .select({ id: tenants.id })
    .from(tenants)
    .where(eq(tenants.apiKeyHash, apiKeyHash));
  return row?.id;
}
