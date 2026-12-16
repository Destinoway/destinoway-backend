// import dotenv from "dotenv";
// import app from "./app.js";
// import { connectDB } from "./config/db.js";

// import "./modules/priceMarkup/markup/cron/markup.cron.js";
// import "./modules/promotionEngine/couponExpiry.job.js";

// // import {
// //   disableExpiredCoupons
// // } from "./modules/promotionEngine/couponExpiry.service.js";

// dotenv.config();

// const PORT = process.env.PORT || 8000;

// connectDB();

// app.listen(PORT, () => {
//   console.log(`🚀 Server running on port ${PORT}`);
// });
import "dotenv/config";

import app from "./app.js";
import { connectDB } from "./config/db.js";

import "./modules/priceMarkup/markup/cron/markup.cron.js";
import "./modules/promotionEngine/couponExpiry.job.js";
import "./modules/hotel/supplier/akbar/akbarTokenRefresh.cron.js";
import "./modules/auth/sessionCleanup.cron.js";
import "./modules/bus/ticketEmail/busTicket.cron.js";
import "./modules/hotel/hotel/voucher/hotelVoucher.cron.js";
import "./modules/cancellation/cancellation.cron.js";

const PORT = process.env.PORT || 8000;

connectDB();

app.listen(PORT, () => {
});
