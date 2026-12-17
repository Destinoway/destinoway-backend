import assert from "node:assert/strict";
import test from "node:test";
import mongoose from "mongoose";

const id = () => new mongoose.Types.ObjectId();

test("customers hear about staff changes only, without medicine details, and failures are ignored", async (t) => {
  const sent = [];
  let broken = false;
  t.mock.module("../src/modules/notification/notification.service.js", {
    namedExports: {
      publishNotification: async (userId, payload) => {
        if (broken) throw new Error("down");
        sent.push({ userId: String(userId), ...payload });
      },
    },
  });
  const { transition } = await import("../src/modules/medicines/requestCreate/medicineRequest.service.js");
  const { default: Order } = await import("../src/modules/medicines/requestCreate/medicineRequest.model.js");
  const warn = t.mock.method(console, "warn", () => {});

  const customerId = id();
  const make = (status) => {
    const order = new Order({ requestCode: "MED-1234567890", customerId, status, customerName: "Example", mobile: "1234567890", deliveryAddress: { city: "City" } });
    order.save = async () => order;
    t.mock.method(Order, "findOne", async () => order);
    return order;
  };
  const staff = { type: "admin", id: id() };
  const customer = { type: "customer", id: customerId, _id: customerId };
  const run = (user, body) => transition({ user, params: { requestId: "MED-1234567890" }, body: { revision: 0, ...body } });
  const cancel = { action: "cancel", reason: "Unavailable", remarks: "Secretmedicine is out of stock" };

  make("pending");
  await run(staff, cancel);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].userId, String(customerId));
  assert.deepEqual(sent[0].data, { type: "medicine_request", requestCode: "MED-1234567890", status: "cancelled" });
  assert.doesNotMatch(JSON.stringify(sent[0]), /Secretmedicine/);

  make("pending");
  await run(staff, { action: "receive" });
  assert.equal(sent.length, 1, "internal steps are not announced");

  broken = true;
  const order = make("pending");
  await run(staff, cancel);
  assert.equal(order.status, "cancelled");
  await new Promise(setImmediate);
  assert.equal(warn.mock.callCount(), 1);
});
