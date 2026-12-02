import type { ErrorRequestHandler, Response } from "express";
import { ZodError } from "zod";
import type { ErrorResponse } from "@capstone/shared";
import { AppError } from "../errors/AppError";

function sendError(
  res: Response,
  status: number,
  error: ErrorResponse["error"],
) {
  res.status(status).json({ error } satisfies ErrorResponse);
}

// Registered LAST in app.ts. Express 5 forwards both thrown errors and
// rejected promises from async handlers here automatically.
export const errorHandler: ErrorRequestHandler = (err, _req, res, next) => {
  // Response already started streaming: let Express close the connection.
  if (res.headersSent) return next(err);

  // Expected failures thrown on purpose by our code.
  if (err instanceof AppError) {
    if (err.statusCode >= 500) console.error(err);
    if (err.headers) res.set(err.headers);
    return sendError(res, err.statusCode, {
      code: err.code,
      message: err.message,
      details: err.details,
    });
  }

  // Input that failed a Zod schema (see middleware/validate.ts).
  if (err instanceof ZodError) {
    return sendError(res, 400, {
      code: "VALIDATION_ERROR",
      message: "Request input is invalid",
      details: err.issues.map((issue) => ({
        path: issue.path.join("."),
        message: issue.message,
      })),
    });
  }

  // Body that is not valid JSON (thrown by express.json()).
  if (err?.type === "entity.parse.failed") {
    return sendError(res, 400, {
      code: "INVALID_JSON",
      message: "Request body is not valid JSON",
    });
  }

  // Anything else is a bug: log everything, reveal nothing.
  console.error(err);
  return sendError(res, 500, {
    code: "INTERNAL_ERROR",
    message: "Something went wrong",
  });
};
