import express from "express";
import { errorHandler } from "./middleware/errorHandler";
import { notFound } from "./middleware/notFound";
import { router } from "./routes";
import { webhookRouter } from "./routes/webhook.routes";

// Builds the app without starting it, so tests can import it later.
export const app = express();

// Stripe signs the raw request bytes, so this must run before express.json() parses the body.
app.use("/webhooks", webhookRouter);
app.use(express.json());
app.use(router);

// Order matters: 404 after all routes, error handler last.
app.use(notFound);
app.use(errorHandler);
