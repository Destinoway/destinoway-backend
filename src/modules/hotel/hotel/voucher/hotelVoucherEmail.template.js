import { bookingEmailLayout, emailDetail, emailTable, escapeHtml } from "../../../mail/templates/bookingEmailLayout.js";

export const hotelVoucherEmailTemplate = (voucher) => bookingEmailLayout({
  title: "Your hotel booking is confirmed",
  intro: `Hi ${escapeHtml(voucher.contact.name || "Guest")}, your stay at ${escapeHtml(voucher.hotelName)} is booked. Your voucher and invoice are attached.`,
  details: [
    emailDetail("Booking ID", voucher.bookingRefNo),
    voucher.hotelConfirmationNumber && emailDetail("Hotel confirmation no.", voucher.hotelConfirmationNumber),
    emailDetail("Hotel", voucher.hotelName),
    emailDetail("Address", voucher.address),
    emailDetail("Check-in", voucher.checkIn),
    emailDetail("Check-out", voucher.checkOut),
    emailDetail("Nights", voucher.nights),
    emailDetail("Rooms", voucher.roomCount),
    emailDetail("Total paid", voucher.total),
  ].filter(Boolean).join(""),
  table: emailTable(
    ["Guest", "Type", "Room"],
    voucher.guests.map(({ name, type, room }) => [name, type, room]),
  ),
  note: "Please show your voucher and a valid photo ID at check-in.",
});
