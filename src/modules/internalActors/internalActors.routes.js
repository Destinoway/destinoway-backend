import express from "express";
import { requireCabService } from "../../middleware/cabServiceAuth.middleware.js";
import { grantCaptain, revokeCaptain } from "./internalActors.controller.js";

const router = express.Router();

router.post("/captain/grant", requireCabService, grantCaptain);
router.post("/captain/revoke", requireCabService, revokeCaptain);

export default router;
