import type { RequestHandler } from "express";
import type { ZodType } from "zod";

type RequestSchemas = {
  body?: ZodType;
  params?: ZodType;
  query?: ZodType;
};

// Usage in a route: router.post("/", validate({ body: someSchema }), controller)
// Parses the request with schemas from @capstone/shared. On failure, the ZodError
// goes to the central error handler (400). On success, the parsed (cleaned) values
// replace the raw ones, so controllers and services only see valid data.
export const validate =
  (schemas: RequestSchemas): RequestHandler =>
  (req, _res, next) => {
    if (schemas.body) req.body = schemas.body.parse(req.body);
    if (schemas.params)
      req.params = schemas.params.parse(req.params) as typeof req.params;
    if (schemas.query) {
      // Express 5 makes req.query a read-only getter, so redefine it instead of assigning.
      Object.defineProperty(req, "query", {
        value: schemas.query.parse(req.query),
      });
    }
    next();
  };
