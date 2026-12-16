const escapeHtml = (value) =>
  String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character]);

const detail = (label, value) => `
  <tr>
    <td style="padding:6px 12px 6px 0;color:#5b6475;vertical-align:top;width:150px">${label}</td>
    <td style="padding:6px 0;color:#111827"><strong>${escapeHtml(value)}</strong></td>
  </tr>`;

const cell = (value, tag = "td") =>
  `<${tag} style="padding:8px;border-bottom:1px solid #e5e7eb;text-align:left">${escapeHtml(value)}</${tag}>`;

export const busTicketEmailTemplate = (ticket) => `<!DOCTYPE html>
<html>
<body style="margin:0;padding:24px 12px;background:#f3f5f9;font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5">
  <table role="presentation" align="center" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;margin:0 auto;background:#ffffff;border-radius:8px">
    <tr><td style="padding:24px">
      <img src="cid:destinoway-logo" alt="Destinoway" width="150" style="display:block;margin-bottom:20px">
      <h1 style="margin:0 0 8px;font-size:22px;color:#0b2db2">Your bus ticket is confirmed</h1>
      <p style="margin:0 0 16px;color:#111827">Hi ${escapeHtml(ticket.passengers[0].name)}, your ticket from ${escapeHtml(ticket.source)} to ${escapeHtml(ticket.destination)} is booked. Your ticket and invoice are attached.</p>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
        ${detail("Booking ID", ticket.bookingRefNo)}
        ${detail("Operator reference", ticket.operatorReference)}
        ${detail("Bus", `${ticket.operatorName} - ${ticket.busType}`)}
        ${detail("Departure", ticket.departure === "-" ? ticket.journeyDate : ticket.departure)}
        ${detail("Boarding point", `${ticket.boarding.name} (${ticket.boarding.time})`)}
        ${detail("Dropping point", `${ticket.dropping.name} (${ticket.dropping.time})`)}
        ${detail("Total paid", ticket.total)}
      </table>
      <table width="100%" cellpadding="0" cellspacing="0" style="margin-top:20px;border-collapse:collapse;color:#111827">
        <tr>${["Passenger", "Seat", "Ticket number"].map((label) => cell(label, "th")).join("")}</tr>
        ${ticket.passengers.map(({ name, seat, ticketNumber }) =>
          `<tr>${[name, seat, ticketNumber].map((value) => cell(value)).join("")}</tr>`).join("")}
      </table>
      <p style="margin:20px 0 0;color:#5b6475">Please carry your ticket and a valid photo ID. For help, write to <a href="mailto:support@destinoway.in">support@destinoway.in</a>.</p>
    </td></tr>
  </table>
</body>
</html>`;
