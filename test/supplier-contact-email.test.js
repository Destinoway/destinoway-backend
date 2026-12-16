import assert from "node:assert/strict";
import test from "node:test";
import { getSupplierContactEmail } from "../src/config/supplierContact.js";
import { mapContactInfo, mapStoredContactInfo } from "../src/modules/hotel/hotel/itinerary/hotelItineraryContact.mapper.js";

test("SUPPLIER_CONTACT_EMAIL decides where supplier emails go", (t) => {
  const previous = process.env.SUPPLIER_CONTACT_EMAIL;
  t.after(() => {
    if (previous === undefined) delete process.env.SUPPLIER_CONTACT_EMAIL;
    else process.env.SUPPLIER_CONTACT_EMAIL = previous;
  });
  const contact = {
    title: "Mr", firstName: "Test", lastName: "Guest", mobile: "9000000000",
    email: "customer@example.test", address: "A", state: "S", city: "C", pin: "302001",
  };

  process.env.SUPPLIER_CONTACT_EMAIL = " bookings@example.test ";
  assert.equal(getSupplierContactEmail(), "bookings@example.test");
  assert.equal(mapContactInfo(contact).Email, "bookings@example.test");
  assert.equal(mapStoredContactInfo(contact).email, "customer@example.test");

  for (const empty of ["", "  "]) {
    process.env.SUPPLIER_CONTACT_EMAIL = empty;
    assert.equal(getSupplierContactEmail(), "info@destinoway.com");
  }
});
