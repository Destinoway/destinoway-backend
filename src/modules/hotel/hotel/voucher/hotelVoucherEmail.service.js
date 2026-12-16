import { sendMail } from "../../../../config/mailer.js";
import { readBookingLogo } from "../../../../utils/bookingPdf.js";
import HotelItinerary from "../itinerary/hotelItinerary.model.js";
import { getHotelVoucherData } from "./hotelVoucherData.js";
import { hotelVoucherEmailTemplate } from "./hotelVoucherEmail.template.js";
import { createHotelInvoicePdf, createHotelVoucherPdf } from "./hotelVoucherPdf.js";

const MAX_ATTEMPTS = 5;
const STALE_SENDING_MS = 15 * 60 * 1000;
const NEW_BOOKING_MS = 2 * 60 * 1000;

const ago = (ms) => new Date(Date.now() - ms);

// "sending" is retried only when it is old, which means the server stopped
// before it could save the result.
const readyToSend = () => ({
  supplierBookingStatus: "confirmed",
  cancellationStatus: { $in: ["not_requested", "failed", null] },
  confirmationEmailAttempts: { $lt: MAX_ATTEMPTS },
  $or: [
    { confirmationEmailStatus: { $in: ["pending", "failed"] } },
    { confirmationEmailStatus: "sending", confirmationEmailAt: { $lt: ago(STALE_SENDING_MS) } },
  ],
});

// Never throws: an email problem must not affect a confirmed booking.
export const sendHotelVoucherEmail = async (bookingId) => {
  let attempt;
  try {
    const booking = await HotelItinerary.findOneAndUpdate(
      { _id: bookingId, ...readyToSend() },
      {
        $set: { confirmationEmailStatus: "sending", confirmationEmailAt: new Date() },
        $inc: { confirmationEmailAttempts: 1 },
      },
      { returnDocument: "after" },
    ).lean();
    if (!booking) return;
    attempt = {
      _id: bookingId,
      confirmationEmailStatus: "sending",
      confirmationEmailAttempts: booking.confirmationEmailAttempts,
    };

    const voucher = getHotelVoucherData(booking);
    const logo = await readBookingLogo();
    const [voucherPdf, invoicePdf] = await Promise.all([
      createHotelVoucherPdf(voucher, logo),
      createHotelInvoicePdf(voucher, logo),
    ]);
    await sendMail({
      to: [booking.contactInfo.email],
      subject: `Hotel booking confirmed | ${voucher.hotelName} | ${voucher.bookingRefNo}`,
      html: hotelVoucherEmailTemplate(voucher),
      attachments: [
        { filename: "destinoway-logo.png", content: logo, contentType: "image/png", cid: "destinoway-logo" },
        { filename: `Voucher-${voucher.bookingRefNo}.pdf`, content: voucherPdf, contentType: "application/pdf" },
        { filename: `Invoice-${voucher.bookingRefNo}.pdf`, content: invoicePdf, contentType: "application/pdf" },
      ],
    });
    await HotelItinerary.updateOne(attempt, {
      $set: { confirmationEmailStatus: "sent", confirmationEmailAt: new Date() },
    });
  } catch (error) {
    console.error("HOTEL VOUCHER EMAIL: send failed", { bookingId: String(bookingId), message: error.message });
    if (!attempt) return;
    await HotelItinerary.updateOne(attempt, { $set: { confirmationEmailStatus: "failed" } }).catch(() => {});
  }
};

// A just-confirmed booking is skipped: its supplier details are still being
// fetched, and the payment flow sends that email itself.
export const sendPendingHotelVoucherEmails = async () => {
  const bookings = await HotelItinerary.find({ ...readyToSend(), updatedAt: { $lt: ago(NEW_BOOKING_MS) } })
    .select("_id")
    .sort({ createdAt: -1 })
    .limit(20)
    .lean();
  for (const { _id } of bookings) await sendHotelVoucherEmail(_id);
};
