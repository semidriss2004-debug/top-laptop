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
    activityLogs: env([{ id: "log-old", action: "LOGIN", details: "old entry", employeeName: "x", employeeRole: "SUPER_ADMIN", timestamp: "2026-01-01T00:00:00.000Z" }]),
    employees: env([
      employee("emp-sa", "SUPER_ADMIN", "super-admin-pass"),
      employee("emp-pm", "PRODUCT_MANAGER", "product-pass-1", ["manage_products"]),
      employee("emp-orders", "SALES_AGENT", "orders-pass-123", ["manage_orders", "manage_inventory"]),
    ]),
  });
}
const h = (s: CasMemStore) => createStoreDataHandler({ store: s as any, rateLimitStore: new CasMemStore() as any });
const prod = (s: CasMemStore, id: string) => s.peekValue("products").find((p: any) => p.id === id);
const orderBody = (productId: string) => ({
  action: "placeOrder",
  idempotencyKey: `idem-stage7-${productId}-000001`,
  order: {
    customerName: "C", customerPhone: "0555123456", wilaya: { code: 16 }, commune: { nameFr: "A" }, address: "x",
    deliveryCompanyId: "y", deliveryMethod: "home", items: [{ productId, quantity: 1, priceDZD: 1000 }],
    deliveryFeeDZD: 600, totalDZD: 1600,
  },
});

test.beforeEach(setupTestEnv);

test("S7-1. manage_products and Super Admin can discontinue/reactivate, with an activity log entry", async () => {
  const s = seed();
  const pm = await loginToken(h(s), "product-pass-1");
  const r = await call(h(s), { action: "productSetDiscontinued", productId: "p1", discontinued: true }, { token: pm });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(prod(s, "p1").discontinued, true);
  assert.equal(prod(s, "p1").discontinuedBy, "Test emp-pm");
  let logs = s.peekValue("activityLogs");
  assert.equal(logs[0].action, "PRODUCT_DISCONTINUE");
  assert.equal(logs[0].targetRecord, "p1");
  assert.equal(logs[0].employeeName, "Test emp-pm");
  assert.ok(logs.some((l: any) => l.id === "log-old"), "existing audit entries kept");

  const sa = await loginToken(h(s), "super-admin-pass");
  assert.equal((await call(h(s), { action: "productSetDiscontinued", productId: "p1", discontinued: false }, { token: sa })).status, 200);
  assert.equal(prod(s, "p1").discontinued, false);
  logs = s.peekValue("activityLogs");
  assert.equal(logs[0].action, "PRODUCT_REACTIVATE");
  // Repeating the same state does not add a log entry
  const before = s.peekValue("activityLogs").length;
  await call(h(s), { action: "productSetDiscontinued", productId: "p1", discontinued: false }, { token: sa });
  assert.equal(s.peekValue("activityLogs").length, before);
});

test("S7-2. Other employees cannot discontinue, and generic saves cannot change the discontinued state", async () => {
  const s = seed();
  const emp = await loginToken(h(s), "orders-pass-123");
  assert.equal((await call(h(s), { action: "productSetDiscontinued", productId: "p1", discontinued: true }, { token: emp })).status, 403);
  assert.equal(prod(s, "p1").discontinued, undefined);
  const pm = await loginToken(h(s), "product-pass-1");
  const list = s.peekValue("products").map((p: any) => ({ ...p, discontinued: p.id === "p2" }));
  assert.equal((await call(h(s), { key: "products", value: list }, { token: pm })).status, 200);
  assert.notEqual(prod(s, "p2").discontinued, true);
});

test("S7-3. Discontinued products cannot be ordered but stay publicly readable (URL stays live)", async () => {
  const s = seed();
  const sa = await loginToken(h(s), "super-admin-pass");
  await call(h(s), { action: "productSetDiscontinued", productId: "p1", discontinued: true }, { token: sa });
  const r = await call(h(s), orderBody("p1"));
  assert.equal(r.status, 409);
  assert.equal(r.json.code, "PRODUCT_UNAVAILABLE");
  const pub = await get(h(s));
  const p1 = pub.json.data.products.value.find((p: any) => p.id === "p1");
  assert.equal(p1.discontinued, true, "the storefront needs it to show the notice on the product URL");
});

test("S7-4. A pending order placed before discontinuation can still be accepted", async () => {
  const s = seed();
  const placed = await call(h(s), orderBody("p1"));
  assert.equal(placed.status, 201);
  const sa = await loginToken(h(s), "super-admin-pass");
  await call(h(s), { action: "productSetDiscontinued", productId: "p1", discontinued: true }, { token: sa });
  const acc = await call(h(s), { action: "orderStatus", orderId: placed.json.order.id, status: "confirmed" }, { token: sa });
  assert.equal(acc.status, 200);
  assert.equal(prod(s, "p1").stock, 4);
});

test("S7-5. The audit trail is append-only for everyone", async () => {
  const s = seed();
  const sa = await loginToken(h(s), "super-admin-pass");
  const wipe = await call(h(s), { key: "activityLogs", value: [{ id: "log-new", action: "LOGIN", details: "new", timestamp: "2026-12-01T00:00:00.000Z" }] }, { token: sa });
  assert.equal(wipe.status, 200);
  const ids = s.peekValue("activityLogs").map((l: any) => l.id);
  assert.deepEqual(ids, ["log-new", "log-old"]);
});
