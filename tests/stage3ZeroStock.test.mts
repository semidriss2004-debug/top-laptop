import assert from "node:assert/strict";
import test from "node:test";
import { createStoreDataHandler } from "../netlify/functions/store-data.mts";
import { migratedProducts, normalizeProductStatus } from "../netlify/lib/products.mts";
import { availabilityLabel, isOrderable, maxCartQuantity } from "../src/utils/stockAvailability.ts";
import { CasMemStore, call, employee, env, get, loginToken, setupTestEnv } from "./helpers/testkit.mts";

const companies = [{ id: "y", name: "Y", isActive: true, wilayaPricing: { "16": { homePriceDZD: 600, stopDeskPriceDZD: 400, isSupported: true } } }];
const wilayas = [{ code: 16, nameFr: "Alger", nameAr: "x", isActive: true }];

function seed(products: unknown[]) {
  return new CasMemStore({
    products: env(products),
    deliveryCompanies: env(companies),
    wilayas: env(wilayas),
    employees: env([
      employee("emp-sa", "SUPER_ADMIN", "super-admin-pass"),
      employee("emp-inv", "SALES_AGENT", "inventory-pass-1", ["manage_products"]),
    ]),
  });
}
const h = (s: CasMemStore) => createStoreDataHandler({ store: s as any, rateLimitStore: new CasMemStore() as any });
const order = (productId: string, qty: number, price: number) => ({
  customerName: "C", customerPhone: "0555123456", wilaya: { code: 16 }, commune: { nameFr: "A" }, address: "x",
  deliveryCompanyId: "y", deliveryMethod: "home", items: [{ productId, quantity: qty, priceDZD: price }],
  deliveryFeeDZD: 600, totalDZD: qty * price + 600,
});

test.beforeEach(setupTestEnv);

test("S3-1. Zero-stock and legacy out_of_stock products can be ordered with any quantity", async () => {
  const store = seed([
    { id: "z", name: "Zero", priceDZD: 1000, stock: 0, status: "available" },
    { id: "legacy", name: "Legacy", priceDZD: 1000, stock: 0, status: "out_of_stock" },
  ]);
  for (const [id, qty] of [["z", 25], ["legacy", 3]] as const) {
    const r = await call(h(store), { action: "placeOrder", idempotencyKey: `idem-zero-stock-${id}-0001`, order: order(id, qty, 1000) });
    assert.equal(r.status, 201, JSON.stringify(r.json));
  }
});

test("S3-2. Stock reaching zero keeps the product available (never marked out_of_stock)", async () => {
  const store = seed([{ id: "p", name: "P", priceDZD: 500, stock: 2, status: "available" }]);
  const r = await call(h(store), { action: "placeOrder", idempotencyKey: "idem-zero-stock-0002", order: order("p", 2, 500) });
  assert.equal(r.status, 201);
  const token = await loginToken(h(store), "super-admin-pass");
  const acc = await call(h(store), { action: "orderStatus", orderId: r.json.order.id, status: "confirmed" }, { token });
  assert.equal(acc.status, 200, JSON.stringify(acc.json));
  const p = store.peekValue("products")[0];
  assert.equal(p.stock, 0);
  assert.equal(p.status, "available");
});

test("S3-3. Legacy out_of_stock products are served as available and persisted with a reversible marker", async () => {
  const store = seed([
    { id: "a", name: "A", priceDZD: 1, stock: 0, status: "out_of_stock" },
    { id: "b", name: "B", priceDZD: 1, stock: 4, status: "available" },
  ]);
  const pub = await get(h(store));
  assert.deepEqual(pub.json.data.products.value.map((p: any) => p.status), ["available", "available"]);
  assert.deepEqual(migratedProducts(store.peekValue("products")).map((p) => p.id), ["a"], "list before conversion");

  // Any server-side products write persists the conversion
  const token = await loginToken(h(store), "inventory-pass-1");
  const stored = store.peekValue("products");
  const w = await call(h(store), { key: "products", value: stored.map((p: any) => ({ ...p, name: p.name + "!" })) }, { token });
  assert.equal(w.status, 200, JSON.stringify(w.json));
  const after = store.peekValue("products");
  assert.equal(after[0].status, "available");
  assert.equal(after[0].statusMigratedFrom, "out_of_stock");
  assert.equal(after[0].stock, 0, "stock unchanged");
  assert.equal(after[1].stock, 4);
  assert.equal(after[1].statusMigratedFrom, undefined);
  assert.deepEqual(migratedProducts(after).map((p) => p.id), ["a"], "list after conversion");
});

test("S3-4. Storefront helpers: zero stock is orderable and never labelled as one item left", () => {
  assert.equal(isOrderable({ stock: 0 }), true);
  assert.equal(isOrderable({ stock: -2 }), true);
  assert.equal(isOrderable({ stock: 0, discontinued: true }), false);
  assert.equal(maxCartQuantity({ stock: 0 }), 99);
  assert.equal(maxCartQuantity({ stock: 4 }), 99, "the cap must not reveal the real count");
  // Shop rule: at zero the product stays plainly "available".
  assert.equal(availabilityLabel({ stock: 0 }, "fr"), "Disponible");
  assert.equal(availabilityLabel({ stock: 0 }, "ar"), "متوفر");
  assert.equal(normalizeProductStatus({ status: "preorder" } as any).status, "preorder");
});
