import cron from "node-cron";
import { sendPendingHotelVoucherEmails } from "./hotelVoucherEmail.service.js";

// Retries booking emails that failed or were interrupted by a restart.
cron.schedule("*/10 * * * *", async () => {
  // Without mail settings every retry would fail and use up the attempts.
  if (!process.env.M365_SENDER_EMAIL) return;
  try {
    await sendPendingHotelVoucherEmails();
  } catch (error) {
    console.error("HOTEL VOUCHER CRON: failed", error.message);
  }
}, { noOverlap: true });
