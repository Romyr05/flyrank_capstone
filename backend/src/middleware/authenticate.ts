import type { Request, RequestHandler } from "express";
import { authenticateApiKey } from "../services/auth.service";

export const authenticate: RequestHandler = async (req, _res, next) => {
  req.tenantId = await authenticateApiKey(req.get("X-API-Key"));
  next();
};

export function getTenantId(req: Request): string {
  if (!req.tenantId) {
    throw new Error("not authenticated");
  }
  return req.tenantId;
}
