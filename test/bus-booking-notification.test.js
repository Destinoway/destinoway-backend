// Run: node --experimental-test-module-mocks --test test/bus-booking-notification.test.js
import assert from "node:assert/strict";
import test, { mock } from "node:test";
import BusBooking from "../src/modules/bus/payments/busBooking.model.js";

const mockModule = (path, namedExports) =>
  mock.module(new URL(`../src/modules/${path}`, import.meta.url).href, { namedExports });

const published = [];
let publishError = null;
let queued = 1;
mockModule("notification/notification.service.js", {
  publishNotification: async (userId, payload) => {
    if (publishError) throw publishError;
    published.push({ userId, ...payload });
  },
});
mockModule("bus/ticketEmail/busTicketEmail.service.js", {
  queueBusTicketEmail: async () => ({ modifiedCount: queued }),
  sendBusTicketEmail: async () => {},
});
let ticketNumber = "T-3";
mockModule("bus/payments/adapters/akbar/getBusItinerary.api.js", {
  getAkbarBookedBusItinerary: async () => ({
    busDomItineraryBus: { busDomItineraryOnward: [{ busDomTrvItiResBusDetails: { bookingReferenceNo: "OP1" } }] },
    busDomItineraryPassengers: [{ seatName: "3", ticketNumber }],
  }),
});
const { reconcilePendingBusTickets } = await import("../src/modules/bus/payments/busPayment.service.js");

const reconcile = async (t) => {
  const booking = new BusBooking({
    userId: "64b000000000000000000002", bookingRefNo: "DW-2026-12-00000001", seatName: "3",
    journey: { source: "Chennai", destination: "Bangalore" },
    paymentStatus: "captured", supplierStatus: "pending_confirmation", customerAmount: 1000,
  });
  booking.save = async () => booking;
  t.mock.method(BusBooking, "find", () => ({ sort: () => ({ limit: async () => [booking] }) }));
  await reconcilePendingBusTickets();
  await new Promise(setImmediate);
  return booking;
};

test("first confirmation notifies the customer once", async (t) => {
  const booking = await reconcile(t);
  assert.equal(booking.supplierStatus, "confirmed");
  assert.equal(published.length, 1);
  assert.equal(String(published[0].userId), "64b000000000000000000002");
  assert.match(published[0].body, /from Chennai to Bangalore is confirmed/);
  assert.deepEqual(published[0].data, { type: "bus_booking_confirmed", bookingRefNo: "DW-2026-12-00000001" });

  queued = 0;
  await reconcile(t);
  assert.equal(published.length, 1);
});

test("an unconfirmed ticket does not notify", async (t) => {
  queued = 1;
  ticketNumber = "";
  const booking = await reconcile(t);
  assert.equal(booking.supplierStatus, "pending_confirmation");
  assert.equal(published.length, 1);
});

test("a notification failure does not affect the booking", async (t) => {
  ticketNumber = "T-3";
  publishError = new Error("db down");
  const warn = t.mock.method(console, "warn", () => {});
  const booking = await reconcile(t);
  assert.equal(booking.supplierStatus, "confirmed");
  assert.equal(warn.mock.callCount(), 1);
});
