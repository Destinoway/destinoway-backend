import express from "express";
import { protect } from "../../../middleware/auth.middleware.js";
import { checkPermission } from "../../../middleware/checkPermission.js";
import { validate } from "../../../middleware/validate.middleware.js";
import {
  createMedicineProduct,
  getAdminMedicineProductById,
  getAdminMedicineProducts,
  getPublicMedicineProductById,
  getPublicMedicineProducts,
  updateMedicineProduct,
} from "./medicineProduct.controller.js";
import { createMedicineProductValidation } from "./medicineProduct.validation.js";

const router = express.Router();

router.get("/medicines/products", getPublicMedicineProducts);
router.get("/medicines/products/:id", getPublicMedicineProductById);

router.post(
  "/admin/medicines/products",
  protect,
  checkPermission("medicines", "write"),
  validate(createMedicineProductValidation),
  createMedicineProduct,
);
router.get(
  "/admin/medicines/products",
  protect,
  checkPermission("medicines", "read"),
  getAdminMedicineProducts,
);
router.get(
  "/admin/medicines/products/:id",
  protect,
  checkPermission("medicines", "read"),
  getAdminMedicineProductById,
);
router.patch(
  "/admin/medicines/products/:id",
  protect,
  checkPermission("medicines", "update"),
  validate(
    createMedicineProductValidation.fork(
      ["name", "packSize"],
      (field) => field.optional(),
    ),
  ),
  updateMedicineProduct,
);

export default router;
