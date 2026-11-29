import express from "express";
import { requireInternalService } from "../../middleware/internalServiceAuth.middleware.js";
import { validateToken } from "./internalAuth.controller.js";

const router = express.Router();

router.post("/validate-token", requireInternalService, validateToken);

export default router;
