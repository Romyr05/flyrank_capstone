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

export async function findTenantIdByApiKeyHash(
  apiKeyHash: string,
): Promise<string | undefined> {
  const [row] = await db
    .select({ id: tenants.id })
    .from(tenants)
    .where(eq(tenants.apiKeyHash, apiKeyHash));
  return row?.id;
}
