import { eq } from "drizzle-orm";
import { db } from "../db/client";
import { tenants } from "../db/schema";

export async function findTenantIdByApiKeyHash(
  apiKeyHash: string,
): Promise<string | undefined> {
  const [row] = await db
    .select({ id: tenants.id })
    .from(tenants)
    .where(eq(tenants.apiKeyHash, apiKeyHash));
  return row?.id;
}
