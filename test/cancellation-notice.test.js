// Run: node --experimental-test-module-mocks --test test/cancellation-notice.test.js
import assert from "node:assert/strict";
import test, { mock } from "node:test";
import BusBooking from "../src/modules/bus/payments/busBooking.model.js";
import HotelItinerary from "../src/modules/hotel/hotel/itinerary/hotelItinerary.model.js";
import HotelPaymentTransaction from "../src/modules/hotel/hotel/payments/models/hotelPaymentTransaction.model.js";

const userId = "64b000000000000000000002";
const bookingRefNo = "DW-2026-12-00000001";
const sent = [];
const published = [];
let mailError = null;
let supplierReply;
const mockModule = (path, namedExports) =>
  mock.module(new URL(`../src/${path}`, import.meta.url).href, { namedExports });
const reply = async () => {
  if (supplierReply instanceof Error) throw supplierReply;
  return supplierReply;
};
mockModule("config/mailer.js", {
  sendMail: async (message) => {
    if (mailError) throw mailError;
    sent.push(message);
  },
});
mockModule("modules/notification/notification.service.js", {
  publishNotification: async (user, payload) => { published.push({ user: String(user), ...payload }); },
});
mockModule("modules/bus/payments/adapters/akbar/getBusItinerary.api.js", { getAkbarBookedBusItinerary: async () => ({}) });
mockModule("modules/bus/payments/adapters/akbar/cancelBooking.api.js", {
  buildAkbarBusCancellation: () => ({}),
  submitAkbarBusCancellation: reply,
});
mockModule("modules/hotel/hotel/payments/adapters/akbar/cancelBooking.api.js", {
  cancelAkbarHotelBooking: reply,
  getAkbarCancelBookingResponseData: (response) => response,
});
const { cancelBusBooking } = await import("../src/modules/bus/payments/busPayment.service.js");
const { cancelHotelBooking } = await import("../src/modules/hotel/hotel/payments/hotelPayment.service.js");
const { busCancellationNotice } = await import("../src/modules/bus/payments/busCancellationNotice.js");

// Applies the $set and $inc used by the services, so each test sees saved state.
const apply = (document, { $set = {}, $inc = {} }) => {
  for (const [path, value] of Object.entries($set)) document.set(path, value);
  for (const [path, value] of Object.entries($inc)) document.set(path, (document.get(path) ?? 0) + value);
};
const useDocument = (t, Model, document) => {
  document.save = async () => document;
  t.mock.method(Model, "findOne", async () => document);
  t.mock.method(Model, "updateOne", async (_filter, update) => apply(document, update));
  t.mock.method(Model, "findOneAndUpdate", (filter, update) => {
    const field = ["cancellationEmail", "refundAlert"].find((name) => filter[`${name}.attempts`]);
    const waiting = !field || ["pending", "failed"].includes(document.get(`${field}.status`));
    if (waiting) apply(document, update);
    const result = waiting ? document : null;
    return { lean: async () => result?.toObject() ?? null, then: (resolve) => resolve(result) };
  });
};
const reset = () => { sent.length = 0; published.length = 0; mailError = null; };
const settle = () => new Promise((resolve) => setTimeout(resolve, 100));
const recipients = () => sent.map(({ to }) => to[0]).sort();

const busBooking = () => new BusBooking({
  userId, bookingRefNo, supplierTransactionId: "555", seatName: "3", journeyDate: "2026-12-20",
  journey: { source: "Chennai", destination: "Bangalore" }, createdAt: new Date(),
  passenger: { title: "Mr", firstName: "Test", lastName: "One", age: 30 },
  contact: { email: "customer@example.test", phone: "9000000000" }, razorpayPaymentId: "pay_1",
  customerAmount: 1050, seatFareBeforeCoupon: 1050, ticketFare: 1000, gstAmount: 50,
  paymentStatus: "captured", supplierStatus: "confirmed",
});
const hotelBooking = () => new HotelItinerary({
  userId, bookingRefNo, transactionId: "777", createdAt: new Date(),
  hotel: { name: "Sea View", address: "Goa" }, stay: { checkIn: "2026-12-30", checkOut: "2027-01-02" },
  contactInfo: { firstName: "Test", lastName: "One", email: "customer@example.test", mobile: "9000000000" },
  rooms: [{ adults: [{ firstName: "Test", lastName: "One" }], children: [] }],
  price: { total: 10500, currency: "INR" }, paymentTransactionId: "txn-1",
  itineraryStatus: "created", paymentStatus: "paid", supplierBookingStatus: "confirmed",
  supplierBookingDetails: { tui: "T", finYearId: "1" },
});

test("bus: the customer gets one email and push, our team gets the payment details", async (t) => {
  reset();
  const booking = busBooking();
  useDocument(t, BusBooking, booking);
  supplierReply = { code: 0, cancellationID: "C1" };
  const result = await cancelBusBooking({ bookingId: bookingRefNo, userId });
  await settle();

  assert.equal(result.cancellationStatus, "submitted");
  assert.deepEqual(recipients(), ["customer@example.test", "info@destinoway.com"]);
  const customer = sent.find(({ to }) => to[0] === "customer@example.test");
  assert.match(customer.html, /request to cancel/);
  assert.match(customer.html, /eligible for a refund, we will initiate it within 48 hours/);
  assert.doesNotMatch(customer.html, /Supplier|akbar|pay_1/i);
  const team = sent.find(({ to }) => to[0] === "info@destinoway.com");
  assert.match(team.html, /pay_1/);
  assert.deepEqual(published.map(({ user, data }) => [user, data]), [
    [userId, { type: "bus_cancellation_requested", bookingRefNo }],
  ]);
  assert.equal(booking.cancellationEmail.status, "sent");
  assert.equal(booking.refundAlert.status, "sent");

  await busCancellationNotice.unclear(booking._id);
  assert.equal(sent.length, 2);
});

test("bus: an unclear supplier answer alerts only our team", async (t) => {
  reset();
  const booking = busBooking();
  useDocument(t, BusBooking, booking);
  supplierReply = new Error("timeout");
  await assert.rejects(cancelBusBooking({ bookingId: bookingRefNo, userId }), /timeout/);
  await settle();
  assert.equal(booking.cancellationStatus, "unknown");
  assert.deepEqual(recipients(), ["info@destinoway.com"]);
  assert.match(sent[0].subject, /^Check cancellation/);
  assert.equal(published.length, 0);
});

test("hotel: cancelled, unclear and rejected cancellations", async (t) => {
  t.mock.method(HotelPaymentTransaction, "findOne", () => ({
    select: () => ({ lean: async () => ({ gateway: "razorpay", gatewayPaymentId: "pay_2" }) }),
  }));
  const cancel = async (response) => {
    reset();
    const booking = hotelBooking();
    useDocument(t, HotelItinerary, booking);
    supplierReply = response;
    await cancelHotelBooking({ bookingRefNo, userId, confirmCancellation: true }).catch(() => {});
    await settle();
    return booking;
  };

  assert.equal((await cancel({ Code: 200, CancellationID: 9 })).cancellationStatus, "cancelled");
  assert.deepEqual(recipients(), ["customer@example.test", "info@destinoway.com"]);
  assert.match(sent.find(({ to }) => to[0] === "info@destinoway.com").html, /razorpay: pay_2/);
  assert.equal(published[0].data.type, "hotel_booking_cancelled");

  assert.equal((await cancel(new Error("timeout"))).cancellationStatus, "unknown");
  assert.deepEqual(recipients(), ["info@destinoway.com"]);
  assert.equal(published.length, 0);

  assert.equal((await cancel({ Code: 400, Msg: "Not allowed" })).cancellationStatus, "failed");
  assert.equal(sent.length + published.length, 0);
});

test("a mail failure keeps the cancellation and is retried; hours come from env", async (t) => {
  reset();
  const previous = process.env.REFUND_INITIATION_HOURS;
  t.after(() => {
    if (previous === undefined) delete process.env.REFUND_INITIATION_HOURS;
    else process.env.REFUND_INITIATION_HOURS = previous;
  });
  t.mock.method(console, "error", () => {});
  const booking = busBooking();
  useDocument(t, BusBooking, booking);
  supplierReply = { code: 0, cancellationID: "C1" };
  mailError = new Error("mail down");
  assert.equal((await cancelBusBooking({ bookingId: bookingRefNo, userId })).cancellationStatus, "submitted");
  await settle();
  assert.equal(booking.cancellationEmail.status, "failed");

  mailError = null;
  process.env.REFUND_INITIATION_HOURS = "72";
  t.mock.method(BusBooking, "find", () => ({ select: () => ({ sort: () => ({ limit: () => ({ lean: async () => [{ _id: booking._id }] }) }) }) }));
  await busCancellationNotice.sendPending();
  assert.equal(sent.length, 2);
  assert.match(sent[0].html, /within 72 hours/);
  assert.equal(booking.cancellationEmail.attempts, 2);
});
