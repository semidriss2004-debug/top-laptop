import assert from "node:assert/strict";
import test from "node:test";
import { isOrderable } from "../src/utils/stockAvailability.ts";

test("S7-6. Discontinued products are not orderable in the storefront; zero stock still is", () => {
  assert.equal(isOrderable({ stock: 3, discontinued: true }), false);
  assert.equal(isOrderable({ stock: 0, discontinued: false }), true);
});
