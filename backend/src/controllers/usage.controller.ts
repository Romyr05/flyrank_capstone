import type { RequestHandler } from "express";
import { getTenantId } from "../middleware/authenticate";
import { getUsage } from "../services/usage.service";

export const getUsageHandler: RequestHandler = async (req, res) => {
  res.json(await getUsage(getTenantId(req), new Date()));
};
