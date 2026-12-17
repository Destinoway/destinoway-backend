import assert from "node:assert/strict";
import test from "node:test";
import mongoose from "mongoose";
import MedicineProduct from "../src/modules/medicines/productAdd/medicineProduct.model.js";
import { calculateFinalPrice } from "../src/modules/medicines/productAdd/medicineProduct.rules.js";
import {
  createMedicineProductValidation as create,
  updateMedicineProductValidation as edit,
  updateMedicineProductStatusValidation as status,
} from "../src/modules/medicines/productAdd/medicineProduct.validation.js";
import {
  deleteMedicineProductService,
  getMedicineProductByIdService,
  getMedicineProductsService,
  updateMedicineProductService,
} from "../src/modules/medicines/productAdd/medicineProduct.service.js";
import { validatePermissions } from "../src/utils/permissionValidator.js";

const product = { name: "Sample", packSize: "10 tablets", mrp: 199.99 };
const id = new mongoose.Types.ObjectId();

test("prices use the discounted MRP and round half-paise up", () => {
  assert.equal(calculateFinalPrice(199.99, 12.5), 174.99);
  assert.equal(calculateFinalPrice(1.01, 50), 0.51);
  assert.equal(calculateFinalPrice(89.75), 89.75);
  assert.equal(calculateFinalPrice(89.75, 100), 0);
  assert.equal(calculateFinalPrice(0, 15), 0);
  assert.equal(calculateFinalPrice(null, 10), null);
});

test("pack size requires a positive quantity and a unit on create and edit", async () => {
  for (const packSize of ["10 tablets", "2 × 6 capsules", "5ml", "0.5 g", "1 bottle"]) {
    assert.ifError(create.validate({ ...product, packSize }).error);
    assert.ifError(edit.validate({ packSize }).error);
    await new MedicineProduct({ ...product, packSize }).validate();
  }
  for (const packSize of ["", " ", "0 ml", "-2 g", "0x3 tablets", "5", "2.5 tabs", "abc", "1 invalid"]) {
    assert.ok(create.validate({ ...product, packSize }).error);
    assert.ok(edit.validate({ packSize }).error);
    await assert.rejects(new MedicineProduct({ ...product, packSize }).validate(), /packSize/);
  }
});

test("the client cannot set final price, order status, or an extra stock state", () => {
  assert.ok(create.validate({ ...product, mrp: undefined }).error);
  assert.ifError(edit.validate({ discountPercent: 0 }).error);
  assert.ifError(edit.validate({ availability: "out_of_stock" }).error);
  for (const fields of [
    { mrp: null }, { mrp: -1 }, { discountPercent: 100.01 },
    { discountPercent: -0.1 }, { mrp: 12.345 }, { indicativePrice: 10 },
    { finalPrice: 1 }, { status: "pending" }, { availability: "limited" },
  ]) {
    assert.ok(create.validate({ ...product, ...fields }).error);
    assert.ok(edit.validate(fields).error);
  }
  assert.ifError(status.validate({ activeStatus: false }).error);
  assert.ifError(status.validate({ activeStatus: true }).error);
  for (const body of [{}, { activeStatus: "false" }, { activeStatus: true, mrp: 0 }]) {
    assert.ok(status.validate(body).error);
  }
});

test("filtered pages use the same Mongo criteria for products and total", async (t) => {
  let criteria, options;
  const row = { ...product, _id: id, status: "pending", indicativePrice: 1, discountPercent: 25 };
  t.mock.method(MedicineProduct.collection, "find", (filter, opts) => {
    criteria = filter;
    options = opts;
    return { toArray: async () => [row] };
  });
  t.mock.method(MedicineProduct.collection, "countDocuments", async (filter) => {
    assert.deepEqual(filter, criteria);
    return 21;
  });
  const { data, meta } = await getMedicineProductsService({
    search: "A+B [", activeStatus: "false", availability: "out_of_stock", page: "2", limit: "20",
  });
  assert.equal(criteria.activeStatus, false);
  assert.equal(criteria.availability, "out_of_stock");
  assert.ok(new RegExp(criteria.$or[0].name.$regex).test("A+B ["));
  assert.equal(options.skip, 20);
  assert.equal(options.limit, 20);
  assert.equal(meta.total, 21);
  assert.equal(meta.totalPages, 2);
  assert.equal(data[0].finalPrice, 149.99);
  assert.equal("status" in data[0], false);
  assert.equal("indicativePrice" in data[0], false);

  row.availability = "limited";
  const result = await getMedicineProductsService({ activeStatus: "false", availability: "in_stock" }, true);
  assert.equal(criteria.activeStatus, true);
  assert.deepEqual(criteria.availability.$in, ["in_stock", "limited"]);
  assert.equal(result.data[0].availability, "in_stock");
  await assert.rejects(getMedicineProductsService({ availability: "invalid" }), { statusCode: 400 });
  await assert.rejects(getMedicineProductsService({ page: "0" }), { statusCode: 400 });
});

test("detail, partial price updates, status and delete respect product identity", async (t) => {
  const user = new mongoose.Types.ObjectId();
  const record = { ...product, _id: id, mrp: 100, discountPercent: 5, activeStatus: true };
  t.mock.method(MedicineProduct.collection, "findOne", async (filter) => {
    assert.equal(String(filter._id), String(id));
    assert.equal(filter.activeStatus, true);
    return record;
  });
  assert.equal((await getMedicineProductByIdService(id, true)).finalPrice, 95);
  t.mock.method(MedicineProduct.collection, "findOneAndUpdate", async (filter, update) => {
    assert.equal(String(filter._id), String(id));
    assert.equal(String(update.$set.updatedBy), String(user));
    return { ...record, ...update.$set };
  });
  const updated = await updateMedicineProductService(id, { discountPercent: 12.5 }, user);
  assert.equal(updated.finalPrice, 87.5);
  const inactive = await updateMedicineProductService(id, { activeStatus: false }, user);
  assert.equal(inactive.activeStatus, false);
  assert.equal(inactive.finalPrice, 95);

  validatePermissions({ medicineProducts: { delete: true } });
  t.mock.method(MedicineProduct.collection, "findOneAndDelete", async (filter) =>
    String(filter._id) === String(id) ? record : null,
  );
  assert.equal(String((await deleteMedicineProductService(id))._id), String(id));
  await assert.rejects(deleteMedicineProductService("bad-id"), { statusCode: 400 });
  await assert.rejects(deleteMedicineProductService(new mongoose.Types.ObjectId()), { statusCode: 404 });
});
