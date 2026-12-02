import { processNextStripeEvent } from "../services/stripeSync.service";

const POLL_INTERVAL_MS = 2000;

export function startStripeEventWorker(): void {
  let running = false;

  setInterval(async () => {
    if (running) return;
    running = true;
    try {
      let processed = true;
      while (processed) processed = await processNextStripeEvent();
    } catch (err) {
      console.error("Stripe event worker tick failed:", err);
    } finally {
      running = false;
    }
  }, POLL_INTERVAL_MS);
}
