import { detail, heading, note, paymentSummary, renderPdf, table } from "../../../utils/bookingPdf.js";

export const createBusTicketPdf = (ticket, logo) =>
  renderPdf("BUS TICKET", logo, (doc) => {
    detail(doc, "Booking ID", ticket.bookingRefNo);
    detail(doc, "Operator reference", ticket.operatorReference);
    if (ticket.pnr) detail(doc, "PNR", ticket.pnr);

    heading(doc, `${ticket.source} to ${ticket.destination}`);
    detail(doc, "Bus", `${ticket.operatorName} - ${ticket.busType}`);
    detail(doc, "Departure", ticket.departure === "-" ? ticket.journeyDate : ticket.departure);
    detail(doc, "Arrival", ticket.arrival);

    for (const [label, point] of [["Boarding point", ticket.boarding], ["Dropping point", ticket.dropping]]) {
      heading(doc, label);
      detail(doc, "Location", point.name);
      detail(doc, "Time", point.time);
      if (point.address) detail(doc, "Address", point.address);
    }

    heading(doc, "Passengers");
    table(
      doc,
      [["Passenger", 220], ["Age", 50], ["Seat", 75], ["Ticket number", 170]],
      ticket.passengers.map(({ name, age, seat, ticketNumber }) => [name, age, seat, ticketNumber]),
    );

    heading(doc, "Before you travel");
    note(doc, "Please carry this ticket and a valid photo ID, and reach the boarding point before the departure time.");
  });

export const createBusInvoicePdf = (ticket, logo) =>
  renderPdf("INVOICE", logo, (doc) => {
    detail(doc, "Booking ID", ticket.bookingRefNo);
    detail(doc, "Booked on", ticket.bookedOn);
    detail(doc, "Payment ID", ticket.paymentId);

    heading(doc, "Billed to");
    detail(doc, "Name", ticket.passengers[0].name);
    detail(doc, "Email", ticket.contact.email);
    detail(doc, "Phone", ticket.contact.phone);

    heading(doc, "Journey");
    detail(doc, "Route", `${ticket.source} to ${ticket.destination}`);
    detail(doc, "Travel date", ticket.journeyDate);
    detail(doc, "Bus operator", ticket.operatorName);
    detail(doc, "Seats", ticket.passengers.map(({ seat }) => seat).join(", "));

    paymentSummary(doc, ticket.charges, ticket.total);
  });
