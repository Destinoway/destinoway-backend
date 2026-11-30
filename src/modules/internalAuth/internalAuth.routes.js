import express from "express";
import { requireInternalService } from "../../middleware/internalServiceAuth.middleware.js";
import {
  getCustomerProfile,
  validateToken,
} from "./internalAuth.controller.js";

const router = express.Router();

router.post("/validate-token", requireInternalService, validateToken);
router.post("/customer-profile", requireInternalService, getCustomerProfile);

export default router;
