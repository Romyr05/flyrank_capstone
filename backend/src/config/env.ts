import { z } from "zod";

// Validate environment variables once at startup, so a missing or wrong value
// crashes immediately with a clear message instead of failing on the first query.
const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(3000),
  DATABASE_URL: z.string().startsWith("postgres"),
  STRIPE_SECRET: z
    .string()
    .startsWith("sk_test_", "Use a Stripe test-mode secret key (sk_test_...)"),
  STRIPE_WEBHOOK_SECRET: z.string().startsWith("whsec_"),
  STRIPE_PRO_PRICE_ID: z.string().startsWith("price_"),
  APP_BASE_URL: z.url(),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error(
    "Invalid environment variables:\n" + z.prettifyError(parsed.error),
  );
  process.exit(1);
}

export const env = parsed.data;
