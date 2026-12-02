import type { RequestHandler } from "express";
import { AppError } from "../errors/AppError";

// Runs only when no route matched; hands a 404 to the central error handler.
export const notFound: RequestHandler = (req) => {
  throw new AppError(
    404,
    "NOT_FOUND",
    `Route ${req.method} ${req.path} not found`,
  );
};
