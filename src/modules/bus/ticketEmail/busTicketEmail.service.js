import { readFile } from "node:fs/promises";
import { sendMail } from "../../../config/mailer.js";
import { ensureBusBookingRefNo } from "../bookings/busBookingRefNo.js";
import BusBooking from "../payments/busBooking.model.js";
import { getBusTicketData } from "./busTicketData.js";
import { busTicketEmailTemplate } from "./busTicketEmail.template.js";
import { createBusInvoicePdf, createBusTicketPdf } from "./busTicketPdf.js";

const MAX_ATTEMPTS = 5;
const STALE_SENDING_MS = 15 * 60 * 1000;

// "sending" is retried only when it is old, which means the server stopped
// before it could save the result.
const readyToSend = () => ({
  supplierStatus: "confirmed",
  cancellationStatus: null,
  ticketEmailAttempts: { $lt: MAX_ATTEMPTS },
  $or: [
    { ticketEmailStatus: { $in: ["pending", "failed"] } },
    { ticketEmailStatus: "sending", ticketEmailAt: { $lt: new Date(Date.now() - STALE_SENDING_MS) } },
  ],
});

// Only moves null -> pending, so a repeated confirmation cannot send twice.
export const queueBusTicketEmail = (bookingId) =>
  BusBooking.updateOne(
    { _id: bookingId, ticketEmailStatus: null },
    { $set: { ticketEmailStatus: "pending", ticketEmailAttempts: 0 } },
  );

// Never throws: an email problem must not affect a confirmed booking.
export const sendBusTicketEmail = async (bookingId) => {
  let attempt;
  try {
    const booking = await BusBooking.findOneAndUpdate(
      { _id: bookingId, ...readyToSend() },
      { $set: { ticketEmailStatus: "sending", ticketEmailAt: new Date() }, $inc: { ticketEmailAttempts: 1 } },
      { returnDocument: "after" },
    ).lean();
    if (!booking) return;
    attempt = { _id: bookingId, ticketEmailStatus: "sending", ticketEmailAttempts: booking.ticketEmailAttempts };

    const ticket = getBusTicketData({ ...booking, bookingRefNo: await ensureBusBookingRefNo(booking) });
    const logo = await readFile(new URL("../../mail/assets/destinoway-logo.png", import.meta.url));
    const [ticketPdf, invoicePdf] = await Promise.all([
      createBusTicketPdf(ticket, logo),
      createBusInvoicePdf(ticket, logo),
    ]);
    await sendMail({
      to: [ticket.contact.email],
      subject: `Bus ticket confirmed | ${ticket.source} to ${ticket.destination} | ${ticket.bookingRefNo}`,
      html: busTicketEmailTemplate(ticket),
      attachments: [
        { filename: "destinoway-logo.png", content: logo, contentType: "image/png", cid: "destinoway-logo" },
        { filename: `Ticket-${ticket.bookingRefNo}.pdf`, content: ticketPdf, contentType: "application/pdf" },
        { filename: `Invoice-${ticket.bookingRefNo}.pdf`, content: invoicePdf, contentType: "application/pdf" },
      ],
    });
    await BusBooking.updateOne(attempt, { $set: { ticketEmailStatus: "sent", ticketEmailAt: new Date() } });
  } catch (error) {
    console.error("BUS TICKET EMAIL: send failed", { bookingId: String(bookingId), message: error.message });
    if (!attempt) return;
    await BusBooking.updateOne(attempt, { $set: { ticketEmailStatus: "failed" } }).catch(() => {});
  }
};

export const sendPendingBusTicketEmails = async () => {
  const bookings = await BusBooking.find(readyToSend()).select("_id").sort({ createdAt: -1 }).limit(20).lean();
  for (const { _id } of bookings) await sendBusTicketEmail(_id);
};
