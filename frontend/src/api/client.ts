import type { ZodType } from "zod";
import { errorResponseSchema } from "@capstone/shared";

// Error thrown for any non-2xx response, carrying the backend's { code, message }.
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(
    status: number,
    code: string,
    message: string,
    details?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

// Calls the backend and validates the response against a shared Zod schema,
// so a contract mismatch fails loudly here instead of deep inside a component.
export async function apiFetch<T>(
  path: string,
  schema: ZodType<T>,
  init?: RequestInit,
): Promise<T> {
  const res = await fetch(`/api${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", ...init?.headers },
  });
  const json: unknown = await res.json().catch(() => null);

  if (!res.ok) {
    const parsed = errorResponseSchema.safeParse(json);
    if (parsed.success) {
      const { code, message, details } = parsed.data.error;
      throw new ApiError(res.status, code, message, details);
    }
    throw new ApiError(
      res.status,
      "UNKNOWN_ERROR",
      `Request failed with status ${res.status}`,
    );
  }

  return schema.parse(json);
}
