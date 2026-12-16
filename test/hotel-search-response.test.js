// Run: node --experimental-test-module-mocks --test test/hotel-search-response.test.js
import assert from "node:assert/strict";
import test, { mock } from "node:test";

const result = { searchId: "s1", searchSessionId: "ss1", status: "processing", availableHotels: 50 };
mock.module(new URL("../src/modules/hotel/hotel/hotelSearch/service/hotelSearch.service.js", import.meta.url).href, {
  namedExports: { searchHotels: async () => result },
});
const { searchHotelsController } = await import("../src/modules/hotel/hotel/hotelSearch/controller/hotelSearch.controller.js");

test("the started search is in data, and still in message for older clients", async () => {
  const res = {
    setHeader() {},
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
  await searchHotelsController({ body: {}, headers: {}, get: () => undefined }, res);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body.data, { ...result, userMessage: null });
  assert.deepEqual(res.body.message, res.body.data);
});
