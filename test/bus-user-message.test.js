import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";
import express from "express";
import { errorHandler } from "@destinoway/shared";
import { addBusUserMessage, getBusBookingUserMessage } from "../src/modules/bus/utils/busUserMessage.js";

test("bus supplier errors keep the technical message and add a customer message", async (t) => {
  const bus = express.Router();
  bus.use((req) => {
    throw Object.assign(new Error("AKBAR bus API failed (technical)"), {
      statusCode: Number(req.query.status),
    });
  });
  bus.use(addBusUserMessage);
  const app = express();
  app.use("/api/v1/bus", bus);
  app.use(errorHandler);
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => {
    server.close(resolve);
    server.closeAllConnections();
  }));
  const call = async (path, status) => {
    const response = await fetch(
      `http://127.0.0.1:${server.address().port}/api/v1/bus${path}?status=${status}`,
    );
    assert.equal(response.status, status);
    return response.json();
  };

  for (const [path, expected] of [
    ["/stations", /city list/],
    ["/search/results", /load buses/],
    ["/seat-layout", /load the seats/],
    ["/amenities", /Amenities/],
    ["/cancellation-policy", /cancellation policy/],
    ["/travel-itinerary", /reserve your seats/],
    ["/payments/BUS1/cancel", /confirm your cancellation/],
    ["/payments/BUS1/status", /Something went wrong/],
  ]) {
    for (const status of [502, 504]) {
      const body = await call(path, status);
      assert.equal(body.success, false);
      assert.equal(body.message, "AKBAR bus API failed (technical)");
      assert.match(body.userMessage, expected);
      assert.doesNotMatch(body.userMessage, /akbar|api|supplier/i);
      assert.deepEqual(body.error, { statusCode: status });
    }
  }
  for (const status of [400, 409, 503]) {
    assert.equal("userMessage" in await call("/search", status), false);
  }
});

test("booking status tells the customer what happened after payment", () => {
  const message = (booking) => getBusBookingUserMessage(booking);
  assert.equal(message({ paymentStatus: "unpaid", supplierStatus: "not_started" }), null);
  assert.equal(message({ paymentStatus: "captured", supplierStatus: "confirmed" }), null);
  assert.match(message({ paymentStatus: "captured", supplierStatus: "unknown" }), /don't pay again/);
  assert.match(message({ paymentStatus: "refund_pending", supplierStatus: "failed" }), /being processed/);
  assert.match(message({ paymentStatus: "refunded", supplierStatus: "failed" }), /has been refunded/);
  assert.match(message({ paymentStatus: "captured", supplierStatus: "confirmed", cancellationStatus: "unknown" }), /cancellation/);
});
