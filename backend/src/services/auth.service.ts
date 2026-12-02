import { AppError } from "../errors/AppError";
import { findTenantIdByApiKeyHash } from "../repositories/tenant.repository";
import { hashApiKey } from "../utils/apiKey";

export async function authenticateApiKey(
  apiKey: string | undefined,
): Promise<string> {
  if (!apiKey) {
    throw new AppError(401, "UNAUTHORIZED", "Missing X-API-Key header");
  }

  const tenantId = await findTenantIdByApiKeyHash(hashApiKey(apiKey));
  if (!tenantId) {
    throw new AppError(401, "UNAUTHORIZED", "Invalid API key");
  }

  return tenantId;
}
