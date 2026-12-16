// Run: node --experimental-test-module-mocks --test test/hotel-user-message.test.js
import assert from "node:assert/strict";
import http from "node:http";
import test, { mock } from "node:test";
import express from "express";
import { errorHandler } from "@destinoway/shared";
import {
  getHotelBookingUserMessage,
  getHotelErrorUserMessage,
  getHotelSearchUserMessage,
} from "../src/modules/hotel/hotel/utils/hotelUserMessage.js";

const hotel = new URL("../src/modules/hotel/hotel/", import.meta.url);
let error;
let searchResult;
const fail = async () => { throw error; };
const mockModule = (path, names) =>
  mock.module(new URL(path, hotel).href, {
    namedExports: Object.fromEntries(names.map((name) => [name, fail])),
  });

mockModule("destination/destination.service.js", ["searchDestinationService"]);
mockModule("hotelDetail/services/hotelDetails.service.js", ["getHotelDetails"]);
mockModule("hotelDetail/services/hotelRooms.service.js", ["getHotelRooms"]);
mockModule("priceVerify/services/hotelPriceVerify.service.js", ["verifyHotelPrice"]);
mockModule("itinerary/hotelItinerary.service.js", [
  "createHotelItinerary", "getHotelItineraryPricing", "updateHotelItineraryCoupon",
]);
mockModule("hotelRequery/requery.service.js", [
  "getHotelBookingByUserService", "getHotelRequeryByUserService",
]);
mockModule("payments/hotelPayment.service.js", [
  "cancelHotelBooking", "createHotelPaymentOrder", "getHotelPaymentStatus",
  "handleHotelPaymentRefundWebhook", "handleHotelPaymentWebhook", "verifyHotelPayment",
]);
mockModule("hotelSearch/service/hotelSearchResult.service.js", ["getHotelSearchResults"]);
mock.module(new URL("hotelSearch/service/hotelSearch.service.js", hotel).href, {
  namedExports: { searchHotels: async () => searchResult ?? fail() },
});

test("hotel APIs return a customer message with the technical error", async (t) => {
  const load = (path) => import(new URL(path, hotel).href);
  const requery = await load("hotelRequery/requery.controller.js");
  const payment = await load("payments/hotelPayment.controller.js");
  const controllers = {
    destination: (await load("destination/destination.controller.js")).searchDestination,
    details: (await load("hotelDetail/controllers/hotelDetails.controller.js")).hotelDetailsController,
    rooms: (await load("hotelDetail/controllers/hotelRooms.controller.js")).hotelRoomsController,
    price: (await load("priceVerify/controllers/hotelPriceVerify.controller.js")).hotelPriceVerifyController,
    itinerary: (await load("itinerary/hotelItinerary.controller.js")).createHotelItineraryController,
    cancel: requery.cancelHotelBookingController,
    verify: payment.verifyHotelPaymentController,
    status: payment.hotelPaymentStatusController,
    search: (await load("hotelSearch/controller/hotelSearch.controller.js")).searchHotelsController,
    results: (await load("hotelSearch/controller/hotelSearchResult.controller.js")).getHotelSearchResultsController,
  };
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.user = { _id: "user" }; next(); });
  for (const [name, controller] of Object.entries(controllers)) app.post(`/${name}`, controller);
  app.use(errorHandler);
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); }));
  const call = async (name) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/${name}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ searchInput: "Goa" }),
    });
    return { status: response.status, body: await response.json() };
  };

  for (const [name, expected] of Object.entries({
    destination: /destinations/, details: /hotel's details/, rooms: /load the rooms/,
    price: /latest price/, itinerary: /reserve your room/, cancel: /confirm your cancellation/,
    verify: /don't pay again/, status: /Something went wrong/, search: /load hotels/, results: /load hotels/,
  })) {
    error = new Error("AKBAR request failed with status code 500");
    const { status, body } = await call(name);
    assert.equal(status, 500, name);
    assert.equal(body.success, false);
    assert.equal(body.message, name === "destination" ? "Unable to search destination" : error.message);
    assert.match(body.userMessage, expected);
    assert.doesNotMatch(body.userMessage, /akbar|api|supplier/i);
  }

  error = Object.assign(new Error("Booking not found"), { statusCode: 404 });
  for (const name of ["details", "itinerary", "cancel", "status"]) {
    const { status, body } = await call(name);
    assert.equal(status, 404);
    assert.equal(body.message, "Booking not found");
    assert.equal(body.userMessage ?? null, null);
  }

  // Existing contract: this endpoint returns its payload in `message`.
  searchResult = { searchId: "s1", status: "failed", availableHotels: 0, error: "AKBAR down" };
  const { status, body } = await call("search");
  assert.equal(status, 200);
  assert.equal(body.message.searchId, "s1");
  assert.match(body.message.userMessage, /load hotels/);
});

test("status messages cover search, booking and cancellation failures", () => {
  assert.equal(getHotelSearchUserMessage({ status: "processing", availableHotels: 0 }), null);
  assert.equal(getHotelSearchUserMessage({ status: "failed", availableHotels: 5 }), null);
  const supplierError = Object.assign(new Error("AKBAR TUI is missing"), { statusCode: 409 });
  assert.match(getHotelErrorUserMessage(supplierError, "cancel"), /cancellation/);
  const message = getHotelBookingUserMessage;
  assert.equal(message({ paymentStatus: "paid", supplierBookingStatus: "confirmed" }), null);
  assert.equal(message({ paymentStatus: "pending", supplierBookingStatus: "awaiting_payment" }), null);
  assert.match(message({ paymentStatus: "paid", supplierBookingStatus: "unknown" }), /don't pay again/);
  assert.match(message({ paymentStatus: "refund_pending", supplierBookingStatus: "failed" }), /being processed/);
  assert.match(message({ paymentStatus: "refunded", supplierBookingStatus: "failed" }), /has been refunded/);
  assert.match(message({ cancellationStatus: "failed" }), /contact support/);
  assert.match(message({ cancellationStatus: "unknown" }), /cancellation yet/);
});
