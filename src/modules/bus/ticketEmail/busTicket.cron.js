import cron from "node-cron";
import { reconcilePendingBusTickets } from "../payments/busPayment.service.js";
import { sendPendingBusTicketEmails } from "./busTicketEmail.service.js";

// The supplier no longer emails customers, so our email is their only ticket.
// This covers tickets confirmed after the customer left and failed emails.
cron.schedule("*/10 * * * *", async () => {
  if (process.env.AKBAR_BUS_PAYMENTS_ENABLED !== "true") return;
  try {
    await reconcilePendingBusTickets();
    await sendPendingBusTicketEmails();
  } catch (error) {
    console.error("BUS TICKET CRON: failed", error.message);
  }
}, { noOverlap: true });
