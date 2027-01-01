// Phase 1, batch 1: one delivery price everywhere, unpriced delivery is never free,
// customers never see the stock count, manual availability, confirmed shortages,
// and delivery prices kept out of the profit.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createStoreDataHandler } from "../netlify/functions/store-data.mts";
import { computeFinancialReport } from "../netlify/lib/finance.mts";
import { enteredPrice, quoteDelivery } from "../src/utils/deliveryPricing.ts";
import { orderProductProfit } from "../src/utils/orderProfit.ts";
import { buildSeoHead, toSchemaAvailability } from "../src/utils/seo.ts";
import { availabilityLabel } from "../src/utils/stockAvailability.ts";
import { CasMemStore, call, employee, env, get, loginToken, setupTestEnv } from "./helpers/testkit.mts";

const companies = [
  {
    id: "priced", name: "Priced", isActive: true, supportsHomeDelivery: true, supportsStopDesk: true,
    wilayaPricing: {
      "16": { homePriceDZD: 550, stopDeskPriceDZD: 300, isSupported: true },
      "31": { homePriceDZD: 900, stopDeskPriceDZD: null, isSupported: true },
    },
  },
  { id: "homeonly", name: "Home only", isActive: true, supportsHomeDelivery: true, supportsStopDesk: false, wilayaPricing: { "16": { homePriceDZD: 700, stopDeskPriceDZD: 1, isSupported: true } } },
  { id: "empty", name: "Empty", isActive: true, supportsHomeDelivery: true, supportsStopDesk: true, wilayaPricing: { "16": { homePriceDZD: null, stopDeskPriceDZD: null, isSupported: true } } },
];
const wilayas = [
  { code: 16, nameFr: "16 - Alger", nameAr: "x", isActive: true },
  { code: 31, nameFr: "31 - Oran", nameAr: "y", isActive: true },
];

const seed = () =>
  new CasMemStore({
    products: env([
      { id: "p5", name: "Five", priceDZD: 1000, purchasePriceDZD: 600, stock: 5, minStockAlert: 3, status: "available" },
      { id: "p2", name: "Two", priceDZD: 1000, purchasePriceDZD: 600, stock: 2, minStockAlert: 3, status: "available" },
      { id: "p0", name: "Zero", priceDZD: 1000, purchasePriceDZD: 600, stock: 0, minStockAlert: 3, status: "available" },
    ]),
    deliveryCompanies: env(companies),
    wilayas: env(wilayas),
    settings: env({ flatDeliveryFeeDZD: 800 }),
    employees: env([
      employee("emp-sa", "SUPER_ADMIN", "super-admin-pass"),
      employee("emp-inv", "SALES_AGENT", "inventory-pass-1", ["manage_inventory"]),
      employee("emp-orders", "SALES_AGENT", "orders-pass-123", ["manage_orders"]),
      employee("emp-acc", "ACCOUNTANT", "accountant-pass", ["manage_inventory"]),
    ]),
  });
const h = (s: CasMemStore) => createStoreDataHandler({ store: s as any, rateLimitStore: new CasMemStore() as any, disableOrderLimits: true });
let n = 0;
const place = (s: CasMemStore, order: Record<string, unknown>) =>
  call(h(s), {
    action: "placeOrder",
    idempotencyKey: `idem-phase1-${String(++n).padStart(6, "0")}`,
    order: {
      customerName: "C", customerPhone: "0555123456", wilaya: { code: 16 }, commune: { nameFr: "A" }, address: "x",
      deliveryCompanyId: "priced", deliveryMethod: "home", items: [{ productId: "p5", quantity: 1, priceDZD: 1000 }], ...order,
    },
  });
const product = (s: CasMemStore, id: string) => s.peekValue("products").find((p: any) => p.id === id);

test.beforeEach(setupTestEnv);

test("cart, checkout and server use the same delivery price for every company, wilaya and method", async () => {
  for (const companyId of ["priced", "homeonly", "empty", "unknown"]) {
    for (const wilayaCode of [16, 31]) {
      for (const method of ["home", "stopdesk"] as const) {
        const shown = quoteDelivery(companies, { companyId, wilayaCode, method });
        const fee = shown.fee ?? 0;
        const s = seed();
        const r = await place(s, {
          wilaya: { code: wilayaCode }, deliveryCompanyId: companyId, deliveryMethod: method, deliveryFeeDZD: fee, totalDZD: 1000 + fee,
        });
        const label = `${companyId}/${wilayaCode}/${method}`;
        assert.equal(r.status, 201, label + JSON.stringify(r.json));
        assert.equal(r.json.order.deliveryFeeDZD, fee, label);
        assert.equal(r.json.order.totalDZD, 1000 + fee, label);
        assert.equal(r.json.order.deliveryMethod, shown.method, label);
        assert.equal(r.json.order.deliveryFeePending === true, shown.fee === null, label);
      }
    }
  }
});

test("the old flat 800 DZD is refused for Alger, and the cart no longer reads it", async () => {
  const r = await place(seed(), { deliveryFeeDZD: 800, totalDZD: 1800 });
  assert.equal(r.status, 409);
  assert.equal(r.json.code, "PRICE_CHANGED");
  assert.equal(r.json.quote.deliveryFeeDZD, 550);
  for (const file of ["CartDrawer", "CheckoutModal"]) {
    const source = readFileSync(new URL(`../src/components/${file}.tsx`, import.meta.url), "utf8");
    assert.doesNotMatch(source, /flatDeliveryFeeDZD|\b(800|500)\b(?!\/)(?=[;)\s]*[;)}])/, file);
    assert.match(source, /quoteDelivery\(deliveryCompanies, delivery\)/, file);
  }
});

test("an empty price is 'to confirm', a typed 0 is free, junk is empty", () => {
  assert.equal(enteredPrice(""), null);
  assert.equal(enteredPrice(null), null);
  assert.equal(enteredPrice(undefined), null);
  assert.equal(enteredPrice("abc"), null);
  assert.equal(enteredPrice(-5), null);
  assert.equal(enteredPrice(0), 0);
  assert.equal(enteredPrice("500"), 500);
});

test("a price entered while the customer is ordering must be approved, not added silently", async () => {
  const r = await place(seed(), { deliveryFeeDZD: 0, totalDZD: 1000 });
  assert.equal(r.json.code, "PRICE_CHANGED");
  assert.equal(r.json.quote.totalDZD, 1550);
});

test("visitors never receive the stock count, staff do", async () => {
  const s = seed();
  const pub = (await get(h(s))).json.data.products.value;
  assert.deepEqual(pub.map((p: any) => p.stock), [99, 99, 99]);
  assert.deepEqual(pub.map((p: any) => p.limitedStock), [false, true, false]);
  assert.ok(pub.every((p: any) => !("minStockAlert" in p)));
  assert.deepEqual(pub.map((p: any) => availabilityLabel(p, "ar")), ["متوفر", "متوفر وبكمية محدودة جدًا", "متوفر"]);
  const token = await loginToken(h(s), "super-admin-pass");
  assert.deepEqual((await get(h(s), "", token)).json.data.products.value.map((p: any) => p.stock), [5, 2, 0]);
});

test("a save made from the visitor copy cannot overwrite the real stock", async () => {
  const s = seed();
  const pub = (await get(h(s))).json.data.products.value;
  const token = await loginToken(h(s), "super-admin-pass");
  assert.equal((await call(h(s), { key: "products", value: pub, updatedAt: 5 }, { token })).status, 200);
  assert.deepEqual(s.peekValue("products").map((p: any) => p.stock), [5, 2, 0]);
  assert.ok(s.peekValue("products").every((p: any) => !("limitedStock" in p)));
});

test("only staff can mark a product unavailable; it then refuses orders until put back", async () => {
  const s = seed();
  const set = (unavailable: unknown, token?: string) => call(h(s), { action: "productSetAvailability", productId: "p5", unavailable }, { token });
  assert.ok((await set(true)).status >= 401, "visitor");
  assert.equal((await set(true, await loginToken(h(s), "orders-pass-123"))).status, 403);
  assert.equal((await set(true, await loginToken(h(s), "accountant-pass"))).status, 403);
  const worker = await loginToken(h(s), "inventory-pass-1");
  assert.equal((await set("yes", worker)).status, 400);
  assert.equal((await set(true, worker)).status, 200);
  assert.equal(product(s, "p5").stock, 5, "stock untouched");
  assert.equal(availabilityLabel(product(s, "p5"), "fr"), "Indisponible");
  assert.equal(toSchemaAvailability(product(s, "p5")), "https://schema.org/OutOfStock");
  assert.equal((await place(s, {})).json.code, "PRODUCT_UNAVAILABLE");

  // A generic product save cannot flip it back by accident.
  const sa = await loginToken(h(s), "super-admin-pass");
  const stale = s.peekValue("products").map((p: any) => ({ ...p, unavailable: false }));
  await call(h(s), { key: "products", value: stale, updatedAt: 5 }, { token: sa });
  assert.equal(product(s, "p5").unavailable, true);

  assert.equal((await set(false, worker)).status, 200);
  assert.equal((await place(s, {})).status, 201);
});

test("accepting beyond the stock needs a confirmation, and a cancellation returns only what was taken", async () => {
  const s = seed();
  const id = (await place(s, { items: [{ productId: "p2", quantity: 5, priceDZD: 1000 }] })).json.order.id;
  const token = await loginToken(h(s), "orders-pass-123");
  const status = (target: string, extra = {}) => call(h(s), { action: "orderStatus", orderId: id, status: target, ...extra }, { token });
  const order = () => s.peekValue("orders").find((o: any) => o.id === id);

  const refused = await status("confirmed");
  assert.equal(refused.json.code, "INSUFFICIENT_STOCK");
  assert.equal(product(s, "p2").stock, 2);
  assert.equal(order().status, "new");

  assert.equal((await status("confirmed", { allowShortage: true })).status, 200);
  assert.equal(product(s, "p2").stock, 0);
  assert.deepEqual(order().stockDeduction.missing, { p2: 3 });
  await status("confirmed", { allowShortage: true });
  assert.equal(product(s, "p2").stock, 0, "accepted once");

  assert.equal((await status("cancelled")).status, 200);
  assert.equal(product(s, "p2").stock, 2, "2 were taken, 2 come back, not 5");
  await status("cancelled");
  assert.equal(product(s, "p2").stock, 2, "returned once");

  // A second cycle on the same order starts clean.
  await status("new");
  assert.equal((await status("confirmed", { allowShortage: true })).status, 200);
  await status("returned");
  assert.equal(product(s, "p2").stock, 2);
});

test("two employees confirming the same shortage deduct it once", async () => {
  const s = seed();
  const id = (await place(s, { items: [{ productId: "p2", quantity: 3, priceDZD: 1000 }] })).json.order.id;
  const token = await loginToken(h(s), "orders-pass-123");
  const accept = () => call(h(s), { action: "orderStatus", orderId: id, status: "confirmed", allowShortage: true }, { token });
  await Promise.all([accept(), accept(), accept()]);
  assert.equal(product(s, "p2").stock, 0);
  await call(h(s), { action: "orderStatus", orderId: id, status: "cancelled" }, { token });
  assert.equal(product(s, "p2").stock, 2);
});

test("the customer's view of an order never shows the shortage", async () => {
  const s = seed();
  const r = await place(s, { items: [{ productId: "p0", quantity: 1, priceDZD: 1000 }] });
  assert.equal(r.status, 201);
  assert.ok(!("stockDeduction" in r.json.order));
});

test("delivery is not profit, on new orders and on orders saved before", async () => {
  const s = seed();
  await place(s, { deliveryFeeDZD: 550, totalDZD: 1550 });
  assert.equal(s.peekValue("orders")[0].netProfitDZD, 400);
  assert.equal(orderProductProfit({ totalDZD: 1550, deliveryFeeDZD: 550, totalPurchaseCostDZD: 600 }), 400);
  const report = computeFinancialReport({
    orders: [{ createdAt: "2026-12-01T10:00:00Z", status: "delivered", totalDZD: 1550, deliveryFeeDZD: 550, totalPurchaseCostDZD: 600, netProfitDZD: 950 }],
    ads: [], other: [], salaryPayments: [], from: "2026-12-01", to: "2026-12-31",
  });
  assert.equal(report.revenueDZD, 1000);
  assert.equal(report.deliveryFeesDZD, 550);
  assert.equal(report.netProfitDZD, 400);
});

test("Google gets no shipping price that the shop did not enter", () => {
  const base = { id: "a", name: "A", sku: "a", brand: "Havit", category: "accessories", priceDZD: 1, stock: 1, images: [], description: { fr: "", ar: "" }, status: "available", condition: "new" };
  const head = (list: unknown) =>
    JSON.stringify(buildSeoHead({ product: base, allProducts: [base], category: null, categoryLabel: "", language: "fr", settings: { flatDeliveryFeeDZD: 800 }, deliveryCompanies: list } as any));
  assert.doesNotMatch(head([companies[2]]), /shippingRate/);
  assert.match(head([companies[0]]), /shippingRate/);
});

test("nothing is preselected in the 'buy together' box", () => {
  const source = readFileSync(new URL("../src/components/ProductLandingPage.tsx", import.meta.url), "utf8");
  assert.match(source, /useState<string\[\]>\(\[\]\)/);
  assert.doesNotMatch(source, /setSelectedAccessoryIds\([^)]*\[0\]\.id/);
});
