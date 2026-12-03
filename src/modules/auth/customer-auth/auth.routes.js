import express from "express";

import {
  sendOTP,
  verifyCaptainRegistrationOTP,
  verifyOTP,
} from "./otp/otp.controller.js";
import { sendEmailOtp, verifyEmailOtp } from "./email/email.controller.js";
import { googleLogin } from "./google/google.controller.js";

import { refreshAccessToken } from "./refresh.controller.js";
import { logoutCustomer } from "./logout.controller.js";
import { protectCustomer } from "../../../middleware/customerAuth.middleware.js";
import { getSessions, logoutAllSessions, revokeSession } from "../session.controller.js";

const router = express.Router();

// 🔹 OTP
router.post("/otp/send", sendOTP);
router.post("/otp/verify", verifyOTP);
router.post(
  "/otp/verify-captain-registration",
  verifyCaptainRegistrationOTP,
);

// 🔹 EMAIL
router.post("/email/send", sendEmailOtp);
router.post("/email/verify", verifyEmailOtp);

// 🔹 GOOGLE
router.post("/google", googleLogin);

// 🔹 TOKEN
router.post("/refresh", refreshAccessToken);
router.post("/logout", logoutCustomer);
router.post("/logout-all", protectCustomer, logoutAllSessions);
router.get("/sessions", protectCustomer, getSessions);
router.delete("/sessions/:sessionId", protectCustomer, revokeSession);


export default router;
