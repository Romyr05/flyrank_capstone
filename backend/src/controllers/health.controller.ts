import type { RequestHandler } from "express";
import { checkHealth } from "../services/health.service";

// HTTP layer: read the request, call the service, send the response.
// No try/catch needed: Express 5 sends thrown/rejected errors to the error handler.
export const getHealth: RequestHandler = async (_req, res) => {
  const result = await checkHealth();
  res.json(result);
};
