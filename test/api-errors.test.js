import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import express from "express";
import mongoose from "mongoose";
import { apiErrorHandler, apiErrorResponses, apiNotFound, defaultRequestBody } from "../src/middleware/apiErrors.js";
import { apiTimingMiddleware } from "../src/utils/apiTiming.js";
import { sendError } from "../src/utils/response/ApiResponse.js";
import ApiError from "../src/utils/response/ApiError.js";

const typed = (props, message = "internal detail") => Object.assign(new Error(message), props);

const startApp = async (t, register) => {
  t.mock.method(console, "info", () => {});
  const log = t.mock.method(console, "error", () => {});
  const app = express();
  app.use(apiTimingMiddleware, apiErrorResponses, express.json({ limit: "1kb" }), defaultRequestBody);
  register(app);
  app.use(apiNotFound, apiErrorHandler);
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const call = async (path, options) => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}${path}`, options);
    return { status: res.status, body: await res.json().catch(() => null), requestId: res.headers.get("x-request-id") };
  };
  const post = (path, body) => call(path, { method: "POST", headers: { "content-type": "application/json" }, body });
  return { call, post, log };
};

test("thrown errors get the right status, code and a customer-safe message", async (t) => {
  const cases = {
    plain: [new Error("connect ECONNREFUSED 10.0.0.1"), 500, "SERVER_ERROR"],
    axios: [typed({ isAxiosError: true, code: "ENOTFOUND" }), 502, "UPSTREAM_ERROR"],
    timeout: [typed({ isAxiosError: true, code: "ECONNABORTED" }), 504, "UPSTREAM_TIMEOUT"],
    mongo: [typed({ name: "MongooseServerSelectionError" }), 503, "SERVICE_UNAVAILABLE"],
    razorpay: [{ statusCode: 401, error: { description: "Authentication failed" } }, 502, "UPSTREAM_ERROR"],
    stripe: [typed({ type: "StripeAuthenticationError", statusCode: 401 }), 502, "UPSTREAM_ERROR"],
    duplicate: [typed({ code: 11000, keyValue: { email: "a@example.com" } }), 409, "ALREADY_EXISTS"],
    cast: [new mongoose.Error.CastError("ObjectId", "x", "_id"), 400, "INVALID_ID"],
  };
  const { call, log } = await startApp(t, (app) =>
    app.get("/api/v1/throw/:name", (req) => { throw cases[req.params.name][0]; }));

  for (const [name, [, status, code]] of Object.entries(cases)) {
    const res = await call(`/api/v1/throw/${name}`);
    assert.equal(res.status, status, name);
    assert.equal(res.body.success, false);
    assert.equal(res.body.code, code, name);
    assert.equal(res.body.error.statusCode, status);
    assert.equal(res.body.requestId, res.requestId);
    assert.ok(res.body.userMessage);
    assert.doesNotMatch(JSON.stringify(res.body), /internal detail|ECONNREFUSED|Authentication failed|a@example/);
  }
  assert.ok(log.mock.calls.some(({ arguments: [line] }) => line.includes("ECONNREFUSED")), "the cause is logged");
});

test("client errors keep readable text and replace developer text only in userMessage", async (t) => {
  const { post, call } = await startApp(t, (app) => {
    app.post("/api/v1/error", (req, res) => sendError(res, req.body.text, req.body.status));
    app.get("/api/v1/custom", (req, res) => res.status(422).json({ success: false, code: "INVALID_INPUT", message: "x", userMessage: "Pick a date." }));
    app.post("/api/v1/customer/auth/refresh", (req, res) => sendError(res, "Invalid refresh token", 401));
    app.post("/api/v1/hotel-payments/verify", (req, res) => sendError(res, "Payment order does not match this transaction", req.body.status));
  });
  const send = (text, status) => post("/api/v1/error", JSON.stringify({ text, status }));

  const readable = await send("Check-out date must be after check-in date", 400);
  assert.equal(readable.body.userMessage, "Check-out date must be after check-in date");
  const whatsapp = await send("Select phone or WhatsApp.", 400);
  assert.equal(whatsapp.body.userMessage, "Select phone or WhatsApp.");

  const technical = await send("busServiceId must be a numeric string", 400);
  assert.equal(technical.body.message, "busServiceId must be a numeric string");
  assert.match(technical.body.userMessage, /details are missing or not valid/);

  assert.equal((await send("Invalid OTP", 400)).body.code, "INVALID_OTP");
  assert.equal((await send("No token provided", 401)).body.message, "No token provided");

  const custom = await call("/api/v1/custom");
  assert.equal(custom.body.code, "INVALID_INPUT");
  assert.equal(custom.body.userMessage, "Pick a date.");

  assert.equal((await post("/api/v1/customer/auth/refresh", "{}")).body.code, "INVALID_REFRESH_TOKEN");
  for (const status of [400, 500]) {
    const verify = await post("/api/v1/hotel-payments/verify", JSON.stringify({ status }));
    assert.match(verify.body.userMessage, /don't pay again/);
  }
});

test("bad requests and unknown routes are JSON, not HTML or 500", async (t) => {
  const { post, call } = await startApp(t, (app) =>
    app.post("/api/v1/need", (req, res) => sendError(res, req.body.email ? "ok" : "Email is required", 400)));

  const unknown = await call("/api/v1/nope");
  assert.equal(unknown.status, 404);
  assert.equal(unknown.body.code, "ROUTE_NOT_FOUND");
  const malformed = await post("/api/v1/need", "{bad");
  assert.equal(malformed.status, 400);
  assert.equal(malformed.body.code, "INVALID_JSON");
  const large = await post("/api/v1/need", JSON.stringify({ text: "x".repeat(2000) }));
  assert.equal(large.status, 413);
  const empty = await call("/api/v1/need", { method: "POST" });
  assert.equal(empty.status, 400);
  assert.equal(empty.body.userMessage, "Email is required");
});

test("staff still see the cause; internal, webhook and successful responses are unchanged", async (t) => {
  const { call } = await startApp(t, (app) => {
    app.get("/api/v1/staff", (req, res) => { req.user = { type: "admin" }; sendError(res, "Akbar said no", 500); });
    app.get("/api/v1/internal/x", () => { throw new ApiError(404, "raw"); });
    app.get("/api/v1/pay/webhooks/x", (req, res) => res.status(400).json({ success: false }));
    app.get("/api/v1/ok", (req, res) => res.json({ success: true, data: 1 }));
  });
  assert.equal((await call("/api/v1/staff")).body.message, "Akbar said no");
  assert.deepEqual((await call("/api/v1/internal/x")).body, { success: false, message: "raw", error: { statusCode: 404 } });
  assert.deepEqual((await call("/api/v1/pay/webhooks/x")).body, { success: false });
  assert.deepEqual((await call("/api/v1/ok")).body, { success: true, data: 1 });
});
