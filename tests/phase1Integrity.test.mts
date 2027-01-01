// Phase 1 regression tests: two people working at once never lose each other's work,
// and an old copy can never replace newer records. All data below is invented.
import test from "node:test";
import assert from "node:assert/strict";
import { createStoreDataHandler } from "../netlify/functions/store-data.mts";
import { createCustomersHandler } from "../netlify/functions/customers.mts";
import { BACKEND, CasMemStore, PROD_CTX, call, employee, env, loginToken, setupTestEnv } from "./helpers/testkit.mts";

setupTestEnv();

const product = (id: string) => ({
  id, sku: `SKU-${id}`, name: `Produit ${id}`, brand: "Other", category: "accessories", priceDZD: 1000, purchasePriceDZD: 600,
  stock: 5, minStockAlert: 3, status: "available", condition: "new", images: [], description: { fr: "x", ar: "x" }, createdAt: "2026-01-01T00:00:00.000Z",
});
const customer = (id: string) => ({
  id, companyName: `Client ${id}`, contactPerson: "Test", clientType: "shop", phone: "0550000000", email: "", wilayaCode: 16,
  wilayaNameFr: "16 - Alger", wilayaNameAr: "16", address: "x", nif: "", rc: "", notes: "", createdAt: "2026-01-01T00:00:00.000Z",
});
const price = (n: number) => ({ homePriceDZD: n, stopDeskPriceDZD: n - 100, isSupported: true });
const line = { id: "l1", productName: "Produit p1", quantity: 2, unitPriceDZD: 1000, discountDZD: 0, lineTotalDZD: 1 };
const draft = (id: string, extra = {}) => ({
  id, type: "facture", date: "2026-03-01", customer: { name: "Client Test", phone: "0555000000", address: "x", wilayaCode: 16 }, lines: [line], ...extra,
});

const seed = () =>
  new CasMemStore({
    products: env([product("p1"), product("p2")]),
    customers: env([customer("c1"), customer("c2")]),
    commercialDocuments: env([]),
    orders: env([{ id: "TL-AAAAAA", customerName: "Client Test", customerPhone: "0555000000", items: [], totalDZD: 2000, paymentStatus: "pending", status: "confirmed", statusHistory: [], createdAt: "2026-02-01T00:00:00.000Z" }]),
    documentSettings: env({ companyName: "Boutique Test", prefixes: { bl: "BL", proforma: "PRO", facture: "FAC", receipt: "REC" }, counters: {} }),
    deliveryCompanies: env([{ id: "dc1", name: "Express Test", phone: "1", isActive: true, priority: 1, supportsHomeDelivery: true, supportsStopDesk: true, wilayaPricing: { 16: price(600) } }]),
    employees: env([employee("sa", "SUPER_ADMIN", "super-admin-pass"), employee("sa2", "SUPER_ADMIN", "second-admin-pass")]),
  });
const h = (s: CasMemStore) => createStoreDataHandler({ store: s as any, rateLimitStore: new CasMemStore() as any });
async function two(s: CasMemStore) {
  const handler = h(s);
  const a = await loginToken(handler, "super-admin-pass");
  const b = await loginToken(handler, "second-admin-pass");
  return { as: (body: unknown) => call(handler, body, { token: a }), bs: (body: unknown) => call(handler, body, { token: b }) };
}
async function cust(s: CasMemStore, token: string, method: string, path: string, body?: unknown) {
  const res = await createCustomersHandler({ store: s as any })(
    new Request(`${BACKEND}/.netlify/functions/customers${path}`, {
      method, headers: { Origin: BACKEND, "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: body === undefined ? undefined : JSON.stringify(body),
    }), PROD_CTX);
  return { status: res.status, json: (await res.json()) as any };
}
const byId = (s: CasMemStore, key: string, id: string) => s.peekValue(key).find((r: any) => r.id === id);

test("P1-I1. Products: simultaneous edits of two records are both kept; of one record, exactly one wins", async () => {
  const s = seed();
  const { as, bs } = await two(s);
  const both = await Promise.all([
    as({ action: "productUpdate", id: "p1", expectedRev: 0, changes: { priceDZD: 1100 } }),
    bs({ action: "productUpdate", id: "p2", expectedRev: 0, changes: { priceDZD: 1200 } }),
  ]);
  assert.deepEqual(both.map((r) => r.status), [200, 200]);
  assert.equal(byId(s, "products", "p1").priceDZD, 1100);
  assert.equal(byId(s, "products", "p2").priceDZD, 1200);

  const same = await Promise.all([
    as({ action: "productUpdate", id: "p1", expectedRev: 1, changes: { name: "Nom A" } }),
    bs({ action: "productUpdate", id: "p1", expectedRev: 1, changes: { name: "Nom B" } }),
  ]);
  assert.deepEqual(same.map((r) => r.status).sort(), [200, 409]);
  assert.equal(same.find((r) => r.status === 409)!.json.code, "STALE_RECORD");
  assert.equal(byId(s, "products", "p1").name, same[0].status === 200 ? "Nom A" : "Nom B");
});

test("P1-I2. Products: a stale edit, a stale delete and a stale list are refused and change nothing", async () => {
  const s = seed();
  const { as, bs } = await two(s);
  const oldList = s.peekValue("products");
  assert.equal((await as({ action: "productUpdate", id: "p1", expectedRev: 0, changes: { priceDZD: 1500 } })).status, 200);
  assert.equal((await as({ action: "productCreate", product: product("p3") })).status, 200);
  const before = JSON.stringify(s.peek("products"));
  for (const body of [
    { action: "productUpdate", id: "p1", expectedRev: 0, changes: { priceDZD: 1 } },
    { action: "productUpdate", id: "p1", changes: { priceDZD: 1 } },
    { action: "productDelete", id: "p1", expectedRev: 0 },
    { key: "products", value: oldList.map((p: any) => ({ ...p, priceDZD: 1 })) },
  ]) {
    const r = await bs(body);
    assert.equal(r.status, 409, JSON.stringify(body).slice(0, 80));
    assert.match(r.json.code, /^STALE_/);
  }
  assert.equal(JSON.stringify(s.peek("products")), before);
});

test("P1-I3. Products: invalid values are refused; clearing an optional field works; the id never changes", async () => {
  const s = seed();
  const { as } = await two(s);
  for (const changes of [{ priceDZD: -1 }, { priceDZD: "gratuit" }, { images: "x" }, { name: 5 }]) {
    assert.equal((await as({ action: "productUpdate", id: "p1", expectedRev: 0, changes })).status, 400, JSON.stringify(changes));
  }
  assert.equal((await as({ action: "productUpdate", id: "p1", expectedRev: 0, changes: { originalPriceDZD: 1300 } })).status, 200);
  assert.equal((await as({ action: "productUpdate", id: "p1", expectedRev: 1, changes: { originalPriceDZD: null, id: "hacked", stock: 999 } })).status, 200);
  const p = byId(s, "products", "p1");
  assert.equal("originalPriceDZD" in p, false);
  assert.equal(p.stock, 5, "stock moves only through recorded stock operations");
});

test("P1-I4. Customers: a stale edit or delete is refused, and other people's customers are kept", async () => {
  const s = seed();
  const handler = h(s);
  const a = await loginToken(handler, "super-admin-pass");
  const b = await loginToken(handler, "second-admin-pass");
  const both = await Promise.all([
    cust(s, a, "PUT", "/c1", { ...customer("c1"), phone: "0661000000", expectedRev: 0 }),
    cust(s, b, "PUT", "/c2", { ...customer("c2"), phone: "0662000000", expectedRev: 0 }),
    cust(s, b, "POST", "", { ...customer("x"), companyName: "Nouveau" }),
  ]);
  assert.deepEqual(both.map((r) => r.status), [200, 200, 201]);
  assert.equal(s.peekValue("customers").length, 3);
  const before = JSON.stringify(s.peek("customers"));
  const stale = await cust(s, b, "PUT", "/c1", { ...customer("c1"), phone: "0000", expectedRev: 0 });
  assert.equal(stale.status, 409);
  assert.equal((await cust(s, b, "DELETE", "/c1?expectedRev=0")).status, 409);
  assert.equal(JSON.stringify(s.peek("customers")), before);
  assert.equal(byId(s, "customers", "c1").phone, "0661000000");
  assert.equal((await cust(s, b, "DELETE", "/c1?expectedRev=1")).status, 200);
});

test("P1-I5. Delivery: two wilaya prices set at once are both kept; a price seen too long ago is refused", async () => {
  const s = seed();
  const { as, bs } = await two(s);
  const set = (code: number, n: number, expected: unknown) => ({ action: "deliveryPriceSet", id: "dc1", wilayaCode: code, price: price(n), expected });
  const both = await Promise.all([as(set(31, 900, null)), bs(set(25, 950, null))]);
  assert.deepEqual(both.map((r) => r.status), [200, 200]);
  assert.equal((await as(set(16, 700, price(600)))).status, 200);
  assert.equal((await bs(set(16, 650, price(600)))).status, 409);
  const stored = byId(s, "deliveryCompanies", "dc1").wilayaPricing;
  assert.deepEqual([stored[31].homePriceDZD, stored[25].homePriceDZD, stored[16].homePriceDZD], [900, 950, 700]);
  assert.equal((await as(set(16, -5, price(700)))).status, 400);
  assert.equal((await bs({ action: "deliveryCompanyUpdate", id: "dc1", expectedRev: 0, changes: { name: "Ancien" } })).status, 409);
  assert.equal((await bs({ key: "deliveryCompanies", value: [] })).status, 409);
  assert.equal(byId(s, "deliveryCompanies", "dc1").name, "Express Test");
});

test("P1-I6. Wilayas: switching one leaves the others alone, and a stale switch is refused", async () => {
  const s = seed();
  const { as, bs } = await two(s);
  const both = await Promise.all([
    as({ action: "wilayaSetActive", code: 16, isActive: false, expectedRev: 0 }),
    bs({ action: "wilayaSetActive", code: 31, isActive: false, expectedRev: 0 }),
  ]);
  assert.deepEqual(both.map((r) => r.status), [200, 200]);
  const off = s.peekValue("wilayas").filter((w: any) => !w.isActive).map((w: any) => w.code);
  assert.deepEqual(off, [16, 31]);
  assert.equal(s.peekValue("wilayas").length, 69);
  assert.equal((await bs({ action: "wilayaSetActive", code: 16, isActive: true, expectedRev: 0 })).status, 409);
});

test("P1-I7. Documents: simultaneous invoices get different numbers, and a resent request takes none", async () => {
  const s = seed();
  const { as, bs } = await two(s);
  const res = await Promise.all(
    Array.from({ length: 6 }, (_, i) => (i % 2 ? as : bs)({ action: "documentCreate", document: draft(`doc-aaaa${i}`), issue: true }))
  );
  assert.deepEqual(res.map((r) => r.status), Array(6).fill(200));
  const numbers = s.peekValue("commercialDocuments").map((d: any) => d.number);
  assert.equal(new Set(numbers).size, 6);
  assert.deepEqual([...s.peekValue("commercialDocuments").map((d: any) => d.sequenceNumber)].sort(), [1, 2, 3, 4, 5, 6]);
  const again = await bs({ action: "documentCreate", document: draft("doc-aaaa0"), issue: true });
  assert.equal(again.status, 200);
  assert.equal(s.peekValue("commercialDocuments").length, 6);
  assert.equal(Object.values(s.peekValue("documentSettings").counters)[0], 6);
});

test("P1-I8. Documents: the server computes totals, locks issued documents and refuses stale drafts", async () => {
  const s = seed();
  const { as, bs } = await two(s);
  const made = await as({ action: "documentCreate", document: draft("doc-bbbb1", { totalDZD: 1, number: "FAUX-1" }) });
  assert.equal(made.status, 200);
  assert.equal(made.json.document.totalDZD, 2000);
  assert.notEqual(made.json.document.number, "FAUX-1");
  const rev = made.json.document.rev;
  const edited = await as({ action: "documentUpdate", id: "doc-bbbb1", expectedRev: rev, changes: { notes: "à jour" } });
  assert.equal(edited.status, 200);
  assert.equal((await bs({ action: "documentUpdate", id: "doc-bbbb1", expectedRev: rev, changes: { notes: "ancien" } })).status, 409);
  assert.equal((await bs({ action: "documentIssue", id: "doc-bbbb1", expectedRev: rev })).status, 409);
  const issued = await bs({ action: "documentIssue", id: "doc-bbbb1", expectedRev: edited.json.document.rev });
  assert.equal(issued.status, 200);
  const locked = await as({ action: "documentUpdate", id: "doc-bbbb1", expectedRev: issued.json.document.rev, changes: { notes: "trop tard" } });
  assert.equal(locked.status, 409);
  assert.equal(locked.json.code, "DOCUMENT_LOCKED");
  assert.equal(byId(s, "commercialDocuments", "doc-bbbb1").notes, "à jour");
});

test("P1-I9. Documents: a receipt settles its invoice and marks the linked order paid, on the server", async () => {
  const s = seed();
  const { as } = await two(s);
  const f = await as({ action: "documentCreate", document: draft("doc-cccc1", { orderId: "TL-AAAAAA" }), issue: true });
  assert.equal(f.status, 200);
  assert.equal(byId(s, "orders", "TL-AAAAAA").paymentStatus, "pending");
  const r = await as({
    action: "documentCreate", issue: true,
    document: { ...draft("doc-cccc2"), type: "receipt", linkedFactureId: "doc-cccc1", linkedFactureNumber: f.json.document.number, paymentAmountDZD: 2000, paymentMethod: "cash" },
  });
  assert.equal(r.status, 200, JSON.stringify(r.json).slice(0, 300));
  assert.equal(byId(s, "commercialDocuments", "doc-cccc1").status, "paid");
  assert.equal(byId(s, "orders", "TL-AAAAAA").paymentStatus, "paid");
});

test("P1-I10. Document numbering: a counter cannot go below a number already used", async () => {
  const s = seed();
  const { as, bs } = await two(s);
  await as({ action: "documentCreate", document: draft("doc-dddd1"), issue: true });
  await as({ action: "documentCreate", document: draft("doc-dddd2"), issue: true });
  const low = await as({ action: "documentCounterSet", type: "facture", year: 2026, value: 0 });
  assert.equal(low.status, 409);
  assert.equal(low.json.code, "COUNTER_IN_USE");
  assert.equal((await as({ action: "documentCounterSet", type: "facture", year: 2026, value: 50 })).status, 200);
  assert.equal((await bs({ action: "documentCreate", document: draft("doc-dddd3"), issue: true })).json.document.sequenceNumber, 51);
  const stale = await bs({ action: "documentSettingsSave", expectedRev: 0, changes: { companyName: "Ancien" } });
  assert.equal(stale.status, 409);
});

test("P1-I11. Employees: a stale edit of an account is refused", async () => {
  const s = seed();
  const { as, bs } = await two(s);
  const made = await as({ action: "employeeCreate", employee: { name: "N", email: "n@test.local", role: "CASHIER", passcode: "caisse-neuve-27", customPermissions: [] } });
  assert.equal(made.status, 200);
  const id = made.json.employeeId;
  assert.equal((await as({ action: "employeeUpdate", id, expectedRev: 0, changes: { customPermissions: ["manage_orders"] } })).status, 200);
  assert.equal((await bs({ action: "employeeUpdate", id, expectedRev: 0, changes: { customPermissions: [] } })).status, 409);
  assert.deepEqual(byId(s, "employees", id).customPermissions, ["manage_orders"]);
});
