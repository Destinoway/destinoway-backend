import { bookingEmailLayout, emailDetail, escapeHtml } from "../mail/templates/bookingEmailLayout.js";

const detailRows = (details) => details.map(([label, value]) => emailDetail(label, value)).join("");

export const cancellationEmailTemplate = ({ title, name, message, details, refundHours }) => bookingEmailLayout({
  title,
  intro: `Hi ${escapeHtml(name || "Guest")}, ${escapeHtml(message)}`,
  details: detailRows(details),
  table: `<p style="margin:20px 0 0;color:#111827"><strong>Refund:</strong> If your booking is eligible for a refund, we will initiate it within ${refundHours} hours, after deducting any cancellation charges. Your bank may take a few more working days to credit the amount.</p>`,
  note: "Please keep your booking ID for reference.",
});

export const refundAlertTemplate = ({ confirmed, details, refundHours }) => bookingEmailLayout({
  title: confirmed ? "Cancelled booking: check refund" : "Cancellation not confirmed: check with the supplier",
  intro: confirmed
    ? `A customer cancelled this booking and was told that any refund will be initiated within ${refundHours} hours. Please check the cancellation charges with the supplier and start the refund if one is due.`
    : "A customer tried to cancel this booking, but we did not get a clear answer from the supplier. Please check the booking with the supplier and contact the customer. The customer has not been sent a cancellation email.",
  details: detailRows(details),
  table: "",
  note: "Refunds are not automatic. Check that this booking has not already been refunded.",
});
