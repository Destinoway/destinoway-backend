import cron from "node-cron";
import { markExpiredSessions } from "./session.service.js";

cron.schedule("15 3 * * *", async () => {
  try {
    await markExpiredSessions();
  } catch {
    console.error("Session expiry cleanup failed");
  }
}, { timezone: "UTC" });
