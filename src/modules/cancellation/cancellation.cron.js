import cron from "node-cron";
import { busCancellationNotice } from "../bus/payments/busCancellationNotice.js";
import { hotelCancellationNotice } from "../hotel/hotel/payments/hotelCancellationNotice.js";

// Retries cancellation emails that failed or were interrupted by a restart.
cron.schedule("*/10 * * * *", async () => {
  // Without mail settings every retry would fail and use up the attempts.
  if (!process.env.M365_SENDER_EMAIL) return;
  for (const notice of [busCancellationNotice, hotelCancellationNotice]) {
    try {
      await notice.sendPending();
    } catch (error) {
      console.error("CANCELLATION EMAIL CRON: failed", error.message);
    }
  }
}, { noOverlap: true });
