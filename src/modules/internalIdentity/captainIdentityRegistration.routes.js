import express from "express";
import { requireCabService } from "../../middleware/cabServiceAuth.middleware.js";
import { registerCaptainIdentity } from "./captainIdentityRegistration.controller.js";

const router = express.Router();

router.post(
  "/captains/register",
  requireCabService,
  registerCaptainIdentity,
);

export default router;
