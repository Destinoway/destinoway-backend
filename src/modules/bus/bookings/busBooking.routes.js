import express from "express";
import { protectCustomer } from "../../../middleware/customerAuth.middleware.js";
import { protect } from "../../../middleware/auth.middleware.js";
import { checkPermission } from "../../../middleware/checkPermission.js";
import {
  getAdminBusBooking,
  getCustomerBusBooking,
  listAdminBusBookings,
  listCustomerBusBookings,
} from "./busBooking.controller.js";

const router = express.Router();
export const adminBusBookingRoutes = express.Router();

router.get("/", protectCustomer, listCustomerBusBookings);
router.get("/:bookingId", protectCustomer, getCustomerBusBooking);

adminBusBookingRoutes.use(protect, checkPermission("busBookings", "read"));
adminBusBookingRoutes.get("/", listAdminBusBookings);
adminBusBookingRoutes.get("/:bookingId", getAdminBusBooking);

export default router;
