import express from "express";
import { protect } from "../../../middleware/auth.middleware.js";
import { validate } from "../../../middleware/validate.middleware.js";
import {
  getMe,
  login,
  logout,
  refreshToken,
  verifyEmail,
} from "./auth.controller.js";
import { loginValidation } from "./auth.validation.js";
import { getSessions, logoutAllSessions, revokeSession } from "../session.controller.js";

const router = express.Router();

router.post("/login", validate(loginValidation), login);

router.post("/refresh-token", refreshToken);
router.get("/me", protect, getMe);
router.post("/logout", protect, logout);
router.post("/logout-all", protect, logoutAllSessions);
router.get("/sessions", protect, getSessions);
router.delete("/sessions/:sessionId", protect, revokeSession);
router.get("/verify-email", verifyEmail);

export default router;
