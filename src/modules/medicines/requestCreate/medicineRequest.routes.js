import express from "express";
import { protect } from "../../../middleware/auth.middleware.js";
import { checkPermission } from "../../../middleware/checkPermission.js";
import { protectCustomer } from "../../../middleware/customerAuth.middleware.js";
import { validate } from "../../../middleware/validate.middleware.js";
import {
  createMedicineRequest,
  getAdminMedicineRequest,
  getAdminMedicineRequests,
  updateAdminMedicineRequestStatus,
} from "./medicineRequest.controller.js";
import {
  createMedicineRequestValidation,
  updateMedicineRequestStatusValidation,
} from "./medicineRequest.validation.js";

const router = express.Router();

router.post(
  "/medicines/requests",
  protectCustomer,
  validate(createMedicineRequestValidation),
  createMedicineRequest,
);

router.get(
  "/admin/medicines/requests",
  protect,
  checkPermission("medicines", "read"),
  getAdminMedicineRequests,
);
router.get(
  "/admin/medicines/requests/:requestId",
  protect,
  checkPermission("medicines", "read"),
  getAdminMedicineRequest,
);
router.patch(
  "/admin/medicines/requests/:requestId/status",
  protect,
  checkPermission("medicines", "update"),
  validate(updateMedicineRequestStatusValidation),
  updateAdminMedicineRequestStatus,
);

export default router;
