import { bookingEmailLayout, emailDetail, emailTable, escapeHtml } from "../../mail/templates/bookingEmailLayout.js";

export const busTicketEmailTemplate = (ticket) => bookingEmailLayout({
  title: "Your bus ticket is confirmed",
  intro: `Hi ${escapeHtml(ticket.passengers[0].name)}, your ticket from ${escapeHtml(ticket.source)} to ${escapeHtml(ticket.destination)} is booked. Your ticket and invoice are attached.`,
  details: [
    emailDetail("Booking ID", ticket.bookingRefNo),
    emailDetail("Operator reference", ticket.operatorReference),
    emailDetail("Bus", `${ticket.operatorName} - ${ticket.busType}`),
    emailDetail("Departure", ticket.departure === "-" ? ticket.journeyDate : ticket.departure),
    emailDetail("Boarding point", `${ticket.boarding.name} (${ticket.boarding.time})`),
    emailDetail("Dropping point", `${ticket.dropping.name} (${ticket.dropping.time})`),
    emailDetail("Total paid", ticket.total),
  ].join(""),
  table: emailTable(
    ["Passenger", "Seat", "Ticket number"],
    ticket.passengers.map(({ name, seat, ticketNumber }) => [name, seat, ticketNumber]),
  ),
  note: "Please carry your ticket and a valid photo ID.",
});
