import { createHmac, timingSafeEqual } from "node:crypto";
import Razorpay from "razorpay";
import BusBooking from "./busBooking.model.js";
import { busCouponPricing, getBusCouponOffers } from "./busCoupons.js";
import { busMinorUnits as minorUnits } from "../busPricing.js";
import { startAkbarBusPay } from "./adapters/akbar/startPay.api.js";
import { getAkbarBookedBusItinerary } from "./adapters/akbar/getBusItinerary.api.js";

import { buildAkbarBusCancellation, submitAkbarBusCancellation } from "./adapters/akbar/cancelBooking.api.js";

import { ensureBusBookingRefNo, busBookingIdFilter } from "../bookings/busBookingRefNo.js";
import {
  registerBusCertificationPaymentOrder,
  runWithBusCertificationPaymentOrder,
} from "../utils/busLogger.js";
import { getBusBookingUserMessage } from "../utils/busUserMessage.js";
import { pendingEmail } from "../../cancellation/bookingEmailJob.js";
import { busCancellationNotice } from "./busCancellationNotice.js";
import { notifyBusBookingConfirmed } from "./busBookingNotification.js";
import { queueBusTicketEmail, sendBusTicketEmail } from "../ticketEmail/busTicketEmail.service.js";

const fail = (message, statusCode = 409) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  throw error;
};

const gateway = () => {
  if (!process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET) fail("Razorpay is not configured", 503);
  return new Razorpay({ key_id: process.env.RAZORPAY_KEY_ID, key_secret: process.env.RAZORPAY_KEY_SECRET });
};

const state = async (booking) => ({
  bookingId: await ensureBusBookingRefNo(booking),
  busServiceId: booking.busServiceId,
  ...busCouponPricing(booking),
  paymentStatus: booking.paymentStatus,
  supplierStatus: booking.supplierStatus,
  supplierBookStatus: booking.supplierBookStatus,
  supplierPnr: booking.supplierPnr,
  ticketNumber: booking.ticketNumber,
  bookingReferenceNo: booking.bookingReferenceNo,
  refundId: booking.refundId,
  cancellationStatus: booking.cancellationStatus ?? null,
  cancellationId: booking.cancellationId ?? null,
  userMessage: getBusBookingUserMessage(booking),
});

const getOwned = async (bookingId, userId) => {
  const booking = await BusBooking.findOne({ ...busBookingIdFilter(bookingId), userId });
  if (!booking) fail("Bus booking not found", 404);
  return booking;
};

const holdWindowMs = 10 * 60 * 1000;

const checkHold = (booking) => {
  if (Date.now() - booking.createdAt.getTime() > holdWindowMs) {
    fail("Bus itinerary has expired; search and select the bus again");
  }
};

export const getBusBookingCoupons = async ({ bookingId, userId }) => {
  const booking = await getOwned(bookingId, userId);
  const pricing = busCouponPricing(booking);
  const availableCoupons = booking.paymentStatus === "unpaid" &&
    booking.supplierStatus === "not_started" &&
    Date.now() - booking.createdAt.getTime() <= holdWindowMs
    ? await getBusCouponOffers(booking)
    : [];
  return { ...pricing, availableCoupons };
};

export const updateBusBookingCoupon = async ({ bookingId, userId, couponCode }) => {
  if (couponCode !== null && (typeof couponCode !== "string" || !couponCode.trim() || couponCode.length > 128)) {
    fail("Provide a coupon code or null to remove it", 400);
  }
  const booking = await getOwned(bookingId, userId);
  checkHold(booking);
  if (booking.paymentStatus !== "unpaid" || booking.supplierStatus !== "not_started") {
    fail("Coupon cannot be changed after payment processing starts");
  }
  const { seatFareBeforeCoupon } = busCouponPricing(booking);
  const availableCoupons = await getBusCouponOffers(booking);
  const coupon = couponCode === null
    ? null
    : availableCoupons.find(({ code }) => code === couponCode.trim().toUpperCase());
  if (couponCode !== null && !coupon) fail("Coupon is invalid or not applicable", 400);
  const couponDiscount = coupon?.discount ?? 0;
  const updatedBooking = await BusBooking.findOneAndUpdate(
    {
      _id: booking._id, userId, paymentStatus: "unpaid", supplierStatus: "not_started",
      createdAt: { $gte: new Date(Date.now() - holdWindowMs) },
      updatedAt: booking.updatedAt,
    },
    { $set: {
      seatFareBeforeCoupon,
      couponCode: coupon?.code ?? null,
      couponDiscount,
      customerAmount: (minorUnits(seatFareBeforeCoupon) - minorUnits(couponDiscount)) / 100,
    } },
    { returnDocument: "after" },
  );
  if (!updatedBooking) fail("Bus booking changed; refresh pricing before changing the coupon");
  return { ...busCouponPricing(updatedBooking), availableCoupons };
};

export const createBusPaymentOrder = async ({ bookingId, userId }) => {
  if (process.env.AKBAR_BUS_PAYMENTS_ENABLED !== "true") fail("Bus payments are not enabled", 503);
  if (!process.env.AKBAR_BUS_BROWSER_KEY) fail("Akbar bus browser key is not configured", 503);
  if (!Number.isSafeInteger(Number(process.env.AKBAR_BUS_FYEAR_ID)) || Number(process.env.AKBAR_BUS_FYEAR_ID) <= 0) fail("AKBAR_BUS_FYEAR_ID is not configured", 503);
  const booking = await getOwned(bookingId, userId);
  checkHold(booking);
  if (booking.paymentStatus === "order_created" && booking.razorpayOrderId) {
    registerBusCertificationPaymentOrder(booking.razorpayOrderId);
    return { ...(await state(booking)), checkout: { keyId: process.env.RAZORPAY_KEY_ID, orderId: booking.razorpayOrderId, amount: minorUnits(booking.customerAmount), currency: "INR" } };
  }
  if (booking.paymentStatus !== "unpaid") fail("Bus payment order is already being processed");

  if (booking.couponCode) {
    const offers = await getBusCouponOffers(booking);
    const offer = offers.find(({ code }) => code === booking.couponCode);
    if (offer?.discount !== booking.couponDiscount) {
      fail("Coupon pricing changed; apply an available coupon or remove the coupon before paying");
    }
  }

  const claimed = await BusBooking.findOneAndUpdate(
    {
      _id: booking._id, userId, paymentStatus: "unpaid", supplierStatus: "not_started",
      createdAt: { $gte: new Date(Date.now() - holdWindowMs) },
      updatedAt: booking.updatedAt,
      couponCode: booking.couponCode ?? null,
      customerAmount: booking.customerAmount,
    },
    { $set: { paymentStatus: "order_creating" } },
    { returnDocument: "after" },
  );
  if (!claimed) fail("Bus payment order is already being created");

  try {
    const order = await gateway().orders.create({
      amount: minorUnits(claimed.customerAmount),
      currency: "INR",
      receipt: String(claimed._id),
      notes: { module: "bus", busBookingId: String(claimed._id), busServiceId: claimed.busServiceId },
    });
    claimed.razorpayOrderId = order.id;
    claimed.paymentStatus = "order_created";
    await claimed.save();
    registerBusCertificationPaymentOrder(order.id);
    return { ...(await state(claimed)), checkout: { keyId: process.env.RAZORPAY_KEY_ID, orderId: order.id, amount: order.amount, currency: order.currency } };
  } catch (error) {
    // An order may exist remotely if persistence failed. Keep the lock in that
    // case, so a retry cannot create an untracked second order.
    if (!claimed.razorpayOrderId) {
      await BusBooking.updateOne({ _id: claimed._id, paymentStatus: "order_creating" }, { $set: { paymentStatus: "unpaid" } });
    }
    throw error;
  }
};

const refundDefinitiveFailure = async (booking) => {
  booking.paymentStatus = "refund_pending";
  await booking.save();
  try {
    const refund = await gateway().payments.refund(booking.razorpayPaymentId, { amount: minorUnits(booking.customerAmount) });
    booking.refundId = refund.id;
    await booking.save();
  } catch (error) {
    booking.lastError = `Refund pending: ${error.message}`;
    await booking.save();
  }
};

const reconcileTicket = async (booking) => {
  try {
    const itinerary = await getAkbarBookedBusItinerary(booking);
    const onward = itinerary.busDomItineraryBus?.busDomItineraryOnward?.[0]?.busDomTrvItiResBusDetails;
    const passengers = itinerary.busDomItineraryPassengers ?? [];
    const seatKey = (name) => String(name ?? "").trim().toUpperCase();
    const ticketsBySeat = new Map(
      passengers
        .filter((passenger) => seatKey(passenger?.seatName) && String(passenger.ticketNumber ?? "").trim())
        .map((passenger) => [seatKey(passenger.seatName), passenger]),
    );
    const seatTickets = booking.seatName.split(",").map((name) => {
      const seatName = name.trim();
      const passenger = ticketsBySeat.get(seatKey(seatName));
      return {
        seatName,
        ticketNumber: passenger ? String(passenger.ticketNumber).trim() : undefined,
        gender: typeof passenger?.gender === "string" ? passenger.gender.trim() || undefined : undefined,
      };
    });
    if (onward?.bookingReferenceNo && seatTickets.every(({ ticketNumber }) => ticketNumber)) {
      booking.ticketNumber = seatTickets[0].ticketNumber;
      booking.seatTickets = seatTickets;
      booking.bookingReferenceNo = String(onward.bookingReferenceNo);
      booking.supplierStatus = "confirmed";
      booking.lastError = null;
    }
  } catch (error) {
    booking.lastError = `Ticket lookup pending: ${error.message}`;
  }
  const confirmed = booking.supplierStatus === "confirmed";
  // Only the first confirmation queues the email, so it also sends the only notification.
  const firstConfirmation = confirmed && (await queueBusTicketEmail(booking._id)).modifiedCount === 1;
  await booking.save();
  // Not awaited: the customer should not wait for the PDFs, the email and the push.
  if (confirmed) void sendBusTicketEmail(booking._id);
  if (firstConfirmation) void notifyBusBookingConfirmed(booking);
  return state(booking);
};

const completeCapturedPayment = async (booking, paymentId) => {
  if (booking.razorpayPaymentId && booking.razorpayPaymentId !== paymentId) {
    fail("A different captured payment is linked to this bus booking");
  }
  if (booking.paymentStatus !== "captured") {
    const updated = await BusBooking.updateOne(
      { _id: booking._id, paymentStatus: "order_created", razorpayPaymentId: null },
      { $set: { paymentStatus: "captured", razorpayPaymentId: paymentId } },
    );
    if (!updated.modifiedCount) {
      const latest = await BusBooking.findById(booking._id);
      if (latest.razorpayPaymentId !== paymentId) fail("A different payment was recorded for this bus booking");
    }
  }

  const claimed = await BusBooking.findOneAndUpdate(
    { _id: booking._id, paymentStatus: "captured", supplierStatus: "not_started" },
    { $set: { supplierStatus: "processing" } },
    { returnDocument: "after" },
  );
  if (!claimed) return state(await BusBooking.findById(booking._id));

  try {
    const response = await startAkbarBusPay(claimed);
    claimed.supplierCode = String(response?.code ?? "");
    claimed.supplierBookStatus = response?.bookStatus ?? null;
    claimed.supplierPnr = response?.crspnr ?? null;
    if (!response?.code && response?.code !== 0) {
      claimed.supplierStatus = "unknown";
      claimed.lastError = "AKBAR StartPay returned no status code";
      await claimed.save();
    } else if (claimed.supplierCode === "200") {
      // BO0 is not documented as final ticket confirmation.
      claimed.supplierStatus = "pending_confirmation";
      await claimed.save();
      await reconcileTicket(claimed);
    } else {
      claimed.supplierStatus = "failed";
      claimed.lastError = Array.isArray(response?.msg) ? response.msg.join(", ") : String(response?.msg || "AKBAR rejected StartPay");
      await refundDefinitiveFailure(claimed);
    }
  } catch (error) {
    // A timeout or transport error can occur after AKBAR processes StartPay.
    // Reconciliation is required before a refund or another StartPay call.
    claimed.supplierStatus = "unknown";
    claimed.lastError = error.message;
    await claimed.save();
  }
  return state(claimed);
};

export const verifyBusPayment = async ({ bookingId, userId, orderId, paymentId, signature }) => {
  const booking = await getOwned(bookingId, userId);
  gateway();
  if (booking.razorpayOrderId !== orderId || !orderId) fail("Payment order does not match this bus booking", 400);
  if (typeof paymentId !== "string" || typeof signature !== "string" || !/^[a-f\d]{64}$/i.test(signature)) fail("Invalid payment verification fields", 400);
  const expected = createHmac("sha256", process.env.RAZORPAY_KEY_SECRET).update(`${orderId}|${paymentId}`).digest();
  const supplied = Buffer.from(signature, "hex");
  if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) fail("Invalid payment signature", 400);
  const payment = await gateway().payments.fetch(paymentId);
  if (payment.order_id !== orderId || payment.status !== "captured" || payment.amount !== minorUnits(booking.customerAmount) || payment.currency !== "INR") fail("Captured payment does not match bus order", 400);
  return completeCapturedPayment(booking, paymentId);
};

export const handleBusPaymentCapturedWebhook = async (payment) => {
  const booking = await BusBooking.findOne({ razorpayOrderId: payment.order_id });
  if (!booking) return;
  if (payment.status !== "captured" || payment.amount !== minorUnits(booking.customerAmount) || payment.currency !== "INR") return;
  await runWithBusCertificationPaymentOrder(payment.order_id, () =>
    completeCapturedPayment(booking, payment.id));
};

export const handleBusRefundProcessedWebhook = async (refund) => {
  const booking = await BusBooking.findOne({ razorpayPaymentId: refund.payment_id });
  if (!booking || booking.paymentStatus !== "refund_pending") return;
  if (refund.amount !== minorUnits(booking.customerAmount)) return;
  await BusBooking.updateOne(
    { _id: booking._id, paymentStatus: "refund_pending" },
    { $set: { paymentStatus: "refunded", refundId: refund.id } },
  );
};

export const getBusPaymentStatus = async ({ bookingId, userId }) => state(await getOwned(bookingId, userId));

export const reconcileBusPayment = async ({ bookingId, userId }) => {
  const booking = await getOwned(bookingId, userId);
  if (booking.paymentStatus !== "captured" || !["pending_confirmation", "confirmed", "unknown"].includes(booking.supplierStatus)) fail("Bus booking is not ready for ticket lookup");
  if (booking.supplierStatus === "confirmed") return state(booking);
  return reconcileTicket(booking);
};

// Background check for paid bookings whose ticket was not confirmed right away.
export const reconcilePendingBusTickets = async () => {
  const bookings = await BusBooking.find({
    paymentStatus: "captured",
    supplierStatus: { $in: ["pending_confirmation", "unknown"] },
    createdAt: { $gte: new Date(Date.now() - 24 * 60 * 60 * 1000) },
  }).sort({ createdAt: -1 }).limit(20);
  for (const booking of bookings) await reconcileTicket(booking);
};

export const cancelBusBooking = async ({ bookingId, userId, remarks = "" }) => {
  if (typeof remarks !== "string" || remarks.length > 500) fail("Invalid cancellation remarks", 400);

  const booking = await getOwned(bookingId, userId);
  if (booking.cancellationStatus) return state(booking);
  if (booking.paymentStatus !== "captured" || booking.supplierStatus !== "confirmed") {
    fail("Only confirmed bus bookings with captured payment can be cancelled");
  }

  const itinerary = await getAkbarBookedBusItinerary(booking);
  const body = buildAkbarBusCancellation(booking, itinerary, remarks.trim());
  const claimed = await BusBooking.findOneAndUpdate(
    { _id: booking._id, userId, paymentStatus: "captured", supplierStatus: "confirmed", cancellationStatus: null },
    { $set: { cancellationStatus: "processing" } },
    { returnDocument: "after" },
  );
  if (!claimed) {
    const latest = await getOwned(bookingId, userId);
    if (latest.cancellationStatus) return state(latest);
    fail("Bus booking is no longer eligible for cancellation");
  }

  try {
    const response = await submitAkbarBusCancellation(body);
    if ((response?.code !== 0 && response?.code !== "0") || !response.cancellationID) {
      fail("Akbar did not return a cancellation confirmation reference", 502);
    }
    claimed.cancellationId = String(response.cancellationID);
    claimed.cancellationStatus = "submitted";
    claimed.cancellationEmail = pendingEmail();
    claimed.refundAlert = pendingEmail();
    await claimed.save();
  } catch (error) {
    // The supplier may have accepted the request before the response was lost.
    await BusBooking.updateOne(
      { _id: claimed._id, cancellationStatus: "processing" },
      { $set: { cancellationStatus: "unknown", refundAlert: pendingEmail() } },
    );
    void busCancellationNotice.unclear(claimed._id);
    throw error;
  }
  // Not awaited: the customer should not wait for the emails and the push.
  void busCancellationNotice.cancelled(claimed);
  return state(claimed);
};
