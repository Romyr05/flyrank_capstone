import { db } from "../db/client";
import { stripeEvents } from "../db/schema";

export async function insertStripeEvent(event: {
  id: string;
  type: string;
  payload: unknown;
}): Promise<boolean> {
  const inserted = await db
    .insert(stripeEvents)
    .values(event)
    .onConflictDoNothing({ target: stripeEvents.id })
    .returning({ id: stripeEvents.id });
  return inserted.length > 0;
}
