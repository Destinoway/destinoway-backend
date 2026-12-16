import express from "express";
import { protectCustomer } from "../../../../middleware/customerAuth.middleware.js";
import { downloadHotelInvoice, downloadHotelVoucher } from "../voucher/hotelVoucher.controller.js";
import {
  cancelHotelBookingController,
  getHotelRequeryByUserController,
} from "./requery.controller.js";

const router = express.Router();

router.get(
  "/get-booking-details/:bookingRefNo",
  protectCustomer,
  getHotelRequeryByUserController,
);

router.get(
  "/get-booking-details",
  protectCustomer,
  getHotelRequeryByUserController,
);

router.get(
  "/get-booking-details/:bookingRefNo/voucher",
  protectCustomer,
  downloadHotelVoucher,
);

router.get(
  "/get-booking-details/:bookingRefNo/invoice",
  protectCustomer,
  downloadHotelInvoice,
);

router.post(
  "/cancel-booking/:bookingRefNo",
  protectCustomer,
  cancelHotelBookingController,
);

export default router;
