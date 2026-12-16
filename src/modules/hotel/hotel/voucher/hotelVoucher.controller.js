import { asyncHandler } from "../../../../middleware/asyncHandler.js";
import { readBookingLogo } from "../../../../utils/bookingPdf.js";
import ApiError from "../../../../utils/response/ApiError.js";
import HotelItinerary from "../itinerary/hotelItinerary.model.js";
import { getHotelVoucherData } from "./hotelVoucherData.js";
import { createHotelInvoicePdf, createHotelVoucherPdf } from "./hotelVoucherPdf.js";

const sendBookingPdf = async (req, res, name, createPdf) => {
  const { bookingRefNo } = req.params;
  if (!/^DW-\d{4}-(0[1-9]|1[0-2])-\d{8}$/.test(bookingRefNo)) {
    throw new ApiError(400, "Valid bookingRefNo is required");
  }
  const booking = await HotelItinerary.findOne({ bookingRefNo, userId: req.user._id }).lean();
  if (!booking) throw new ApiError(404, "Booking not found");
  if (booking.supplierBookingStatus !== "confirmed") {
    throw new ApiError(409, "Hotel booking is not confirmed yet");
  }
  // A cancelled voucher must not be used to check in. Its invoice stays available.
  if (name === "Voucher" && booking.cancellationStatus === "cancelled") {
    throw new ApiError(409, "This hotel booking has been cancelled");
  }

  const pdf = await createPdf(getHotelVoucherData(booking), await readBookingLogo());
  return res
    .set({
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${name}-${bookingRefNo}.pdf"`,
      "Cache-Control": "private, no-store",
    })
    .send(pdf);
};

// GET /api/v1/get-booking-details/:bookingRefNo/voucher
export const downloadHotelVoucher = asyncHandler((req, res) =>
  sendBookingPdf(req, res, "Voucher", createHotelVoucherPdf));

// GET /api/v1/get-booking-details/:bookingRefNo/invoice
export const downloadHotelInvoice = asyncHandler((req, res) =>
  sendBookingPdf(req, res, "Invoice", createHotelInvoicePdf));
