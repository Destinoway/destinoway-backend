import { createCancellationNotice } from "../../cancellation/cancellationNotice.js";
import { ensureBusBookingRefNo } from "../bookings/busBookingRefNo.js";
import { getBusTicketData } from "../ticketEmail/busTicketData.js";
import BusBooking from "./busBooking.model.js";

// AKBAR only accepts a cancellation request here; it does not send a final
// status, so customers are told "request received", not "cancelled".
export const busCancellationNotice = createCancellationNotice({
  Model: BusBooking,
  label: "BUS",
  notificationType: "bus_cancellation_requested",
  getNotice: async (document) => {
    const booking = document.toObject?.() ?? document;
    const ticket = getBusTicketData({ ...booking, bookingRefNo: await ensureBusBookingRefNo(booking) });
    return {
      bookingRefNo: ticket.bookingRefNo,
      email: ticket.contact.email,
      name: ticket.passengers[0].name,
      title: "Bus cancellation request received",
      message: `We have received your request to cancel your bus ticket from ${ticket.source} to ${ticket.destination}.`,
      confirmed: booking.cancellationStatus === "submitted",
      details: [
        ["Booking ID", ticket.bookingRefNo],
        ["Route", `${ticket.source} to ${ticket.destination}`],
        ["Departure", ticket.departure === "-" ? ticket.journeyDate : ticket.departure],
        ["Seats", ticket.passengers.map(({ seat }) => seat).join(", ")],
        ["Amount paid", ticket.total],
      ],
      teamDetails: [
        ["Customer", `${ticket.contact.email}, ${ticket.contact.phone}`],
        ["Razorpay payment ID", ticket.paymentId],
        ["Supplier transaction ID", booking.supplierTransactionId],
        ["Cancellation ID", booking.cancellationId || "-"],
      ],
    };
  },
});
