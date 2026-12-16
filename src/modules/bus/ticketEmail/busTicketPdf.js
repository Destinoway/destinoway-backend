import { readFile } from "node:fs/promises";
import PDFDocument from "pdfkit";

const BLUE = "#0B2DB2";
const GREY = "#5B6475";
const LEFT = 40;
const WIDTH = 515;

export const readBusTicketLogo = () =>
  readFile(new URL("../../mail/assets/destinoway-logo.png", import.meta.url));

// The built-in PDF fonts have no rupee sign, so amounts use "INR".
const renderPdf = (title, logo, draw) =>
  new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margin: LEFT, info: { Title: title, Author: "Destinoway" } });
    const chunks = [];
    doc.on("data", (chunk) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    doc.image(logo, LEFT, 32, { fit: [150, 50] });
    doc.font("Helvetica-Bold").fontSize(20).fillColor(BLUE)
      .text(title, LEFT, 45, { width: WIDTH, align: "right" });
    doc.moveTo(LEFT, 92).lineTo(LEFT + WIDTH, 92).strokeColor(BLUE).stroke();
    doc.y = 106;

    draw(doc);

    doc.moveDown(1.5);
    doc.font("Helvetica").fontSize(9).fillColor(GREY)
      .text("This is a computer generated document. For help, write to info@destinoway.com.", LEFT, doc.y, {
        width: WIDTH,
        align: "center",
      });
    doc.end();
  });

const ensureSpace = (doc, height) => {
  if (doc.y + height > doc.page.height - doc.page.margins.bottom) doc.addPage();
};

const heading = (doc, text) => {
  ensureSpace(doc, 60);
  doc.moveDown(0.8);
  doc.font("Helvetica-Bold").fontSize(12).fillColor(BLUE).text(text, LEFT, doc.y, { width: WIDTH });
  doc.moveDown(0.3);
};

// Draws one row and moves below its tallest cell, so long text never overlaps.
const row = (doc, cells, { bold = false } = {}) => {
  doc.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(10).fillColor("black");
  const height = Math.max(...cells.map(({ text, width }) => doc.heightOfString(String(text), { width })));
  ensureSpace(doc, height + 6);
  const y = doc.y;
  let x = LEFT;
  for (const { text, width, align = "left" } of cells) {
    doc.text(String(text), x, y, { width, align });
    x += width;
  }
  doc.y = y + height + 6;
};

const detail = (doc, label, value) =>
  row(doc, [{ text: label, width: 150 }, { text: value, width: WIDTH - 150 }]);

const passengerTable = (doc, passengers) => {
  const columns = [["Passenger", 220], ["Age", 50], ["Seat", 75], ["Ticket number", 170]];
  row(doc, columns.map(([text, width]) => ({ text, width })), { bold: true });
  for (const { name, age, seat, ticketNumber } of passengers) {
    row(doc, [name, age, seat, ticketNumber].map((text, index) => ({ text, width: columns[index][1] })));
  }
};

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
    passengerTable(doc, ticket.passengers);

    heading(doc, "Before you travel");
    doc.font("Helvetica").fontSize(10).fillColor("black")
      .text("Please carry this ticket and a valid photo ID, and reach the boarding point before the departure time.", LEFT, doc.y, { width: WIDTH });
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

    heading(doc, "Payment summary");
    const amountRow = (label, amount, options) =>
      row(doc, [{ text: label, width: 345 }, { text: amount, width: 170, align: "right" }], options);
    for (const [label, amount] of ticket.charges) amountRow(label, amount);
    doc.moveTo(LEFT, doc.y).lineTo(LEFT + WIDTH, doc.y).strokeColor("#C9CFDB").stroke();
    doc.y += 8;
    amountRow("Total paid", ticket.total, { bold: true });
  });
