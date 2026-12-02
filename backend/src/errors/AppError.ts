// Throw this anywhere (usually in a service) for an expected failure.
// The central error handler turns it into: res.status(statusCode).json({ error: { code, message, details } })
export class AppError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly details?: unknown;
  readonly headers?: Record<string, string>;

  constructor(
    statusCode: number,
    code: string,
    message: string,
    options?: {
      details?: unknown;
      cause?: unknown;
      headers?: Record<string, string>;
    },
  ) {
    super(message, { cause: options?.cause });
    this.name = "AppError";
    this.statusCode = statusCode;
    this.code = code;
    this.details = options?.details;
    this.headers = options?.headers;
  }
}
