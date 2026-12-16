// Run: node --experimental-test-module-mocks --test test/bus-ticket-download.test.js
import assert from "node:assert/strict";
import test, { mock } from "node:test";
import express from "express";
import { errorHandler } from "@destinoway/shared";
import BusBooking from "../src/modules/bus/payments/busBooking.model.js";

const userId = "64b000000000000000000002";
mock.module(new URL("../src/middleware/customerAuth.middleware.js", import.meta.url).href, {
  namedExports: {
    protectCustomer: (req, res, next) => {
      if (!req.get("authorization")) return res.status(401).json({ success: false });
      req.user = { _id: userId, type: "customer" };
      return next();
    },
  },
});
const { default: routes } = await import("../src/modules/bus/bookings/busBooking.routes.js");

const bookingRefNo = "DW-2026-12-00000001";
const confirmed = {
  _id: "64b000000000000000000001", userId, bookingRefNo, createdAt: new Date("2026-12-15T19:00:00Z"),
  supplierStatus: "confirmed", cancellationStatus: null, seatName: "3", journeyDate: "2026-12-20",
  journey: { source: "Chennai", destination: "Bangalore" },
  passenger: [{ title: "Mr", firstName: "Test", lastName: "One", age: 30 }],
  seatTickets: [{ seatName: "3", ticketNumber: "T-3" }],
  contact: { email: "customer@example.test", phone: "9000000000" },
  customerAmount: 1050, seatFareBeforeCoupon: 1050, ticketFare: 1000, gstAmount: 50, currency: "INR",
};

test("customers download their own ticket and invoice PDFs", async (t) => {
  let booking = confirmed;
  const filters = [];
  t.mock.method(BusBooking, "findOne", (filter) => {
    filters.push(filter);
    return { lean: async () => booking };
  });
  const server = express().use("/bookings", routes).use(errorHandler).listen(0);
  t.after(() => server.close());
  await new Promise((resolve) => server.once("listening", resolve));
  const get = (path, headers = { authorization: "Bearer test" }) =>
    fetch(`http://127.0.0.1:${server.address().port}/bookings/${path}`, { headers });

  for (const [path, name] of [["ticket", "Ticket"], ["invoice", "Invoice"]]) {
    const response = await get(`${bookingRefNo}/${path}`);
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type"), /^application\/pdf/);
    assert.equal(response.headers.get("content-disposition"), `attachment; filename="${name}-${bookingRefNo}.pdf"`);
    assert.equal(Buffer.from(await response.arrayBuffer()).subarray(0, 5).toString(), "%PDF-");
    assert.deepEqual(filters.at(-1), { bookingRefNo, userId });
  }

  assert.equal((await get(`${bookingRefNo}/ticket`, {})).status, 401);
  assert.equal((await get("bad-id/ticket")).status, 400);

  booking = { ...confirmed, cancellationStatus: "submitted" };
  assert.equal((await get(`${bookingRefNo}/ticket`)).status, 409);
  assert.equal((await get(`${bookingRefNo}/invoice`)).status, 200);

  booking = { ...confirmed, supplierStatus: "pending_confirmation" };
  assert.equal((await get(`${bookingRefNo}/ticket`)).status, 409);
  assert.equal((await get(`${bookingRefNo}/invoice`)).status, 409);

  booking = null;
  assert.equal((await get(`${bookingRefNo}/ticket`)).status, 404);
});
