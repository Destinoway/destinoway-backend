import express from "express";
import medicineProductRoutes from "./productAdd/medicineProduct.routes.js";

const router = express.Router();

router.use(medicineProductRoutes);

export default router;
