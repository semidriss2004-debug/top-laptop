import assert from "node:assert/strict";
import test from "node:test";
import { createStoreDataHandler } from "../netlify/functions/store-data.mts";
import { CasMemStore, call, employee, env, loginToken, setupTestEnv } from "./helpers/testkit.mts";

const companies = [{ id: "y", name: "Y", isActive: true, wilayaPricing: { "16": { homePriceDZD: 600, stopDeskPriceDZD: 400, isSupported: true } } }];
const wilayas = [{ code: 16, nameFr: "Alger", nameAr: "x", isActive: true }];
const baseProducts = () => [
  { id: "p1", name: "Laptop", priceDZD: 1000, purchasePriceDZD: 600, stock: 5, status: "available" },
  { id: "last", name: "Last unit", priceDZD: 1000, stock: 1, status: "available" },
  { id: "zero", name: "Zero", priceDZD: 1000, stock: 0, status: "available" },
  {
    id: "dig", name: "Antivirus", priceDZD: 1000, stock: 2, status: "available", isDigital: true,
    digitalDetails: { licenseKeys: [{ id: "k1", key: "SECRET-1", isUsed: false }] },
  },
];

function seed(extra: Record<string, unknown> = {}) {
  return new CasMemStore({
    products: env(baseProducts()),
    deliveryCompanies: env(companies),
    wilayas: env(wilayas),
    employees: env([
      employee("emp-sa", "SUPER_ADMIN", "super-admin-pass"),
      employee("emp-orders", "SALES_AGENT", "orders-pass-123", ["manage_orders"]),
      employee("emp-del", "DELIVERY_MANAGER", "delivery-pass-1", ["manage_delivery"]),
      employee("emp-none", "SALES_AGENT", "nothing-pass-1", ["view_documents"]),
      employee("emp-inv", "SALES_AGENT", "inventory-pass-1", ["manage_inventory"]),
    ]),
    ...extra,
  });
}
const h = (s: CasMemStore) => createStoreDataHandler({ store: s as any, rateLimitStore: new CasMemStore() as any });
let n = 0;
const orderBody = (productId: string, qty: number, extra: Record<string, unknown> = {}) => ({
  action: "placeOrder",
  idempotencyKey: `idem-stage4-${String(++n).padStart(6, "0")}`,
  order: {
    customerName: "C", customerPhone: "0555123456", wilaya: { code: 16 }, commune: { nameFr: "A" }, address: "x",
    deliveryCompanyId: "y", deliveryMethod: "home", items: [{ productId, quantity: qty, priceDZD: 1000 }],
    deliveryFeeDZD: 600, totalDZD: qty * 1000 + 600,
  },
  ...extra,
});
const stockOf = (s: CasMemStore, id: string) => s.peekValue("products").find((p: any) => p.id === id).stock;
const orderOf = (s: CasMemStore, id: string) => s.peekValue("orders").find((o: any) => o.id === id);

async function place(s: CasMemStore, productId: string, qty: number) {
  const r = await call(h(s), orderBody(productId, qty));
  assert.equal(r.status, 201, JSON.stringify(r.json));
  return r.json.order.id as string;
}
const setStatus = (s: CasMemStore, token: string, orderId: string, status: string) =>
  call(h(s), { action: "orderStatus", orderId, status }, { token });

test.beforeEach(setupTestEnv);

test("S4-1. New orders stay pending; acceptance deducts stock once and records the movement", async () => {
  const s = seed();
  const id = await place(s, "p1", 2);
  assert.equal(stockOf(s, "p1"), 5);
  assert.equal(orderOf(s, id).status, "new");
  const token = await loginToken(h(s), "orders-pass-123");
  const r = await setStatus(s, token, id, "confirmed");
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(stockOf(s, "p1"), 3);
  assert.equal(orderOf(s, id).status, "confirmed");
  assert.equal(orderOf(s, id).stockDeduction.status, "deducted");
  const moves = s.peekValue("inventoryMovements");
  assert.equal(moves.length, 1);
  assert.equal(moves[0].quantityChange, -2);
  assert.equal(moves[0].orderId, id);

  // Later delivery steps, repeats and retries never deduct again
  for (const st of ["confirmed", "preparing", "shipped", "confirmed", "delivered"]) {
    const x = await setStatus(s, token, id, st);
    assert.equal(x.status, 200, st);
  }
  assert.equal(stockOf(s, "p1"), 3);
  assert.equal(s.peekValue("inventoryMovements").length, 1);
});

test("S4-2. Insufficient stock: the order is not accepted and nothing is deducted (zero stock included)", async () => {
  const s = seed();
  const big = await place(s, "p1", 9);
  const zero = await place(s, "zero", 1);
  const token = await loginToken(h(s), "super-admin-pass");
  for (const id of [big, zero]) {
    const r = await setStatus(s, token, id, "confirmed");
    assert.equal(r.status, 409);
    assert.equal(r.json.code, "INSUFFICIENT_STOCK");
    assert.ok(r.json.shortages.length === 1);
    assert.equal(orderOf(s, id).status, "new");
    assert.equal(orderOf(s, id).stockDeduction.status, "pending");
  }
  assert.equal(stockOf(s, "p1"), 5);
  assert.equal(stockOf(s, "zero"), 0);
  assert.equal(s.peek("inventoryMovements"), null);
});

test("S4-3. Two orders racing for the last unit: exactly one is accepted, stock never negative", async () => {
  const s = seed();
  const a = await place(s, "last", 1);
  const b = await place(s, "last", 1);
  const token = await loginToken(h(s), "super-admin-pass");
  const [ra, rb] = await Promise.all([setStatus(s, token, a, "confirmed"), setStatus(s, token, b, "confirmed")]);
  const statuses = [ra.status, rb.status].sort();
  assert.deepEqual(statuses, [200, 409]);
  assert.equal(stockOf(s, "last"), 0);
  assert.equal(s.peekValue("orders").filter((o: any) => o.status === "confirmed").length, 1);
});

test("S4-4. Ten concurrent accepts of the same order deduct exactly once", async () => {
  const s = seed();
  const id = await place(s, "p1", 2);
  const token = await loginToken(h(s), "orders-pass-123");
  const results = await Promise.all(Array.from({ length: 10 }, () => setStatus(s, token, id, "confirmed")));
  assert.ok(results.some((r) => r.status === 200));
  assert.ok(results.every((r) => r.status === 200 || r.json.code === "IN_PROGRESS"), JSON.stringify(results.map((r) => r.json.code)));
  assert.equal(stockOf(s, "p1"), 3);
  assert.equal(s.peekValue("inventoryMovements").length, 1);
});

test("S4-5. Cancel restores once; reopen and re-accept deducts again in a new cycle", async () => {
  const s = seed();
  const id = await place(s, "p1", 2);
  const token = await loginToken(h(s), "orders-pass-123");
  await setStatus(s, token, id, "confirmed");
  assert.equal(stockOf(s, "p1"), 3);
  assert.equal((await setStatus(s, token, id, "cancelled")).status, 200);
  assert.equal(stockOf(s, "p1"), 5);
  assert.equal((await setStatus(s, token, id, "cancelled")).status, 200);
  assert.equal(stockOf(s, "p1"), 5, "second cancel does not restore again");
  assert.equal((await setStatus(s, token, id, "new")).status, 200);
  assert.deepEqual(
    { status: orderOf(s, id).stockDeduction.status, cycle: orderOf(s, id).stockDeduction.cycle },
    { status: "pending", cycle: 1 }
  );
  assert.equal(stockOf(s, "p1"), 5);
  assert.equal((await setStatus(s, token, id, "confirmed")).status, 200);
  assert.equal(stockOf(s, "p1"), 3);
  assert.equal(s.peekValue("inventoryMovements").length, 3);
});

test("S4-6. A cancelled pending order never touches stock", async () => {
  const s = seed();
  const id = await place(s, "p1", 2);
  const token = await loginToken(h(s), "orders-pass-123");
  assert.equal((await setStatus(s, token, id, "cancelled")).status, 200);
  assert.equal(stockOf(s, "p1"), 5);
  assert.equal(orderOf(s, id).stockDeduction.status, "pending");
});

test("S4-7. Legacy orders (deducted at submission) are never deducted again; cancelling restores once", async () => {
  const legacy = { id: "TL-0001", status: "new", items: [{ productId: "p1", quantity: 2 }], statusHistory: [] };
  const legacyCancelled = { id: "TL-0002", status: "cancelled", items: [{ productId: "p1", quantity: 1 }], statusHistory: [] };
  const s = seed({ orders: env([legacy, legacyCancelled]) });
  const token = await loginToken(h(s), "orders-pass-123");
  assert.equal((await setStatus(s, token, "TL-0001", "confirmed")).status, 200);
  assert.equal(stockOf(s, "p1"), 5, "already deducted at submission");
  assert.equal((await setStatus(s, token, "TL-0001", "cancelled")).status, 200);
  assert.equal(stockOf(s, "p1"), 7, "restored once");
  assert.equal((await setStatus(s, token, "TL-0002", "cancelled")).status, 200);
  assert.equal(stockOf(s, "p1"), 7, "already-restored legacy cancellation is not restored again");
});

test("S4-8. Only manage_orders or Super Admin can accept; delivery staff move accepted orders only", async () => {
  const s = seed();
  const id = await place(s, "p1", 1);
  const del = await loginToken(h(s), "delivery-pass-1");
  const none = await loginToken(h(s), "nothing-pass-1");
  assert.equal((await setStatus(s, del, id, "confirmed")).status, 403);
  assert.equal((await setStatus(s, del, id, "shipped")).status, 403);
  assert.equal((await setStatus(s, none, id, "confirmed")).status, 403);
  assert.equal((await call(h(s), { action: "orderStatus", orderId: id, status: "confirmed" })).status, 401);
  assert.equal(stockOf(s, "p1"), 5);
  const sa = await loginToken(h(s), "super-admin-pass");
  assert.equal((await setStatus(s, sa, id, "confirmed")).status, 200);
  assert.equal((await setStatus(s, del, id, "shipped")).status, 200);
  assert.equal((await setStatus(s, del, id, "cancelled")).status, 403);
  assert.equal(stockOf(s, "p1"), 4);
});

test("S4-9. Recovery: a crash after deducting (ledger written, order still locked) never deducts twice", async () => {
  const stale = Date.now() - 10 * 60_000;
  const order = {
    id: "TL-CRASH1", status: "new", items: [{ productId: "p1", quantity: 2 }], statusHistory: [],
    stockDeduction: { status: "deducting", cycle: 0, lockedAt: stale },
  };
  const products = baseProducts().map((p) => (p.id === "p1" ? { ...p, stock: 3 } : p)); // already deducted
  const s = new CasMemStore({
    products: { updatedAt: 1, value: products, stockOps: ["deduct:TL-CRASH1:0"] },
    orders: env([order]),
    employees: env([employee("emp-sa", "SUPER_ADMIN", "super-admin-pass")]),
  });
  const token = await loginToken(h(s), "super-admin-pass");
  const r = await setStatus(s, token, "TL-CRASH1", "confirmed");
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(stockOf(s, "p1"), 3);
  assert.equal(orderOf(s, "TL-CRASH1").stockDeduction.status, "deducted");
});

test("S4-10. Generic saves cannot change stock, status or deduction state", async () => {
  const s = seed();
  const id = await place(s, "p1", 1);
  const sa = await loginToken(h(s), "super-admin-pass");
  const products = s.peekValue("products").map((p: any) => ({ ...p, stock: 999 }));
  assert.equal((await call(h(s), { key: "products", value: products }, { token: sa })).status, 200);
  assert.equal(stockOf(s, "p1"), 5);
  const ord = orderOf(s, id);
  const forged = { ...ord, status: "delivered", stockDeduction: { status: "deducted", cycle: 0 }, updatedAt: new Date(Date.now() + 5000).toISOString() };
  assert.equal((await call(h(s), { key: "orders", value: [forged] }, { token: sa })).status, 200);
  assert.equal(orderOf(s, id).status, "new");
  assert.equal(orderOf(s, id).stockDeduction.status, "pending");
  // New products still take the stock they are created with
  const withNew = [...s.peekValue("products"), { id: "new1", name: "New", priceDZD: 1, stock: 7, status: "available" }];
  await call(h(s), { key: "products", value: withNew }, { token: sa });
  assert.equal(stockOf(s, "new1"), 7);
});

test("S4-11. Create and Accept for staff; ignored for the public", async () => {
  const s = seed();
  const staff = await loginToken(h(s), "orders-pass-123");
  const ok = await call(h(s), orderBody("p1", 2, { acceptNow: true }), { token: staff });
  assert.equal(ok.status, 201);
  assert.equal(ok.json.acceptance.accepted, true);
  assert.equal(ok.json.order.status, "confirmed");
  assert.equal(stockOf(s, "p1"), 3);

  const short = await call(h(s), orderBody("zero", 1, { acceptNow: true }), { token: staff });
  assert.equal(short.status, 201, "order is still created");
  assert.equal(short.json.acceptance.accepted, false);
  assert.equal(short.json.acceptance.code, "INSUFFICIENT_STOCK");
  assert.equal(short.json.order.status, "new");

  const pub = await call(h(s), orderBody("p1", 1, { acceptNow: true }));
  assert.equal(pub.status, 201);
  assert.equal(pub.json.order.status, "new");
  assert.equal(stockOf(s, "p1"), 3);
});

test("S4-12. Digital stock is deducted at acceptance; no license key is auto-assigned", async () => {
  const s = seed();
  const id = await place(s, "dig", 1);
  const token = await loginToken(h(s), "orders-pass-123");
  assert.equal((await setStatus(s, token, id, "confirmed")).status, 200);
  assert.equal(stockOf(s, "dig"), 1);
  const keys = s.peekValue("products").find((p: any) => p.id === "dig").digitalDetails.licenseKeys;
  assert.equal(keys[0].isUsed, false);
  assert.equal(orderOf(s, id).items[0].assignedLicenseKey, undefined);
});

test("S4-13. A product discontinued after submission can still be accepted", async () => {
  const s = seed();
  const id = await place(s, "p1", 1);
  const products = s.peekValue("products").map((p: any) => (p.id === "p1" ? { ...p, discontinued: true } : p));
  const raw = s.peek("products");
  await s.setJSON("products", { ...raw, value: products });
  const token = await loginToken(h(s), "orders-pass-123");
  assert.equal((await setStatus(s, token, id, "confirmed")).status, 200);
  assert.equal(stockOf(s, "p1"), 4);
});

test("S4-14. adjustStock is permission-checked and applied once per operation id", async () => {
  const s = seed();
  const inv = await loginToken(h(s), "inventory-pass-1");
  const del = await loginToken(h(s), "delivery-pass-1");
  const body = { action: "adjustStock", opId: "restock-op-000001", productId: "p1", quantityChange: 4, type: "in_restock", reason: "Arrivage" };
  assert.equal((await call(h(s), body, { token: del })).status, 403);
  assert.equal((await call(h(s), body, { token: inv })).status, 200);
  assert.equal((await call(h(s), body, { token: inv })).json.applied, false);
  assert.equal(stockOf(s, "p1"), 9);
  const down = await call(h(s), { ...body, opId: "damage-op-000001", quantityChange: -20, type: "damaged" }, { token: inv });
  assert.equal(down.status, 200);
  assert.equal(stockOf(s, "p1"), 0, "never negative");
});
