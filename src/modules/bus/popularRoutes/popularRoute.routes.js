import express from "express";
import { protect } from "../../../middleware/auth.middleware.js";
import { checkPermission } from "../../../middleware/checkPermission.js";
import {
  createPopularBusRoute,
  deletePopularBusRoute,
  getPopularBusRoutes,
  listAdminPopularBusRoutes,
  updatePopularBusRoute,
  validatePopularRouteId,
} from "./popularRoute.controller.js";

const router = express.Router();
export const adminPopularBusRoutes = express.Router();

router.get("/", getPopularBusRoutes);

adminPopularBusRoutes.use(protect);
adminPopularBusRoutes.param("id", validatePopularRouteId);

adminPopularBusRoutes.get("/", checkPermission("popularBusRoutes", "read"), listAdminPopularBusRoutes);
adminPopularBusRoutes.post("/", checkPermission("popularBusRoutes", "write"), createPopularBusRoute);
adminPopularBusRoutes.post("/:id", checkPermission("popularBusRoutes", "update"), updatePopularBusRoute);
adminPopularBusRoutes.delete("/:id", checkPermission("popularBusRoutes", "delete"), deletePopularBusRoute);

export default router;
