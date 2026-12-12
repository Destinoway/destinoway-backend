import { Router } from "express";
import { protect } from "../../middleware/auth.middleware.js";
import { checkPermission } from "../../middleware/checkPermission.js";
import { getBusMarkupController, updateBusMarkupController } from "./busMarkup.controller.js";

const router = Router();

router.get("/", protect, checkPermission("Markups", "read"), getBusMarkupController);
router.patch("/", protect, checkPermission("Markups", "update"), updateBusMarkupController);

export default router;
