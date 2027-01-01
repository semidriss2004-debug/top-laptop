// Phase 1 regression tests: what each staff role may do is decided by the server.
// Every case checks the refusal, that nothing was written, and that the
// legitimate operation next to it still works. All data below is invented.
import test from "node:test";
import assert from "node:assert/strict";
import { createStoreDataHandler } from "../netlify/functions/store-data.mts";
import { createCustomersHandler } from "../netlify/functions/customers.mts";
import { BACKEND, CasMemStore, PROD_CTX, call, employee, env, get, loginToken, setupTestEnv } from "./helpers/testkit.mts";

setupTestEnv();

const product = (id: string, extra: Record<string, unknown> = {}) => ({
  id, sku: `SKU-${id}`, name: `Produit ${id}`, brand: "Other", category: "accessories", priceDZD: 1000,
  purchasePriceDZD: 600, profitDZD: 400, profitMarginPercent: 40, stock: 5, minStockAlert: 3, status: "available",
  condition: "new", images: [], description: { fr: "x", ar: "x" }, createdAt: "2026-01-01T00:00:00.000Z", ...extra,
});
const customer = (id: string) => ({
  id, companyName: `Client ${id}`, contactPerson: "Test", clientType: "shop", phone: "0550000000", email: "", wilayaCode: 16,
  wilayaNameFr: "16 - Alger", wilayaNameAr: "16", address: "x", nif: "NIF-CLIENT", rc: "", notes: "", createdAt: "2026-01-01T00:00:00.000Z",
});
const order = {
  id: "TL-AAAAAA", customerName: "Client Test", customerPhone: "0555000000", items: [{ productId: "p1", name: "Produit p1", priceDZD: 1000, quantity: 1 }],
  subtotalDZD: 1000, deliveryFeeDZD: 500, totalDZD: 1500, paymentStatus: "pending", paymentMethod: "cod", status: "new",
  statusHistory: [], notes: "", createdAt: "2026-02-01T00:00:00.000Z",
};
const facture = {
  id: "doc-1", type: "facture", number: "FAC-2026-0001", year: 2026, sequenceNumber: 1, date: "2026-02-01", status: "issued",
  customer: { name: "Client Test", phone: "0555000000", address: "x" },
  lines: [{ id: "l1", productName: "Produit p1", quantity: 1, unitPriceDZD: 1000, discountDZD: 0, lineTotalDZD: 1000 }],
  subtotalDZD: 1000, discountTotalDZD: 0, netHtDZD: 1000, tvaRate: 0, tvaAmountDZD: 0, applyTimbre: false, timbreAmountDZD: 0,
  deliveryFeeDZD: 0, totalDZD: 1000, amountPaidDZD: 0, remainingAmountDZD: 1000, createdAt: "2026-02-01T00:00:00.000Z",
};
const docSettings = {
  companyName: "Boutique Test", rc: "RC-SECRET", nif: "NIF-SECRET", nis: "NIS-SECRET", ai: "AI-SECRET", bankName: "BANK-SECRET", rib: "RIB-SECRET",
  prefixes: { bl: "BL", proforma: "PRO", facture: "FAC", receipt: "REC" }, counters: { facture_2026: 41, receipt_2026: 7 },
};

export function seed() {
  return new CasMemStore({
    products: env([product("p1"), product("p2"), product("p3")]),
    orders: env([order]),
    customers: env([customer("c1"), customer("c2"), customer("c3")]),
    commercialDocuments: env([facture]),
    documentSettings: env(docSettings),
    settings: env({ storeName: "Boutique Test", contactPhone: "0550", taxNumberNIF: "NIF-SECRET", tradeRegisterRC: "RC-SECRET", autoBackupEnabled: true, internalNote: "INTERNAL-SECRET", socialLinks: {} }),
    deliveryCompanies: env([{ id: "dc1", name: "Express Test", phone: "1", isActive: true, priority: 1, supportsHomeDelivery: true, supportsStopDesk: true, wilayaPricing: {}, contractNote: "INTERNAL-SECRET" }]),
    employees: env([
      employee("sa", "SUPER_ADMIN", "super-admin-pass"),
      employee("cash", "CASHIER", "cashier-pass-1", ["view_documents", "issue_receipt"]),
      employee("sales", "SALES_AGENT", "sales-pass-123", ["manage_orders", "view_documents", "issue_proforma", "issue_bl", "manage_customers"]),
      employee("pm", "PRODUCT_MANAGER", "product-pass-1", ["manage_products", "manage_inventory"]),
      employee("acc", "ACCOUNTANT", "accountant-pass", ["view_documents", "issue_facture", "issue_receipt", "cancel_documents"]),
      employee("revoked", "MANAGER", "revoked-pass-1", []),
      employee("revokedsales", "SALES_AGENT", "revoked-pass-2", []),
      employee("partial", "MANAGER", "partial-pass-1", ["manage_orders"]),
    ]),
  });
}
const h = (s: CasMemStore) => createStoreDataHandler({ store: s as any, rateLimitStore: new CasMemStore() as any, disableOrderLimits: true });
export async function customersCall(s: CasMemStore, method: string, id: string | null, token: string, body?: unknown) {
  const res = await createCustomersHandler({ store: s as any })(
    new Request(`${BACKEND}/.netlify/functions/customers${id ? `/${id}` : ""}`, {
      method, headers: { Origin: BACKEND, "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    }), PROD_CTX);
  return { status: res.status, json: (await res.json()) as any };
}
const NO_SECRET = (v: unknown) => assert.doesNotMatch(JSON.stringify(v), /SECRET|purchasePriceDZD|passcode/i);

/** The write must be refused and the stored value must stay byte-identical. */
async function refused(s: CasMemStore, key: string, body: unknown, token: string, status: number[] = [403, 409]) {
  const before = JSON.stringify(s.peek(key));
  const r = await call(h(s), body, { token });
  assert.ok(status.includes(r.status), `expected ${status}, got ${r.status} ${JSON.stringify(r.json).slice(0, 200)}`);
  assert.equal(r.json.ok, false);
  NO_SECRET(r.json);
  assert.equal(JSON.stringify(s.peek(key)), before, `${key} unchanged`);
  return r;
}

for (const [label, patch] of Object.entries({
  "order total": { totalDZD: 1 },
  "item price": { items: [{ ...order.items[0], priceDZD: 1 }] },
  "item quantity": { items: [{ ...order.items[0], quantity: 9 }] },
  "customer phone": { customerPhone: "0666000000" },
  "customer name": { customerName: "Autre" },
  "payment status": { paymentStatus: "paid" },
  "delivery fee": { deliveryFeeDZD: 0 },
  "discount": { discountDZD: 999 },
})) {
  test(`P1-A. A cashier cannot change the ${label} of an order`, async () => {
    const s = seed();
    const t = await loginToken(h(s), "cashier-pass-1");
    await refused(s, "orders", { key: "orders", value: [{ ...order, ...patch, updatedAt: "2027-01-01T00:00:00.000Z" }] }, t);
    await refused(s, "orders", { batch: { orders: env([{ ...order, ...patch, updatedAt: "2027-01-01T00:00:00.000Z" }], 99) } }, t);
  });
}

test("P1-A. Not even an order manager can rewrite amounts, items or payment through a generic save", async () => {
  const s = seed();
  const t = await loginToken(h(s), "sales-pass-123");
  for (const patch of [{ totalDZD: 1 }, { paymentStatus: "paid" }, { items: [] }]) {
    await refused(s, "orders", { key: "orders", value: [{ ...order, ...patch, updatedAt: "2027-01-01T00:00:00.000Z" }] }, t);
  }
  const ok = await call(h(s), { key: "orders", value: [{ ...order, notes: "Appeler le matin", updatedAt: "2027-01-01T00:00:00.000Z" }] }, { token: t });
  assert.equal(ok.status, 200);
  assert.equal(s.peekValue("orders")[0].notes, "Appeler le matin");
});

test("P1-A. A cashier cannot change product prices", async () => {
  const s = seed();
  const t = await loginToken(h(s), "cashier-pass-1");
  await refused(s, "products", { key: "products", value: s.peekValue("products").map((p: any) => ({ ...p, priceDZD: 1 })) }, t);
  await refused(s, "products", { action: "productUpdate", id: "p1", expectedRev: 0, changes: { priceDZD: 1 } }, t);
  await refused(s, "products", { action: "productDelete", id: "p1", expectedRev: 0 }, t);
});

test("P1-A. Nobody can delete an issued invoice, and a cashier cannot cancel or alter one", async () => {
  const s = seed();
  for (const pass of ["cashier-pass-1", "accountant-pass", "super-admin-pass"]) {
    const t = await loginToken(h(s), pass);
    await refused(s, "commercialDocuments", { key: "commercialDocuments", value: [] }, t);
    await refused(s, "commercialDocuments", { batch: { commercialDocuments: env([], 99) } }, t);
    await refused(s, "commercialDocuments", { key: "commercialDocuments", value: [{ ...facture, totalDZD: 1 }] }, t, [400, 403, 409]);
  }
  const t = await loginToken(h(s), "cashier-pass-1");
  await refused(s, "commercialDocuments", { key: "commercialDocuments", value: [{ ...facture, status: "cancelled" }] }, t);
  await refused(s, "commercialDocuments", { action: "documentCancel", id: "doc-1", expectedRev: 0 }, t);
  const acc = await loginToken(h(s), "accountant-pass");
  const ok = await call(h(s), { action: "documentCancel", id: "doc-1", expectedRev: 0, reason: "Erreur" }, { token: acc });
  assert.equal(ok.status, 200);
  assert.equal(s.peekValue("commercialDocuments")[0].status, "cancelled");
  assert.equal(s.peekValue("commercialDocuments")[0].totalDZD, 1000, "a cancelled invoice keeps its content");
});

test("P1-A. A cashier cannot reset document numbering or change document settings", async () => {
  const s = seed();
  const t = await loginToken(h(s), "cashier-pass-1");
  await refused(s, "documentSettings", { key: "documentSettings", value: { ...docSettings, counters: {} } }, t);
  await refused(s, "documentSettings", { action: "documentCounterSet", type: "facture", year: 2026, value: 0 }, t);
  await refused(s, "documentSettings", { action: "documentSettingsSave", changes: { prefixes: { facture: "X" } } }, t);
  const sa = await loginToken(h(s), "super-admin-pass");
  await call(h(s), { key: "documentSettings", value: { ...docSettings, companyName: "Nouveau nom", counters: {} } }, { token: sa });
  assert.deepEqual(s.peekValue("documentSettings").counters, docSettings.counters, "a settings save never touches the counters");
});

test("P1-B. A sales employee cannot empty, shrink or bulk-delete the customer directory", async () => {
  const s = seed();
  const t = await loginToken(h(s), "sales-pass-123");
  await refused(s, "customers", { key: "customers", value: [] }, t);
  await refused(s, "customers", { key: "customers", value: [customer("c1")] }, t);
  await refused(s, "customers", { batch: { customers: env([], 99) } }, t);
  assert.ok((await customersCall(s, "DELETE", null, t)).status >= 400);
  assert.equal(s.peekValue("customers").length, 3);
});

test("P1-B. Single customer deletions are limited per day for staff and recorded", async () => {
  const s = seed();
  const many = Array.from({ length: 30 }, (_, i) => customer(`k${i}`));
  await s.setJSON("customers", env(many));
  const t = await loginToken(h(s), "sales-pass-123");
  let deleted = 0;
  let last = 0;
  for (const c of many) {
    last = (await customersCall(s, "DELETE", c.id, t)).status;
    if (last === 200) deleted++;
    else break;
  }
  assert.equal(last, 429);
  assert.ok(deleted > 0 && deleted <= 10);
  assert.equal(s.peekValue("customers").length, 30 - deleted);
  assert.equal(s.peekValue("activityLogs").filter((l: any) => l.action === "CUSTOMER_DELETE").length, deleted);
});

test("P1-B. A sales employee receives no costs, finance, staff or log data", async () => {
  const s = seed();
  const t = await loginToken(h(s), "sales-pass-123");
  const r = await get(h(s), "", t);
  assert.equal(r.status, 200);
  assert.equal(r.json.data.activityLogs, undefined);
  assert.deepEqual(r.json.data.employees.value.map((e: any) => e.id), ["sales"]);
  assert.doesNotMatch(JSON.stringify(r.json), /purchasePriceDZD|passcode/);
  for (const action of ["financeList", "backupList", "recycleBinList"]) {
    assert.ok((await call(h(s), { action }, { token: t })).status >= 400, action);
  }
});

test("P1-C. A product manager cannot empty or shrink the catalogue with a list", async () => {
  const s = seed();
  const t = await loginToken(h(s), "product-pass-1");
  await refused(s, "products", { key: "products", value: [] }, t);
  await refused(s, "products", { key: "products", value: s.peekValue("products").slice(0, 2) }, t);
  await refused(s, "products", { batch: { products: env([], 99) } }, t);
  const sa = await loginToken(h(s), "super-admin-pass");
  await refused(s, "products", { key: "products", value: [] }, sa);
});

test("P1-C. Product deletions are one by one, limited per day, and never empty the catalogue", async () => {
  const s = seed();
  const t = await loginToken(h(s), "product-pass-1");
  assert.equal((await call(h(s), { action: "productDelete", id: "p1", expectedRev: 0 }, { token: t })).status, 200);
  assert.equal((await call(h(s), { action: "productDelete", id: "p2", expectedRev: 0 }, { token: t })).status, 200);
  await refused(s, "products", { action: "productDelete", id: "p3", expectedRev: 0 }, t);
  await s.setJSON("products", env(Array.from({ length: 30 }, (_, i) => product(`k${i}`))));
  let last = 200;
  for (let i = 0; i < 30 && last === 200; i++) {
    last = (await call(h(s), { action: "productDelete", id: `k${i}`, expectedRev: 0 }, { token: t })).status;
  }
  assert.equal(last, 429);
  assert.ok(s.peekValue("products").length >= 20);
});

test("P1-D. An employee whose permissions were all removed has no access left", async () => {
  for (const pass of ["revoked-pass-1", "revoked-pass-2"]) {
    const s = seed();
    const t = await loginToken(h(s), pass);
    const r = await get(h(s), "", t);
    assert.deepEqual(r.json.employee.customPermissions, []);
    for (const k of ["orders", "customers", "commercialDocuments", "documentSettings", "inventoryMovements", "activityLogs"]) {
      assert.equal(r.json.data[k], undefined, `${k} must not be readable`);
    }
    assert.equal((await customersCall(s, "GET", null, t)).status, 403);
    assert.equal((await customersCall(s, "DELETE", "c1", t)).status, 403);
    for (const key of ["products", "orders", "customers", "commercialDocuments", "documentSettings", "settings", "wilayas", "deliveryCompanies", "inventoryMovements", "categories", "employees"]) {
      await refused(s, key, { key, value: s.peekValue(key) ?? [] }, t, [403]);
    }
  }
});

test("P1-D. Keeping one permission does not bring back the others", async () => {
  const s = seed();
  const t = await loginToken(h(s), "partial-pass-1");
  const r = await get(h(s), "", t);
  assert.deepEqual(r.json.employee.customPermissions, ["manage_orders"]);
  assert.ok(r.json.data.orders);
  assert.equal(r.json.data.customers, undefined);
  assert.equal(r.json.data.commercialDocuments, undefined);
});

test("P1-D. Removing a permission applies to the session already open", async () => {
  const s = seed();
  const sales = await loginToken(h(s), "sales-pass-123");
  assert.equal((await customersCall(s, "GET", null, sales)).status, 200);
  const sa = await loginToken(h(s), "super-admin-pass");
  assert.equal((await call(h(s), { action: "employeeUpdate", id: "sales", changes: { customPermissions: [] } }, { token: sa })).status, 200);
  assert.equal((await customersCall(s, "GET", null, sales)).status, 403);
  assert.equal((await get(h(s), "", sales)).json.data.orders, undefined);
  await call(h(s), { action: "employeeSetActive", id: "sales", isActive: false }, { token: sa });
  assert.equal((await call(h(s), { key: "customers", value: [] }, { token: sales })).status, 401);
  assert.equal((await get(h(s), "", sales)).json.authorized, false);
});

test("P1-E. Public answers contain no bank, tax, cost, internal or staff data", async () => {
  const s = seed();
  const r = await get(h(s));
  assert.equal(r.status, 200);
  NO_SECRET(r.json);
  for (const k of ["documentSettings", "employees", "orders", "customers", "commercialDocuments", "activityLogs", "inventoryMovements"]) {
    assert.equal(r.json.data[k], undefined, k);
  }
  assert.equal(r.json.data.settings.value.storeName, "Boutique Test");
  assert.equal(r.json.data.products.value.length, 3);
  assert.equal(r.json.data.products.value[0].priceDZD, 1000);
  assert.equal(r.json.data.deliveryCompanies.value[0].name, "Express Test");
  const bad = await get(h(s), "", "not-a-token");
  NO_SECRET(bad.json);
});

test("P1-E. An unknown field added to a record later is private until it is allowed", async () => {
  const s = seed();
  await s.setJSON("products", env([product("p1", { supplierName: "SUPPLIER-SECRET", digitalDetails: { subcategory: "os", licenseKeys: [{ key: "KEY-SECRET" }], downloadUrl: "https://SECRET" } })]));
  NO_SECRET((await get(h(s))).json);
});

test("P1-E. Bank details reach only the staff who print invoices; product staff get none", async () => {
  const s = seed();
  const pm = await get(h(s), "", await loginToken(h(s), "product-pass-1"));
  assert.doesNotMatch(JSON.stringify(pm.json), /RIB-SECRET|BANK-SECRET/);
  const acc = await get(h(s), "", await loginToken(h(s), "accountant-pass"));
  assert.equal(acc.json.data.documentSettings.value.rib, "RIB-SECRET");
});
