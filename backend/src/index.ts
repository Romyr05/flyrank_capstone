import { app } from "./app";
import { env } from "./config/env";
import { startStripeEventWorker } from "./workers/stripeEvent.worker";

app.listen(env.PORT, () => {
  console.log(`backend listening on http://localhost:${env.PORT}`);
  startStripeEventWorker();
});
