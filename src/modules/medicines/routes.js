import { medicineErrors } from "./errors.js";
import express from "express";
import medicineProductRoutes from "./productAdd/medicineProduct.routes.js";
import prescriptionUploadRoutes from "./prescriptionUpload/prescriptionUpload.routes.js";
import medicineRequestRoutes from "./requestCreate/medicineRequest.routes.js";

const router = express.Router();

router.use(medicineProductRoutes);
router.use(prescriptionUploadRoutes);
router.use(medicineRequestRoutes);

router.use(medicineErrors);
export default router;
