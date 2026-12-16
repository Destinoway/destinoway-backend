import { asyncHandler } from "../../../middleware/asyncHandler.js";
import { sendSuccess } from "../../../utils/response/ApiResponse.js";
import { readBookingLogo } from "../../../utils/bookingPdf.js";
import BusBooking from "../payments/busBooking.model.js";
import { busCouponPricing } from "../payments/busCoupons.js";
import { getBusTicketData } from "../ticketEmail/busTicketData.js";
import { createBusInvoicePdf, createBusTicketPdf } from "../ticketEmail/busTicketPdf.js";
import { ensureBusBookingRefNo, busBookingIdFilter } from "./busBookingRefNo.js";

const summary = async (booking) => {
  const seatNames = booking.seatName.split(",").map((seat) => seat.trim());
  return {
    bookingId: await ensureBusBookingRefNo(booking),
    bookedAt: booking.createdAt,
    journeyDate: booking.journeyDate,
    journey: booking.journey ?? null,
    seatNames,
    passengerCount: seatNames.length,
    amount: booking.customerAmount,
    currency: booking.currency,
    paymentStatus: booking.paymentStatus,
    supplierStatus: booking.supplierStatus,
    supplierBookStatus: booking.supplierBookStatus ?? null,
    bookingReferenceNo: booking.bookingReferenceNo ?? null,
    supplierPnr: booking.supplierPnr ?? null,
    ticketNumber: booking.ticketNumber ?? null,
    cancellationStatus: booking.cancellationStatus ?? null,
    cancellationId: booking.cancellationId ?? null,
  };
};

const fail = (statusCode, message) => {
  throw Object.assign(new Error(message), { statusCode });
};

const listBookings = async (req, res, filter) => {
  const page = Number(req.query.page ?? 1);
  const limit = Number(req.query.limit ?? 20);
  if (!Number.isSafeInteger(page) || page < 1 || page > 100000 ||
      !Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
    fail(400, "Invalid bus booking pagination");
  }

  const [bookings, total] = await Promise.all([
    BusBooking.find(filter)
      .select("bookingRefNo createdAt journeyDate journey seatName customerAmount currency paymentStatus supplierStatus supplierBookStatus bookingReferenceNo supplierPnr ticketNumber cancellationStatus cancellationId")
      .sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    BusBooking.countDocuments(filter),
  ]);

  return sendSuccess(res, "Bus bookings fetched", {
    bookings: await Promise.all(bookings.map(summary)),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  });
};

const getBooking = async (req, res, filter, includePaymentDetails = false) => {
  const { bookingId } = req.params;
  const booking = await BusBooking.findOne({ ...busBookingIdFilter(bookingId), ...filter }).lean();
  if (!booking) fail(404, "Bus booking not found");

  const details = await summary(booking);
  const passengers = Array.isArray(booking.passenger) ? booking.passenger : [booking.passenger];
  const ticketBySeat = new Map((booking.seatTickets ?? []).map((ticket) => [ticket.seatName, ticket]));

  return sendSuccess(res, "Bus booking fetched", {
    ...details,
    busServiceId: booking.busServiceId,
    boardingPointId: booking.buid,
    droppingPointId: booking.duid,
    passengers: passengers.map(({ title, firstName, lastName, age, gender }, index) => {
      const seatName = details.seatNames[index];
      const ticket = ticketBySeat.get(seatName);
      return {
        title,
        firstName,
        lastName,
        age,
        gender: (typeof gender === "string" && gender.trim()) || ticket?.gender || null,
        seatName,
        ticketNumber: ticket?.ticketNumber ?? (details.seatNames.length === 1 ? details.ticketNumber : null),
      };
    }),
    contact: { email: booking.contact?.email, phone: booking.contact?.phone },
    refundId: booking.refundId ?? null,
    ...(includePaymentDetails && {
      customerId: booking.userId,
      ...busCouponPricing(booking),
      razorpayOrderId: booking.razorpayOrderId ?? null,
      razorpayPaymentId: booking.razorpayPaymentId ?? null,
    }),
  });
};

// GET /api/v1/bus/bookings
export const listCustomerBusBookings = asyncHandler((req, res) =>
  listBookings(req, res, { userId: req.user._id }));

// GET /api/v1/bus/bookings/:bookingId
export const getCustomerBusBooking = asyncHandler((req, res) =>
  getBooking(req, res, { userId: req.user._id }));

const sendBookingPdf = async (req, res, name, createPdf) => {
  const booking = await BusBooking.findOne({
    ...busBookingIdFilter(req.params.bookingId),
    userId: req.user._id,
  }).lean();
  if (!booking) fail(404, "Bus booking not found");
  if (booking.supplierStatus !== "confirmed") fail(409, "Bus ticket is not confirmed yet");
  // A cancelled ticket must not be used to travel. Its invoice stays available.
  if (name === "Ticket" && booking.cancellationStatus === "submitted") {
    fail(409, "This bus ticket has been cancelled");
  }

  const bookingRefNo = await ensureBusBookingRefNo(booking);
  const pdf = await createPdf(getBusTicketData({ ...booking, bookingRefNo }), await readBookingLogo());
  return res
    .set({
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${name}-${bookingRefNo}.pdf"`,
      "Cache-Control": "private, no-store",
    })
    .send(pdf);
};

// GET /api/v1/bus/bookings/:bookingId/ticket
export const downloadBusTicket = asyncHandler((req, res) =>
  sendBookingPdf(req, res, "Ticket", createBusTicketPdf));

// GET /api/v1/bus/bookings/:bookingId/invoice
export const downloadBusInvoice = asyncHandler((req, res) =>
  sendBookingPdf(req, res, "Invoice", createBusInvoicePdf));

// Admin: all bookings
export const listAdminBusBookings = asyncHandler((req, res) => listBookings(req, res, {}));

// Admin: one booking, with payment details
export const getAdminBusBooking = asyncHandler((req, res) => getBooking(req, res, {}, true));
