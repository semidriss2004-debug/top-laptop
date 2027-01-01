import assert from "node:assert/strict";
import test from "node:test";
import { createStoreDataHandler } from "../netlify/functions/store-data.mts";
import { CasMemStore, call, employee, env, get, loginToken, setupTestEnv } from "./helpers/testkit.mts";

const companies = [{ id: "y", name: "Y", isActive: true, wilayaPricing: { "16": { homePriceDZD: 600, stopDeskPriceDZD: 400, isSupported: true } } }];
function seed() {
  return new CasMemStore({
    products: env([
      { id: "p1", name: "Laptop", priceDZD: 1000, stock: 5, status: "available" },
      { id: "p2", name: "Mouse", priceDZD: 500, stock: 5, status: "available" },
    ]),
    deliveryCompanies: env(companies),
    wilayas: env([{ code: 16, nameFr: "Alger", nameAr: "x", isActive: true }]),
    employees: env([
      employee("emp-sa", "SUPER_ADMIN", "super-admin-pass"),
      employee("emp-pm", "PRODUCT_MANAGER", "product-pass-1", ["manage_products"]),
      employee("emp-acc", "ACCOUNTANT", "accountant-pass-1", ["view_costs_profits"]),
      employee("emp-sales", "SALES_AGENT", "sales-pass-12345", ["manage_orders"]),
    ]),
  });
}
const h = (s: CasMemStore) => createStoreDataHandler({ store: s as any, rateLimitStore: new CasMemStore() as any });
const prod = (s: CasMemStore, id: string) => s.peekValue("products").find((p: any) => p.id === id);
const orderBody = (productId: string) => ({
  action: "placeOrder",
  idempotencyKey: `idem-phase2-${productId}-000001`,
  order: {
    customerName: "C", customerPhone: "0555123456", wilaya: { code: 16 }, commune: { nameFr: "A" }, address: "x",
    deliveryCompanyId: "y", deliveryMethod: "home", items: [{ productId, quantity: 1, priceDZD: 1000 }],
  },
});

test("P2-V1. A product manager can mark a product unavailable and bring it back", async () => {
  setupTestEnv();
  const s = seed();
  const token = await loginToken(h(s), "product-pass-1");
  const off = await call(h(s), { action: "productSetAvailability", productId: "p1", unavailable: true }, { token });
  assert.equal(off.status, 200);
  assert.equal(off.json.changed, true);
  assert.equal(prod(s, "p1").unavailable, true);
  assert.ok(prod(s, "p1").availabilityChangedAt);
  assert.ok(prod(s, "p1").availabilityChangedBy);

  const on = await call(h(s), { action: "productSetAvailability", productId: "p1", unavailable: false }, { token });
  assert.equal(on.status, 200);
  assert.equal(prod(s, "p1").unavailable, false);
});

test("P2-V2. Setting the same availability twice changes nothing", async () => {
  setupTestEnv();
  const s = seed();
  const token = await loginToken(h(s), "super-admin-pass");
  await call(h(s), { action: "productSetAvailability", productId: "p1", unavailable: true }, { token });
  const again = await call(h(s), { action: "productSetAvailability", productId: "p1", unavailable: true }, { token });
  assert.equal(again.status, 200);
  assert.equal(again.json.changed, false);
});

test("P2-V3. An accountant cannot change availability; a sales agent without manage_products or manage_inventory cannot either", async () => {
  setupTestEnv();
  const s = seed();
  const accToken = await loginToken(h(s), "accountant-pass-1");
  assert.equal((await call(h(s), { action: "productSetAvailability", productId: "p1", unavailable: true }, { token: accToken })).status, 403);

  const salesToken = await loginToken(h(s), "sales-pass-12345");
  assert.equal((await call(h(s), { action: "productSetAvailability", productId: "p1", unavailable: true }, { token: salesToken })).status, 403);

  assert.equal(prod(s, "p1").unavailable, undefined);
});

test("P2-V4. An unknown product id is refused and nothing is changed", async () => {
  setupTestEnv();
  const s = seed();
  const token = await loginToken(h(s), "super-admin-pass");
  const r = await call(h(s), { action: "productSetAvailability", productId: "does-not-exist", unavailable: true }, { token });
  assert.equal(r.status, 404);
});

test("P2-V5. A generic product save never overwrites the server-owned availability fields", async () => {
  setupTestEnv();
  const s = seed();
  const token = await loginToken(h(s), "product-pass-1");
  await call(h(s), { action: "productSetAvailability", productId: "p1", unavailable: true }, { token });
  const stale = s.peekValue("products").map((p: any) => ({ ...p, unavailable: false, priceDZD: 1111 }));
  const r = await call(
    h(s),
    { key: "products", value: stale, updatedAt: Date.now() },
    { token }
  );
  assert.equal(r.status, 200);
  assert.equal(prod(s, "p1").unavailable, true, "the server kept its own availability state");
  assert.equal(prod(s, "p1").priceDZD, 1111, "the price itself was still saved");
});

test("P2-V7. A product marked unavailable cannot be ordered, but stays visible and keeps its stock", async () => {
  setupTestEnv();
  const s = seed();
  const token = await loginToken(h(s), "product-pass-1");
  await call(h(s), { action: "productSetAvailability", productId: "p1", unavailable: true }, { token });
  const r = await call(h(s), orderBody("p1"));
  assert.equal(r.status, 409);
  assert.equal(r.json.code, "PRODUCT_UNAVAILABLE");
  assert.equal(prod(s, "p1").stock, 5, "stock is untouched by a refused order");
  const pub = await get(h(s));
  const p1 = pub.json.data.products.value.find((p: any) => p.id === "p1");
  assert.equal(p1.unavailable, true, "still listed, just marked unavailable");
});

test("P2-V8. Bringing a product back to available lets it be ordered again", async () => {
  setupTestEnv();
  const s = seed();
  const token = await loginToken(h(s), "product-pass-1");
  await call(h(s), { action: "productSetAvailability", productId: "p1", unavailable: true }, { token });
  await call(h(s), { action: "productSetAvailability", productId: "p1", unavailable: false }, { token });
  const r = await call(h(s), orderBody("p1"));
  assert.equal(r.status, 201);
});

test("P2-V6. A visitor sees the unavailable flag on a product", async () => {
  setupTestEnv();
  const s = seed();
  const token = await loginToken(h(s), "product-pass-1");
  await call(h(s), { action: "productSetAvailability", productId: "p1", unavailable: true }, { token });
  const anon = await get(h(s));
  const p1 = anon.json.data.products.value.find((p: any) => p.id === "p1");
  assert.equal(p1.unavailable, true);
  assert.equal(p1.availabilityChangedBy, undefined, "who changed it stays private");
});
