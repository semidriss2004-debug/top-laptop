// Phase 1 regression tests: backups are real, checked, private and restorable.
// Everything runs on in-memory stores with invented data.
import test from "node:test";
import assert from "node:assert/strict";
import { createStoreDataHandler } from "../netlify/functions/store-data.mts";
import { createBackup, listBackups, openBackup, restoreBackup, RETENTION } from "../netlify/lib/backups.mts";
import { config as dailyConfig } from "../netlify/functions/daily-backup.mts";
import { CasMemStore, call, employee, env, get, loginToken, setupTestEnv } from "./helpers/testkit.mts";

setupTestEnv();
const KEY = "unit-test-backup-key-0123456789-abcdef";
const T0 = Date.parse("2027-01-01T00:00:00.000Z");
const DAY = 86_400_000;

const product = (id: string, extra = {}) => ({ id, sku: id, name: `Produit ${id}`, category: "accessories", priceDZD: 1000, purchasePriceDZD: 600, stock: 5, status: "available", ...extra });
const order = (id: string, extra = {}) => ({
  id, customerName: "Client Test", customerPhone: "0555000000", items: [{ productId: "p1", name: "Produit p1", priceDZD: 1000, quantity: 1 }],
  totalDZD: 1500, paymentStatus: "pending", status: "new", statusHistory: [], createdAt: "2026-02-01T00:00:00.000Z", ...extra,
});
const seed = () =>
  new CasMemStore({
    products: { updatedAt: 1, value: [product("p1"), product("p2")], stockOps: ["adjust:x"] },
    orders: env([order("TL-AAAAAA"), order("TL-BBBBBB")]),
    customers: env([{ id: "c1", companyName: "Client 1" }, { id: "c2", companyName: "Client 2" }]),
    commercialDocuments: env([{ id: "doc-1", type: "facture", number: "FAC-1", year: 2026, sequenceNumber: 1, status: "issued", totalDZD: 1000 }]),
    documentSettings: env({ companyName: "Boutique Test", counters: { facture_2026: 1 } }),
    settings: env({ storeName: "Boutique Test" }),
    employees: env([
      employee("sa", "SUPER_ADMIN", "super-admin-pass"),
      employee("bk", "MANAGER", "backup-manager-1", ["manage_backups"]),
      employee("cash", "CASHIER", "cashier-pass-1", ["issue_receipt"]),
    ]),
  });
const make = (s: CasMemStore, b: CasMemStore, now = T0, kind: "auto" | "manual" = "manual") =>
  createBackup(s as any, b as any, { kind, createdBy: "Test", environment: "production", now });
async function made(s: CasMemStore, b: CasMemStore) {
  const r = await make(s, b);
  assert.ok(r.ok);
  return r.manifest;
}
const change = (s: CasMemStore, key: string, f: (v: any) => any) => s.setJSON(key, { ...s.peek(key), value: f(s.peekValue(key)) });

test("P1-K1. A backup copies every record with its date, counts and hashes, and is listed", async () => {
  const s = seed();
  const b = new CasMemStore();
  const m = await made(s, b);
  assert.equal(m.createdAt, "2027-01-01T00:00:00.000Z");
  assert.equal(m.encrypted, false);
  assert.equal(m.consistent, true);
  assert.equal(m.keys.orders.count, 2);
  const opened = await openBackup(b as any, m.id);
  assert.ok(opened.ok);
  assert.deepEqual(opened.data.orders, s.peek("orders"));
  assert.deepEqual((await listBackups(b as any)).map((x) => x.id), [m.id]);
  assert.equal((await make(new CasMemStore(), b)).ok, false, "an empty store is not a backup");
});

test("P1-K2. A damaged or altered backup is detected and never restored", async () => {
  const s = seed();
  const b = new CasMemStore();
  const m = await made(s, b);
  const key = `snapshots/${m.id}`;
  const snap = b.peek(key);
  await b.setJSON(key, { ...snap, payload: snap.payload.replace("1500", "9500") });
  const r = await openBackup(b as any, m.id);
  assert.ok(!r.ok && r.code === "BACKUP_CORRUPT");
  const handler = createStoreDataHandler({ store: s as any, rateLimitStore: new CasMemStore() as any, backupStore: b as any });
  const t = await loginToken(handler, "super-admin-pass");
  const before = JSON.stringify(s.peek("orders"));
  const res = await call(handler, { action: "backupRestore", id: m.id, mode: "overwrite", confirm: "RESTORE" }, { token: t });
  assert.equal(res.status, 409);
  assert.equal(JSON.stringify(s.peek("orders")), before);
});

test("P1-K3. Encryption is real when a key is set, and never claimed otherwise", async () => {
  const s = seed();
  const b = new CasMemStore();
  try {
    process.env.BACKUP_ENCRYPTION_KEY = KEY;
    const m = await made(s, b);
    assert.equal(m.encrypted, true);
    assert.doesNotMatch(JSON.stringify(b.peek(`snapshots/${m.id}`)), /Client Test|0555000000|passcodeHash/);
    assert.ok((await openBackup(b as any, m.id)).ok);
    process.env.BACKUP_ENCRYPTION_KEY = KEY + "-other";
    const wrong = await openBackup(b as any, m.id);
    assert.ok(!wrong.ok && wrong.code === "BACKUP_CORRUPT");
    delete process.env.BACKUP_ENCRYPTION_KEY;
    const none = await openBackup(b as any, m.id);
    assert.ok(!none.ok && none.code === "BACKUP_KEY_MISSING");
    process.env.BACKUP_ENCRYPTION_KEY = "short";
    const short = await make(s, b);
    assert.ok(!short.ok && short.code === "BACKUP_KEY_INVALID");
  } finally {
    delete process.env.BACKUP_ENCRYPTION_KEY;
  }
});

test("P1-K4. The daily run is scheduled, and old copies are removed by kind only past the limit", async () => {
  assert.equal(dailyConfig.schedule, "@daily");
  const s = seed();
  const b = new CasMemStore();
  const manual = await made(s, b);
  for (let d = 1; d <= RETENTION.auto + 2; d++) assert.ok((await make(s, b, T0 + d * DAY, "auto")).ok);
  const all = await listBackups(b as any);
  assert.equal(all.filter((m) => m.kind === "auto").length, RETENTION.auto);
  assert.equal(all[0].createdAt, new Date(T0 + (RETENTION.auto + 2) * DAY).toISOString());
  assert.ok(all.some((m) => m.id === manual.id));
  assert.equal(b.keys().filter((k) => k.startsWith("snapshots/")).length, all.length);
});

test("P1-K5. Restoring what is missing brings back deleted records and changes nothing else", async () => {
  const s = seed();
  const b = new CasMemStore();
  const m = await made(s, b);
  await change(s, "products", () => [product("p2", { priceDZD: 7777, rev: 3 })]);
  await change(s, "customers", (v) => [v[1], { id: "c9", companyName: "Nouveau" }]);
  await change(s, "commercialDocuments", () => []);
  const opened = await openBackup(b as any, m.id);
  assert.ok(opened.ok);
  const dry = await restoreBackup(s as any, { data: opened.data, mode: "missing", dryRun: true, now: T0 });
  assert.ok(dry.ok);
  assert.equal(dry.report.products.added, 1);
  assert.equal(s.peekValue("products").length, 1, "a preview writes nothing");

  const res = await restoreBackup(s as any, { data: opened.data, mode: "missing", now: T0 });
  assert.ok(res.ok);
  const products = Object.fromEntries(s.peekValue("products").map((p: any) => [p.id, p]));
  assert.equal(products.p1.priceDZD, 1000);
  assert.ok(products.p1.rev >= 1, "an old tab cannot save over the restored product");
  assert.equal(products.p2.priceDZD, 7777, "a newer record is left alone");
  assert.deepEqual(s.peek("products").stockOps, ["adjust:x"], "the stock ledger is kept");
  assert.deepEqual(s.peekValue("customers").map((c: any) => c.id).sort(), ["c1", "c2", "c9"]);
  assert.equal(s.peekValue("commercialDocuments")[0].number, "FAC-1");
  const again = await restoreBackup(s as any, { data: opened.data, mode: "missing", now: T0 });
  assert.ok(again.ok && Object.values(again.report).every((r) => r.added + r.overwritten === 0), "running it twice adds nothing");
});

test("P1-K6. Going back to old records keeps live stock, current orders, documents and counters", async () => {
  const s = seed();
  const b = new CasMemStore();
  const m = await made(s, b);
  await change(s, "products", (v) => [{ ...v[0], priceDZD: 5, stock: 2, rev: 4 }, v[1]]);
  await change(s, "orders", (v) => [{ ...v[0], status: "delivered" }, v[1], order("TL-CCCCCC")]);
  await change(s, "commercialDocuments", (v) => [{ ...v[0], status: "cancelled" }]);
  await change(s, "documentSettings", () => ({ companyName: "Changé", counters: { facture_2026: 9 } }));
  const opened = await openBackup(b as any, m.id);
  assert.ok(opened.ok);
  const res = await restoreBackup(s as any, { data: opened.data, mode: "overwrite", now: T0 });
  assert.ok(res.ok);
  const p1 = s.peekValue("products").find((p: any) => p.id === "p1");
  assert.deepEqual([p1.priceDZD, p1.stock, p1.rev], [1000, 2, 5]);
  assert.equal(s.peekValue("orders").length, 3);
  assert.equal(s.peekValue("orders").find((o: any) => o.id === "TL-AAAAAA").status, "delivered");
  assert.equal(s.peekValue("commercialDocuments")[0].status, "cancelled");
  assert.equal(s.peekValue("documentSettings").companyName, "Boutique Test");
  assert.equal(s.peekValue("documentSettings").counters.facture_2026, 9);
});

test("P1-K7. Orders deleted on the server come back: from the recycle bin first, and with correct stock state", async () => {
  const s = seed();
  await change(s, "orders", (v) => [v[0], { ...v[1], status: "confirmed", stockDeduction: { status: "deducted", cycle: 0 } }]);
  const b = new CasMemStore();
  const m = await made(s, b);
  await s.setJSON("ordersRecycleBin", env([{ order: order("TL-AAAAAA", { notes: "version récente" }), deletedAt: "2027-01-01T01:00:00.000Z", deletedBy: "Test" }]));
  await s.setJSON("products", { ...s.peek("products"), stockOps: ["deduct:TL-BBBBBB:0", "restore:TL-BBBBBB:0"] });
  await change(s, "orders", () => []);
  const opened = await openBackup(b as any, m.id);
  assert.ok(opened.ok);
  const res = await restoreBackup(s as any, { data: opened.data, mode: "missing", now: T0 });
  assert.ok(res.ok);
  const orders = Object.fromEntries(s.peekValue("orders").map((o: any) => [o.id, o]));
  assert.equal(orders["TL-AAAAAA"].notes, "version récente");
  assert.equal(s.peekValue("ordersRecycleBin").length, 0, "it is no longer in the bin");
  assert.equal(orders["TL-BBBBBB"].status, "cancelled", "its stock had already gone back");
  assert.equal(orders["TL-BBBBBB"].stockDeduction.status, "restored");
});

test("P1-K8. A restore that could not be completed says so, and can be run again", async () => {
  const s = seed();
  const b = new CasMemStore();
  const m = await made(s, b);
  await change(s, "products", () => []);
  await change(s, "customers", () => []);
  const handler = createStoreDataHandler({ store: s as any, rateLimitStore: new CasMemStore() as any, backupStore: b as any });
  const t = await loginToken(handler, "super-admin-pass");
  const real = s.setJSON.bind(s);
  s.setJSON = async (key: string, ...rest: [unknown, any?]) => {
    if (key === "customers") throw new Error("storage down");
    return real(key, ...rest);
  };
  const body = { action: "backupRestore", id: m.id, mode: "missing", confirm: "RESTORE" };
  const failed = await call(handler, body, { token: t });
  assert.equal(failed.status, 500);
  assert.equal(failed.json.ok, false);
  assert.equal(failed.json.code, "RESTORE_INCOMPLETE");
  assert.deepEqual(failed.json.failedKeys, ["customers"]);
  s.setJSON = real;
  const again = await call(handler, body, { token: t });
  assert.equal(again.status, 200);
  assert.equal(s.peekValue("customers").length, 2);
  assert.equal(s.peekValue("products").length, 2);
});

test("P1-K9. A restore first keeps a copy of the current state; without it nothing is restored", async () => {
  const s = seed();
  const b = new CasMemStore();
  const m = await made(s, b);
  await change(s, "customers", () => []);
  const handler = createStoreDataHandler({ store: s as any, rateLimitStore: new CasMemStore() as any, backupStore: b as any });
  const t = await loginToken(handler, "super-admin-pass");
  assert.equal((await call(handler, { action: "backupRestore", id: m.id, mode: "missing" }, { token: t })).status, 400, "needs the confirmation");
  const real = b.setJSON.bind(b);
  b.setJSON = async () => { throw new Error("backup storage down"); };
  const blocked = await call(handler, { action: "backupRestore", id: m.id, mode: "missing", confirm: "RESTORE" }, { token: t });
  assert.ok(blocked.status >= 500);
  assert.equal(s.peekValue("customers").length, 0);
  b.setJSON = real;
  const ok = await call(handler, { action: "backupRestore", id: m.id, mode: "missing", confirm: "RESTORE" }, { token: t });
  assert.equal(ok.status, 200);
  assert.match(ok.json.safetyBackupId, /^pre-restore-/);
});

test("P1-K10. Backups are closed to visitors and to staff without the permission; only a Super Admin downloads or restores", async () => {
  const s = seed();
  const b = new CasMemStore();
  const m = await made(s, b);
  const handler = createStoreDataHandler({ store: s as any, rateLimitStore: new CasMemStore() as any, backupStore: b as any });
  const tokens: Record<string, string> = {
    visitor: "",
    cash: await loginToken(handler, "cashier-pass-1"),
    bk: await loginToken(handler, "backup-manager-1"),
    sa: await loginToken(handler, "super-admin-pass"),
  };
  const status = async (who: string, body: Record<string, unknown>) => (await call(handler, body, { token: tokens[who] || undefined })).status;
  const before = s.keys().filter((k) => k !== "activityLogs").map((k) => JSON.stringify(s.peek(k))).join();
  for (const action of ["backupList", "backupCreate", "backupVerify", "backupDownload", "backupRestore"]) {
    const body = { action, id: m.id, mode: "overwrite", confirm: "RESTORE" };
    assert.ok([401, 403].includes(await status("visitor", body)), `visitor ${action}`);
    assert.equal(await status("cash", body), 403, `cashier ${action}`);
    const mayManage = action !== "backupDownload" && action !== "backupRestore";
    assert.equal(await status("bk", body), mayManage ? 200 : 403, `manager ${action}`);
  }
  assert.equal(s.keys().filter((k) => k !== "activityLogs").map((k) => JSON.stringify(s.peek(k))).join(), before);
  const file = await call(handler, { action: "backupDownload", id: m.id }, { token: tokens.sa });
  assert.equal(file.status, 200);
  assert.doesNotMatch(JSON.stringify(file.json), /passcodeHash|pbkdf2/i);
  const pub = await get(handler);
  assert.doesNotMatch(JSON.stringify(pub.json), /backup/i);
});

test("P1-K11. A downloaded file restores records but never creates or changes accounts", async () => {
  const s = seed();
  const b = new CasMemStore();
  const m = await made(s, b);
  const handler = createStoreDataHandler({ store: s as any, rateLimitStore: new CasMemStore() as any, backupStore: b as any });
  const t = await loginToken(handler, "super-admin-pass");
  const { file } = (await call(handler, { action: "backupDownload", id: m.id }, { token: t })).json;
  file.data.employees.value.push({ id: "evil", name: "X", email: "x@x", role: "SUPER_ADMIN", isActive: true, passcode: "intrus-2027" });
  await change(s, "customers", () => []);
  const staff = JSON.stringify(s.peek("employees"));
  const ok = await call(handler, { action: "backupRestore", file, mode: "overwrite", confirm: "RESTORE" }, { token: t });
  assert.equal(ok.status, 200, JSON.stringify(ok.json).slice(0, 300));
  assert.equal(s.peekValue("customers").length, 2);
  assert.equal(JSON.stringify(s.peek("employees")), staff);
  // The format exported by the earlier admin page is accepted too.
  await change(s, "customers", () => []);
  const old = { timestamp: "x", products: [product("p1")], orders: [], settings: { storeName: "B" }, customers: [{ id: "c1", companyName: "Client 1" }] };
  assert.equal((await call(handler, { action: "backupRestore", file: old, mode: "missing", confirm: "RESTORE" }, { token: t })).status, 200);
  assert.equal(s.peekValue("customers").length, 1);
  for (const bad of [{}, { products: "x", orders: [] }, "texte", { products: [1], orders: [] }]) {
    assert.equal((await call(handler, { action: "backupRestore", file: bad, mode: "missing", confirm: "RESTORE" }, { token: t })).status, 400);
  }
});
