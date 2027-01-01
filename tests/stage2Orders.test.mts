import assert from "node:assert/strict";
import test from "node:test";
import { createStoreDataHandler } from "../netlify/functions/store-data.mts";
import { generateOrderCode, ORDER_CODE_RE } from "../netlify/lib/orders.mts";
import { CasMemStore, call, employee, env, get, loginToken, setupTestEnv } from "./helpers/testkit.mts";

const products = [
  { id: "p1", sku: "SKU1", name: "Laptop A", priceDZD: 100000, purchasePriceDZD: 80000, stock: 5, status: "available", images: ["a.jpg"] },
  { id: "p2", sku: "SKU2", name: "Mouse B", priceDZD: 2000, purchasePriceDZD: 1200, stock: 0, status: "out_of_stock", images: [] },
  {
    id: "p3",
    sku: "SKU3",
    name: "Antivirus",
    priceDZD: 3000,
    purchasePriceDZD: 1000,
    stock: 3,
    status: "available",
    isDigital: true,
    digitalDetails: { licenseKeys: [{ id: "k1", key: "SECRET-KEY-1", isUsed: false }] },
  },
];
const companies = [
  {
    id: "yalidine",
    name: "Yalidine",
    isActive: true,
    wilayaPricing: { "16": { homePriceDZD: 600, stopDeskPriceDZD: 400, isSupported: true } },
  },
];
const wilayas = [{ code: 16, nameFr: "16 - Alger", nameAr: "16 - الجزائر", isActive: true, communes: [] }];

function seed(extra: Record<string, unknown> = {}) {
  return new CasMemStore({
    products: env(products),
    deliveryCompanies: env(companies),
    wilayas: env(wilayas),
    employees: env([
      employee("emp-sa", "SUPER_ADMIN", "super-admin-pass"),
      employee("emp-orders", "SALES_AGENT", "orders-pass-123", ["manage_orders"]),
    ]),
    ...extra,
  });
}

function orderInput(overrides: Record<string, unknown> = {}) {
  return {
    customerName: "Client Test",
    customerPhone: "0555123456",
    wilaya: { code: 16, nameFr: "16 - Alger", nameAr: "x" },
    commune: { nameFr: "Alger Centre", nameAr: "x" },
    address: "Rue 1",
    deliveryCompanyId: "yalidine",
    deliveryMethod: "home",
    paymentMethod: "cod",
    items: [{ productId: "p1", quantity: 2, priceDZD: 100000 }],
    deliveryFeeDZD: 600,
    totalDZD: 200600,
    ...overrides,
  };
}

function handlerFor(store: CasMemStore) {
  return createStoreDataHandler({ store: store as any, rateLimitStore: new CasMemStore() as any, disableOrderLimits: true });
}

test.beforeEach(setupTestEnv);

test("S2-1. Server assigns TL-XXXXXX, prices, totals, costs and status; client values are ignored", async () => {
  const store = seed();
  const h = handlerFor(store);
  const res = await call(h, {
    action: "placeOrder",
    idempotencyKey: "idem-key-0000000001",
    order: {
      ...orderInput(),
      id: "TL-HACKED",
      status: "delivered",
      paymentStatus: "paid",
      totalPurchaseCostDZD: 0,
      netProfitDZD: 999999,
      subtotalDZD: 1,
      items: [{ productId: "p1", quantity: 2, priceDZD: 100000, purchasePriceDZD: 1, assignedLicenseKey: "X" }],
    },
  });
  assert.equal(res.status, 201, JSON.stringify(res.json));
  const o = res.json.order;
  assert.match(o.id, ORDER_CODE_RE);
  assert.notEqual(o.id, "TL-HACKED");
  assert.equal(o.status, "new");
  assert.equal(o.paymentStatus, "pending");
  assert.equal(o.subtotalDZD, 200000);
  assert.equal(o.deliveryFeeDZD, 600);
  assert.equal(o.totalDZD, 200600);
  // Public response never carries costs, profit, license keys or internal keys
  assert.equal(o.totalPurchaseCostDZD, undefined);
  assert.equal(o.netProfitDZD, undefined);
  assert.equal(o.idempotencyKey, undefined);
  assert.equal(o.items[0].purchasePriceDZD, undefined);
  assert.equal(o.items[0].assignedLicenseKey, undefined);

  const stored = store.peekValue("orders")[0];
  assert.equal(stored.totalPurchaseCostDZD, 160000, "cost from trusted product data");
  assert.equal(stored.netProfitDZD, 200000 - 160000, "the delivery price is not profit");
  assert.equal(stored.items[0].purchasePriceDZD, 80000);
  assert.equal(stored.items[0].assignedLicenseKey, undefined);
});

test("S2-2. A changed price is refused with the new prices; resubmitting with the approved prices succeeds", async () => {
  const store = seed();
  const h = handlerFor(store);
  const stale = await call(h, {
    action: "placeOrder",
    idempotencyKey: "idem-key-0000000002",
    order: orderInput({ items: [{ productId: "p1", quantity: 1, priceDZD: 90000 }], totalDZD: 90600 }),
  });
  assert.equal(stale.status, 409);
  assert.equal(stale.json.code, "PRICE_CHANGED");
  assert.deepEqual(stale.json.priceChanges, [
    { productId: "p1", name: "Laptop A", previousPriceDZD: 90000, currentPriceDZD: 100000 },
  ]);
  assert.equal(stale.json.quote.totalDZD, 100600);
  assert.equal(store.peek("orders"), null, "nothing stored");

  const approved = await call(h, {
    action: "placeOrder",
    idempotencyKey: "idem-key-0000000002",
    order: orderInput({ items: [{ productId: "p1", quantity: 1, priceDZD: 100000 }], totalDZD: 100600 }),
  });
  assert.equal(approved.status, 201);
  assert.equal(approved.json.order.totalDZD, 100600);
});

test("S2-3. A changed delivery fee is also refused (never silently changed)", async () => {
  const h = handlerFor(seed());
  const res = await call(h, {
    action: "placeOrder",
    idempotencyKey: "idem-key-0000000003",
    order: orderInput({ deliveryFeeDZD: 500, totalDZD: 200500 }),
  });
  assert.equal(res.status, 409);
  assert.equal(res.json.code, "PRICE_CHANGED");
  assert.equal(res.json.quote.deliveryFeeDZD, 600);
});

test("S2-4. Retries with the same idempotency key return the same order: no duplicate, no stock taken at submission", async () => {
  const store = seed();
  const h = handlerFor(store);
  const body = { action: "placeOrder", idempotencyKey: "idem-key-0000000004", order: orderInput() };
  const first = await call(h, body);
  const second = await call(h, body);
  assert.equal(first.status, 201);
  assert.equal(second.status, 200);
  assert.equal(second.json.duplicate, true);
  assert.equal(second.json.order.id, first.json.order.id);
  assert.equal(store.peekValue("orders").length, 1);
  // Stage 4: a new order waits for review; stock is untouched until acceptance.
  assert.equal(store.peekValue("products").find((p: any) => p.id === "p1").stock, 5);
  assert.equal(store.peek("inventoryMovements"), null);
  assert.deepEqual(store.peekValue("orders")[0].stockDeduction, { status: "pending", cycle: 0 });
});

test("S2-5. Concurrent retries of one checkout (same key) create exactly one order", async () => {
  const store = seed();
  const h = handlerFor(store);
  const body = { action: "placeOrder", idempotencyKey: "idem-key-0000000005", order: orderInput() };
  const results = await Promise.all(Array.from({ length: 10 }, () => call(h, body)));
  assert.ok(results.every((r) => r.status === 200 || r.status === 201));
  assert.equal(new Set(results.map((r) => r.json.order.id)).size, 1);
  assert.equal(store.peekValue("orders").length, 1);
});

test("S2-6. Concurrent different orders are all kept, numbers unique, existing orders untouched", async () => {
  const existing = { id: "TL-1234", customerName: "Old", status: "delivered", items: [], createdAt: "2026-01-01T00:00:00.000Z" };
  const store = seed({ orders: env([existing]) });
  const h = handlerFor(store);
  const results = await Promise.all(
    Array.from({ length: 20 }, (_, i) =>
      call(h, {
        action: "placeOrder",
        idempotencyKey: `idem-key-concurrent-${String(i).padStart(4, "0")}`,
        order: orderInput({ items: [{ productId: "p2", quantity: 1, priceDZD: 2000 }], totalDZD: 2600 }),
      })
    )
  );
  assert.ok(results.every((r) => r.status === 201), JSON.stringify(results.map((r) => r.status)));
  const stored = store.peekValue("orders");
  assert.equal(stored.length, 21);
  assert.equal(new Set(stored.map((o: any) => o.id)).size, 21);
  assert.deepEqual(stored.find((o: any) => o.id === "TL-1234"), existing);
});

test("S2-7. Insert-only: an order can never overwrite an existing one, even reusing its number", async () => {
  const existing = { id: "TL-ABC123", customerName: "Original", totalDZD: 5, status: "confirmed", items: [] };
  const store = seed({ orders: env([existing]) });
  const h = handlerFor(store);
  const res = await call(h, {
    action: "appendOrder", // legacy action name from cached clients
    order: { ...orderInput(), id: "TL-ABC123", customerName: "Attacker" },
  });
  assert.equal(res.status, 201);
  assert.notEqual(res.json.order.id, "TL-ABC123");
  const stored = store.peekValue("orders");
  assert.equal(stored.length, 2);
  assert.deepEqual(stored.find((o: any) => o.id === "TL-ABC123"), existing);
});

test("S2-8. Invalid input is refused and nothing is stored", async () => {
  const store = seed();
  const h = handlerFor(store);
  const cases = [
    orderInput({ customerPhone: "12" }),
    orderInput({ items: [] }),
    orderInput({ items: [{ productId: "p1", quantity: 0, priceDZD: 100000 }] }),
    orderInput({ items: [{ productId: "p1", quantity: 1.5, priceDZD: 100000 }] }),
    orderInput({ wilaya: { code: 99 } }),
  ];
  for (const order of cases) {
    const r = await call(h, { action: "placeOrder", idempotencyKey: "idem-key-0000000008", order });
    assert.equal(r.status, 400, JSON.stringify(order));
  }
  const unknown = await call(h, {
    action: "placeOrder",
    order: orderInput({ items: [{ productId: "nope", quantity: 1, priceDZD: 1 }] }),
  });
  assert.equal(unknown.status, 409);
  assert.equal(unknown.json.code, "PRODUCT_UNAVAILABLE");
  assert.equal(store.peek("orders"), null);
});

test("S2-9. Staff orders go through the same server rules and start pending review", async () => {
  const store = seed();
  const h = handlerFor(store);
  const token = await loginToken(h, "orders-pass-123");
  const res = await call(
    h,
    { action: "placeOrder", idempotencyKey: "idem-key-0000000009", order: orderInput() },
    { token }
  );
  assert.equal(res.status, 201);
  assert.match(res.json.order.statusHistory[0].changedBy, /Test emp-orders/);
  assert.ok(Array.isArray(res.json.orders));
  assert.equal(res.json.order.status, "new");
  assert.equal(store.peekValue("products").find((p: any) => p.id === "p1").stock, 5);
});

test("S2-10. Generic staff writes cannot create orders or alter server-owned fields, and never lose a concurrent new order", async () => {
  const store = seed();
  const h = handlerFor(store);
  const token = await loginToken(h, "orders-pass-123");
  const placed = await call(h, { action: "placeOrder", idempotencyKey: "idem-key-0000000010", order: orderInput() });
  const id = placed.json.order.id;

  // A staff client with a stale list (it never saw the new order) saves orders.
  const staleWrite = await call(
    h,
    {
      key: "orders",
      value: [{ id: "TL-FORGED", customerName: "Forged", totalDZD: 1, items: [], status: "new" }],
    },
    { token }
  );
  assert.equal(staleWrite.status, 200);
  let stored = store.peekValue("orders");
  assert.deepEqual(stored.map((o: any) => o.id), [id], "forged order dropped, placed order kept");

  // Updating the real order cannot rewrite its creation date or idempotency key.
  const original = stored[0];
  const edit = await call(
    h,
    {
      key: "orders",
      value: [{ ...original, status: "confirmed", createdAt: "2000-01-01T00:00:00.000Z", idempotencyKey: "x", updatedAt: new Date(Date.now() + 1000).toISOString() }],
    },
    { token }
  );
  assert.equal(edit.status, 200);
  stored = store.peekValue("orders");
  assert.equal(stored[0].status, "new", "status only changes through the orderStatus action");
  assert.equal(stored[0].createdAt, original.createdAt);
  assert.equal(stored[0].idempotencyKey, "idem-key-0000000010");
});

test("S2-11. Order tracking works with the new number; public reads never include orders", async () => {
  const h = handlerFor(seed());
  const placed = await call(h, { action: "placeOrder", idempotencyKey: "idem-key-0000000011", order: orderInput() });
  const id = placed.json.order.id as string;
  const tracked = await get(h, `?trackOrder=${id.toLowerCase()}&phone=0555123456`);
  assert.equal(tracked.json.order.id, id);
  assert.equal(tracked.json.order.totalPurchaseCostDZD, undefined);
  const pub = await get(h);
  assert.equal(pub.json.data.orders, undefined);
  const lk = pub.json.data.products.value.find((p: any) => p.id === "p3").digitalDetails;
  assert.equal(lk.licenseKeys, undefined, "license keys never public");
  assert.equal(pub.json.data.products.value[0].purchasePriceDZD, undefined);
});

test("S2-12. Order numbers are TL- plus 6 uppercase alphanumerics and avoid existing numbers", () => {
  const seen = new Set<string>();
  for (let i = 0; i < 5000; i++) {
    const c = generateOrderCode(seen);
    assert.match(c, ORDER_CODE_RE);
    assert.ok(!seen.has(c));
    seen.add(c);
  }
});

test("S2-13. Zero-stock products can be ordered (stock never goes negative)", async () => {
  const store = seed();
  const h = handlerFor(store);
  const res = await call(h, {
    action: "placeOrder",
    idempotencyKey: "idem-key-0000000013",
    order: orderInput({ items: [{ productId: "p2", quantity: 3, priceDZD: 2000 }], totalDZD: 6600 }),
  });
  assert.equal(res.status, 201);
  assert.equal(store.peekValue("products").find((p: any) => p.id === "p2").stock, 0);
});
