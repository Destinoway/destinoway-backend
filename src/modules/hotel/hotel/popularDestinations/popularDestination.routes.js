import express from "express";
import { protect } from "../../../../middleware/auth.middleware.js";
import { checkPermission } from "../../../../middleware/checkPermission.js";
import {
  createPopularHotelDestination,
  deletePopularHotelDestination,
  getPopularHotelDestinations,
  listAdminPopularHotelDestinations,
  updatePopularHotelDestination,
  validatePopularDestinationId,
} from "./popularDestination.controller.js";

const router = express.Router();
export const adminPopularHotelDestinations = express.Router();

router.get("/", getPopularHotelDestinations);

adminPopularHotelDestinations.use(protect);
adminPopularHotelDestinations.param("id", validatePopularDestinationId);

adminPopularHotelDestinations.get("/", checkPermission("popularHotelDestinations", "read"), listAdminPopularHotelDestinations);
adminPopularHotelDestinations.post("/", checkPermission("popularHotelDestinations", "write"), createPopularHotelDestination);
adminPopularHotelDestinations.post("/:id", checkPermission("popularHotelDestinations", "update"), updatePopularHotelDestination);
adminPopularHotelDestinations.delete("/:id", checkPermission("popularHotelDestinations", "delete"), deletePopularHotelDestination);

export default router;
