// Run: node --experimental-test-module-mocks --test test/bus-ticket-email.test.js
import assert from "node:assert/strict";
import test, { mock } from "node:test";
import BusBooking from "../src/modules/bus/payments/busBooking.model.js";

const sent = [];
let mailError = null;
mock.module(new URL("../src/config/mailer.js", import.meta.url).href, {
  namedExports: {
    sendMail: async (message) => {
      if (mailError) throw mailError;
      sent.push(message);
    },
  },
});
const { formatLocalDateTime: formatBusDateTime } = await import("../src/utils/bookingFormat.js");
const { getBusTicketData } = await import("../src/modules/bus/ticketEmail/busTicketData.js");
const { busTicketEmailTemplate } = await import("../src/modules/bus/ticketEmail/busTicketEmail.template.js");
const { sendBusTicketEmail } = await import("../src/modules/bus/ticketEmail/busTicketEmail.service.js");

const booking = {
  _id: "64b000000000000000000001",
  bookingRefNo: "DW-2026-12-00000001",
  createdAt: new Date("2026-12-15T19:00:00Z"),
  supplierStatus: "confirmed",
  seatName: "3,10",
  journeyDate: "2026-12-20",
  journey: {
    source: "Chennai", destination: "Bangalore", operatorName: "Test Travels", busType: "A/C Sleeper (2+1)",
    departureTime: "2026-12-20T21:30:00", arrivalTime: "2026-12-21T05:05:00",
    boardingPoint: { name: "Koyambedu", time: "2026-12-20T21:30:00", address: "Platform 4", landmark: "Near metro" },
    droppingPoint: { name: "Madiwala", time: "2026-12-21T05:05:00", address: "Police station stop", landmark: "" },
  },
  passenger: [
    { title: "Mr", firstName: "Test", lastName: "<b>One</b>", age: 30 },
    { title: "Ms", firstName: "Test", lastName: "Two", age: 28 },
  ],
  seatTickets: [{ seatName: "3", ticketNumber: "T-3" }, { seatName: "10", ticketNumber: "T-10" }],
  ticketNumber: "T-3", bookingReferenceNo: "OPREF1", supplierPnr: "PNR1", razorpayPaymentId: "pay_test",
  contact: { email: "customer@example.test", phone: "9000000000" },
  customerAmount: 1025, seatFareBeforeCoupon: 1050, ticketFare: 1000, markupAmount: 77.77, gstAmount: 50,
  couponCode: "BUS25", couponDiscount: 25, supplierNetAmount: 911.11, currency: "INR", ticketEmailAttempts: 1,
};

test("times keep the supplier's local clock and unknown text is unchanged", () => {
  assert.equal(formatBusDateTime("2026-12-20T21:30:00"), "20 Dec 2026, 09:30 PM");
  assert.equal(formatBusDateTime("2026-12-21T00:05:00"), "21 Dec 2026, 12:05 AM");
  assert.equal(formatBusDateTime("2026-12-20"), "20 Dec 2026");
  assert.equal(formatBusDateTime("21:30"), "21:30");
  assert.equal(formatBusDateTime(null), "-");
});

test("ticket data matches seats, shows customer prices only and escapes HTML", () => {
  const ticket = getBusTicketData(booking);
  assert.equal(ticket.bookedOn, "16 Dec 2026, 12:30 AM");
  assert.deepEqual(ticket.passengers.map(({ seat, ticketNumber }) => [seat, ticketNumber]), [["3", "T-3"], ["10", "T-10"]]);
  assert.deepEqual(ticket.charges, [
    ["Ticket fare", "INR 1000.00"], ["GST", "INR 50.00"], ["Coupon discount (BUS25)", "- INR 25.00"],
  ]);
  assert.equal(ticket.total, "INR 1025.00");
  assert.doesNotMatch(JSON.stringify(ticket), /77\.77|911\.11/);
  const html = busTicketEmailTemplate(ticket);
  assert(!html.includes("<b>One</b>"));
  assert(!/akbar/i.test(html));
});

test("a claimed booking is emailed once; failures are kept for retry", async (t) => {
  const updates = [];
  let claimed = booking;
  t.mock.method(console, "error", () => {});
  t.mock.method(BusBooking, "findOneAndUpdate", () => ({ lean: async () => claimed }));
  t.mock.method(BusBooking, "updateOne", async (_filter, update) => { updates.push(update.$set.ticketEmailStatus); });

  await sendBusTicketEmail(booking._id);
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0].to, ["customer@example.test"]);
  assert.deepEqual(sent[0].attachments.map(({ filename }) => filename), [
    "destinoway-logo.png", "Ticket-DW-2026-12-00000001.pdf", "Invoice-DW-2026-12-00000001.pdf",
  ]);
  for (const { content } of sent[0].attachments.slice(1)) assert.equal(content.subarray(0, 5).toString(), "%PDF-");
  // Microsoft Graph rejects sendMail requests of 4 MB or more.
  assert(sent[0].attachments.reduce((size, { content }) => size + content.length * 4 / 3, 0) < 3.5 * 1024 * 1024);

  claimed = null;
  await sendBusTicketEmail(booking._id);
  assert.equal(sent.length, 1);

  claimed = booking;
  mailError = new Error("mail down");
  await sendBusTicketEmail(booking._id);
  assert.deepEqual(updates, ["sent", "failed"]);
});
