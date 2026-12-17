import express from "express";
import { protect } from "../../../middleware/auth.middleware.js";
import { checkPermission } from "../../../middleware/checkPermission.js";
import { validate } from "../../../middleware/validate.middleware.js";
import {
  createMedicineProduct,
  deleteMedicineProduct,
  getAdminMedicineProductById,
  getAdminMedicineProducts,
  getPublicMedicineProductById,
  getPublicMedicineProducts,
  updateMedicineProduct,
  updateMedicineProductStatus,
} from "./medicineProduct.controller.js";
import {
  createMedicineProductValidation,
  updateMedicineProductValidation,
  updateMedicineProductStatusValidation,
} from "./medicineProduct.validation.js";

const router = express.Router();

router.get("/medicines/products", getPublicMedicineProducts);
router.get("/medicines/products/:id", getPublicMedicineProductById);

router.post(
  "/admin/medicines/products",
  protect,
  checkPermission("medicineProducts", "write"),
  validate(createMedicineProductValidation),
  createMedicineProduct,
);
router.get(
  "/admin/medicines/products",
  protect,
  checkPermission("medicineProducts", "read"),
  getAdminMedicineProducts,
);
router.get(
  "/admin/medicines/products/:id",
  protect,
  checkPermission("medicineProducts", "read"),
  getAdminMedicineProductById,
);
router.patch(
  "/admin/medicines/products/:id",
  protect,
  checkPermission("medicineProducts", "update"),
  validate(updateMedicineProductValidation),
  updateMedicineProduct,
);
router.patch(
  "/admin/medicines/products/:id/status",
  protect,
  checkPermission("medicineProducts", "update"),
  validate(updateMedicineProductStatusValidation),
  updateMedicineProductStatus,
);
router.delete(
  "/admin/medicines/products/:id",
  protect,
  checkPermission("medicineProducts", "delete"),
  deleteMedicineProduct,
);

export default router;
