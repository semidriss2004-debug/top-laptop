import assert from "node:assert/strict";
import test from "node:test";
import { createStoreDataHandler } from "../netlify/functions/store-data.mts";
import { purgeRecycleBin, RECYCLE_BIN_KEY, RECYCLE_RETENTION_MS } from "../netlify/lib/recycleBin.mts";
import { CasMemStore, call, employee, env, get, loginToken, setupTestEnv } from "./helpers/testkit.mts";

const o = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  customerName: `Customer ${id}`,
  status: "new",
  items: [{ productId: "p1", quantity: 1 }],
  statusHistory: [],
  stockDeduction: { status: "pending", cycle: 0 },
  createdAt: "2026-12-01T00:00:00.000Z",
  ...extra,
});

function seed(now = Date.now()) {
  return new CasMemStore({
    products: env([{ id: "p1", name: "P", priceDZD: 1, stock: 5, status: "available" }]),
    orders: env([
      o("TL-PEND01"),
      o("TL-DEDU01", { status: "confirmed", stockDeduction: { status: "deducted", cycle: 0 } }),
      o("TL-CANC01", { status: "cancelled", stockDeduction: { status: "restored", cycle: 0 } }),
      o("TL-LEGACY", { stockDeduction: undefined, status: "delivered" }),
    ]),
    employees: env([
      employee("emp-sa", "SUPER_ADMIN", "super-admin-pass"),
      employee("emp-orders", "MANAGER", "orders-pass-123", ["manage_orders", "manage_employees", "manage_delivery"]),
    ]),
  });
}
const h = (s: CasMemStore, now?: () => number) =>
  createStoreDataHandler({ store: s as any, rateLimitStore: new CasMemStore() as any, ...(now ? { now } : {}) });
const ids = (s: CasMemStore) => s.peekValue("orders").map((x: any) => x.id);
const binIds = (s: CasMemStore) => (s.peekValue(RECYCLE_BIN_KEY) || []).map((e: any) => e.order.id);

test.beforeEach(setupTestEnv);

test("S6-1. Super Admin deletes into the Recycle Bin and can restore the order unchanged", async () => {
  const s = seed();
  const sa = await loginToken(h(s), "super-admin-pass");
  const original = s.peekValue("orders").find((x: any) => x.id === "TL-PEND01");
  const del = await call(h(s), { action: "orderDelete", orderId: "TL-PEND01" }, { token: sa });
  assert.equal(del.status, 200, JSON.stringify(del.json));
  assert.ok(!ids(s).includes("TL-PEND01"));
  assert.deepEqual(binIds(s), ["TL-PEND01"]);
  const entry = s.peekValue(RECYCLE_BIN_KEY)[0];
  const days = (Date.parse(entry.purgeAfter) - Date.parse(entry.deletedAt)) / 86400000;
  assert.equal(days, 20);
  assert.equal(entry.deletedBy, "Test emp-sa");

  const res = await call(h(s), { action: "recycleBinRestore", orderId: "TL-PEND01" }, { token: sa });
  assert.equal(res.status, 200);
  assert.deepEqual(s.peekValue("orders").find((x: any) => x.id === "TL-PEND01"), original);
  assert.deepEqual(binIds(s), []);
});

test("S6-2. Orders with deducted stock must be cancelled first (legacy orders included)", async () => {
  const s = seed();
  const sa = await loginToken(h(s), "super-admin-pass");
  for (const id of ["TL-DEDU01", "TL-LEGACY"]) {
    const r = await call(h(s), { action: "orderDelete", orderId: id }, { token: sa });
    assert.equal(r.status, 409);
    assert.equal(r.json.code, "CANCEL_FIRST");
    assert.ok(ids(s).includes(id));
  }
  assert.equal((await call(h(s), { action: "orderDelete", orderId: "TL-CANC01" }, { token: sa })).status, 200);
  // Cancel (restores stock) then delete works
  assert.equal((await call(h(s), { action: "orderStatus", orderId: "TL-DEDU01", status: "cancelled" }, { token: sa })).status, 200);
  assert.equal((await call(h(s), { action: "orderDelete", orderId: "TL-DEDU01" }, { token: sa })).status, 200);
  assert.deepEqual(binIds(s).sort(), ["TL-CANC01", "TL-DEDU01"]);
});

test("S6-3. Ordinary employees cannot delete, view, restore or purge — even with order permissions", async () => {
  const s = seed();
  const sa = await loginToken(h(s), "super-admin-pass");
  await call(h(s), { action: "orderDelete", orderId: "TL-CANC01" }, { token: sa });
  const emp = await loginToken(h(s), "orders-pass-123");
  for (const action of ["orderDelete", "recycleBinList", "recycleBinRestore", "recycleBinPurge"]) {
    const r = await call(h(s), { action, orderId: action === "orderDelete" ? "TL-PEND01" : "TL-CANC01" }, { token: emp });
    assert.equal(r.status, 403, action);
  }
  assert.ok(ids(s).includes("TL-PEND01"));
  assert.deepEqual(binIds(s), ["TL-CANC01"]);
  // Generic writes cannot delete orders either, and the bin is not a readable key
  const stale = s.peekValue("orders").filter((x: any) => x.id !== "TL-PEND01");
  await call(h(s), { key: "orders", value: stale }, { token: emp });
  assert.ok(ids(s).includes("TL-PEND01"));
  assert.equal((await call(h(s), { key: RECYCLE_BIN_KEY, value: [] }, { token: sa })).status, 400);
  const read = await get(h(s), "", sa);
  assert.equal(read.json.data[RECYCLE_BIN_KEY], undefined);
});

test("S6-4. Entries older than 20 days are purged automatically; younger ones are kept", async () => {
  const s = seed();
  const sa = await loginToken(h(s), "super-admin-pass");
  await call(h(s), { action: "orderDelete", orderId: "TL-PEND01" }, { token: sa });
  await call(h(s), { action: "orderDelete", orderId: "TL-CANC01" }, { token: sa });
  // Age one entry past the retention window
  const raw = s.peek(RECYCLE_BIN_KEY);
  raw.value = raw.value.map((e: any) =>
    e.order.id === "TL-CANC01" ? { ...e, purgeAfter: new Date(Date.now() - 1000).toISOString() } : e
  );
  await s.setJSON(RECYCLE_BIN_KEY, raw);
  assert.equal(await purgeRecycleBin(s as any, Date.now()), 1);
  assert.deepEqual(binIds(s), ["TL-PEND01"]);
  assert.equal(await purgeRecycleBin(s as any, Date.now()), 0, "idempotent");
  // 20 days later everything is gone
  assert.equal(await purgeRecycleBin(s as any, Date.now() + RECYCLE_RETENTION_MS + 1000), 1);
  assert.deepEqual(binIds(s), []);
  // An expired order can no longer be restored
  const r = await call(h(s), { action: "recycleBinRestore", orderId: "TL-PEND01" }, { token: sa });
  assert.equal(r.status, 404);
});

test("S6-5. Permanent delete by Super Admin; deleting twice is safe", async () => {
  const s = seed();
  const sa = await loginToken(h(s), "super-admin-pass");
  assert.equal((await call(h(s), { action: "orderDelete", orderId: "TL-PEND01" }, { token: sa })).status, 200);
  assert.equal((await call(h(s), { action: "orderDelete", orderId: "TL-PEND01" }, { token: sa })).status, 200);
  assert.deepEqual(binIds(s), ["TL-PEND01"]);
  const p = await call(h(s), { action: "recycleBinPurge", orderId: "TL-PEND01" }, { token: sa });
  assert.equal(p.status, 200);
  assert.equal(p.json.purged, 1);
  assert.deepEqual(binIds(s), []);
  assert.ok(!ids(s).includes("TL-PEND01"));
});

test("S6-6. Accepting an order while it is being deleted never loses it or its stock", async () => {
  const s = seed();
  const sa = await loginToken(h(s), "super-admin-pass");
  const [del, acc] = await Promise.all([
    call(h(s), { action: "orderDelete", orderId: "TL-PEND01" }, { token: sa }),
    call(h(s), { action: "orderStatus", orderId: "TL-PEND01", status: "confirmed" }, { token: sa }),
  ]);
  const inOrders = ids(s).includes("TL-PEND01");
  const inBin = binIds(s).includes("TL-PEND01");
  assert.ok(inOrders || inBin, "never lost");
  if (acc.status === 200 && inOrders) {
    assert.equal(s.peekValue("orders").find((x: any) => x.id === "TL-PEND01").stockDeduction.status, "deducted");
    assert.ok(!inBin, "an accepted order is not left in the bin");
    assert.equal(del.status, 409);
  }
  if (inBin) assert.ok(!inOrders);
});
