// Run: node --experimental-test-module-mocks --test test/hotel-voucher.test.js
import assert from "node:assert/strict";
import test, { mock } from "node:test";
import express from "express";
import { errorHandler } from "@destinoway/shared";
import HotelItinerary from "../src/modules/hotel/hotel/itinerary/hotelItinerary.model.js";

const userId = "64b000000000000000000002";
const sent = [];
let mailError = null;
const mockModule = (path, namedExports) =>
  mock.module(new URL(`../src/${path}`, import.meta.url).href, { namedExports });
mockModule("config/mailer.js", {
  sendMail: async (message) => {
    if (mailError) throw mailError;
    sent.push(message);
  },
});
mockModule("middleware/customerAuth.middleware.js", {
  protectCustomer: (req, res, next) => {
    if (!req.get("authorization")) return res.status(401).json({ success: false });
    req.user = { _id: userId, type: "customer" };
    return next();
  },
});
const voucherPath = "../src/modules/hotel/hotel/voucher";
const { getHotelVoucherData } = await import(`${voucherPath}/hotelVoucherData.js`);
const { hotelVoucherEmailTemplate } = await import(`${voucherPath}/hotelVoucherEmail.template.js`);
const { sendHotelVoucherEmail } = await import(`${voucherPath}/hotelVoucherEmail.service.js`);
const { default: routes } = await import("../src/modules/hotel/hotel/hotelRequery/requery.route.js");

const bookingRefNo = "DW-2026-12-00000001";
const booking = {
  _id: "64b000000000000000000001", userId, bookingRefNo, createdAt: new Date("2026-12-15T19:00:00Z"),
  supplierBookingStatus: "confirmed", cancellationStatus: "not_requested", confirmationEmailAttempts: 1,
  hotel: { name: "Sea <b>View</b>", address: { line1: "1 Beach Road", city: "Goa", country: "India" } },
  stay: { checkIn: "12/30/2026", checkOut: "01/02/2027" },
  contactInfo: { title: "Mr", firstName: "Test", lastName: "One", email: "customer@example.test", mobile: "9000000000" },
  rooms: [
    { adults: [{ title: "Mr", firstName: "Test", middleName: "", lastName: "One" }], children: [{ title: "Ms", firstName: "Kid", lastName: "One", age: 7 }] },
    { adults: [{ title: "Ms", firstName: "Test", lastName: "Two" }], children: [] },
  ],
  priceVerificationSnapshot: { pricing: { rooms: [{ name: "Deluxe Room", roomCount: 2, boardBasis: "Breakfast included" }] } },
  price: {
    total: 10500, couponDiscount: 500, currency: "INR", supplierTotal: 9111.11, supplierNetAmount: 9111.11,
    roomGroups: [{ customerPrice: { "platform&servicetax": 1000, markupAmount: 777.77 } }],
  },
  offer: { couponCode: "STAY500" },
  supplierBookingDetails: { confirmationNumber: "HC-1", crsPnr: "PNR1" },
  paymentTransactionId: "txn-1",
};

test("voucher data shows customer prices only and adds up to the amount paid", () => {
  const voucher = getHotelVoucherData(booking);
  assert.equal(voucher.checkIn, "30 Dec 2026");
  assert.equal(voucher.checkOut, "02 Jan 2027");
  assert.equal(voucher.nights, 3);
  assert.equal(voucher.address, "1 Beach Road, Goa, India");
  assert.deepEqual(voucher.charges, [
    ["Room charges", "INR 10000.00"], ["Taxes and fees", "INR 1000.00"], ["Coupon discount (STAY500)", "- INR 500.00"],
  ]);
  assert.equal(voucher.total, "INR 10500.00");
  assert.deepEqual(voucher.guests.map(({ room, name, type }) => [room, name, type]), [
    [1, "Mr Test One", "Adult"], [1, "Ms Kid One", "Child (7 years)"], [2, "Ms Test Two", "Adult"],
  ]);
  assert.doesNotMatch(JSON.stringify(voucher), /9111|777/);
  const html = hotelVoucherEmailTemplate(voucher);
  assert.match(html, /HC-1/);
  assert(!html.includes("<b>View</b>"));
  assert(!/akbar/i.test(html));
});

test("a claimed booking is emailed once; failures are kept for retry", async (t) => {
  const updates = [];
  let claimed = booking;
  t.mock.method(console, "error", () => {});
  t.mock.method(HotelItinerary, "findOneAndUpdate", () => ({ lean: async () => claimed }));
  t.mock.method(HotelItinerary, "updateOne", async (_filter, update) => { updates.push(update.$set.confirmationEmailStatus); });

  await sendHotelVoucherEmail(booking._id);
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0].to, ["customer@example.test"]);
  assert.deepEqual(sent[0].attachments.map(({ filename }) => filename), [
    "destinoway-logo.png", `Voucher-${bookingRefNo}.pdf`, `Invoice-${bookingRefNo}.pdf`,
  ]);
  for (const { content } of sent[0].attachments.slice(1)) assert.equal(content.subarray(0, 5).toString(), "%PDF-");

  claimed = null;
  await sendHotelVoucherEmail(booking._id);
  assert.equal(sent.length, 1);

  claimed = booking;
  mailError = new Error("mail down");
  await sendHotelVoucherEmail(booking._id);
  assert.deepEqual(updates, ["sent", "failed"]);
});

test("customers download their own voucher and invoice PDFs", async (t) => {
  let found = booking;
  const filters = [];
  t.mock.method(HotelItinerary, "findOne", (filter) => {
    filters.push(filter);
    return { lean: async () => found };
  });
  const server = express().use(routes).use(errorHandler).listen(0);
  t.after(() => server.close());
  await new Promise((resolve) => server.once("listening", resolve));
  const get = (path, headers = { authorization: "Bearer test" }) =>
    fetch(`http://127.0.0.1:${server.address().port}/get-booking-details/${path}`, { headers });

  for (const [path, name] of [["voucher", "Voucher"], ["invoice", "Invoice"]]) {
    const response = await get(`${bookingRefNo}/${path}`);
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type"), /^application\/pdf/);
    assert.equal(response.headers.get("content-disposition"), `attachment; filename="${name}-${bookingRefNo}.pdf"`);
    assert.equal(Buffer.from(await response.arrayBuffer()).subarray(0, 5).toString(), "%PDF-");
    assert.deepEqual(filters.at(-1), { bookingRefNo, userId });
  }
  assert.equal((await get(`${bookingRefNo}/voucher`, {})).status, 401);
  assert.equal((await get("bad-id/voucher")).status, 400);

  found = { ...booking, cancellationStatus: "cancelled" };
  assert.equal((await get(`${bookingRefNo}/voucher`)).status, 409);
  assert.equal((await get(`${bookingRefNo}/invoice`)).status, 200);
  found = { ...booking, supplierBookingStatus: "unknown" };
  assert.equal((await get(`${bookingRefNo}/invoice`)).status, 409);
  found = null;
  assert.equal((await get(`${bookingRefNo}/voucher`)).status, 404);
});
