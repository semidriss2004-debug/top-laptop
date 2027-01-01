import assert from "node:assert/strict";
import test from "node:test";
import { createStoreDataHandler } from "../netlify/functions/store-data.mts";
import { computeFinancialReport, FINANCE_KEYS } from "../netlify/lib/finance.mts";
import { CasMemStore, call, employee, env, get, loginToken, setupTestEnv } from "./helpers/testkit.mts";

const order = (id: string, createdAt: string, status: string, total: number, cost: number) => ({
  id, createdAt, status, totalDZD: total, totalPurchaseCostDZD: cost, items: [], statusHistory: [],
});

function seed() {
  return new CasMemStore({
    products: env([{ id: "p1", name: "P", priceDZD: 1000, purchasePriceDZD: 600, stock: 5, status: "available" }]),
    orders: env([
      order("TL-A00001", "2026-11-05T10:00:00.000Z", "delivered", 100000, 70000),
      order("TL-A00002", "2026-11-20T10:00:00.000Z", "new", 20000, 15000),
      order("TL-A00003", "2026-11-21T10:00:00.000Z", "cancelled", 50000, 40000),
      order("TL-A00004", "2026-10-30T10:00:00.000Z", "delivered", 99999, 1),
    ]),
    employees: env([
      employee("emp-sa", "SUPER_ADMIN", "super-admin-pass"),
      employee("emp-acc", "ACCOUNTANT", "accountant-pass", ["view_costs_profits", "view_analytics", "manage_orders", "manage_products", "manage_inventory"]),
      employee("emp-sales", "SALES_AGENT", "sales-pass-123", ["manage_orders"]),
    ]),
  });
}
const h = (s: CasMemStore) => createStoreDataHandler({ store: s as any, rateLimitStore: new CasMemStore() as any });

test.beforeEach(setupTestEnv);

test("S8-1. Accountant and Super Admin can view finance; other employees and the public cannot", async () => {
  const s = seed();
  const acc = await loginToken(h(s), "accountant-pass");
  const sales = await loginToken(h(s), "sales-pass-123");
  const r = await call(h(s), { action: "financeGet", from: "2026-11-01", to: "2026-11-30" }, { token: acc });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.ok(r.json.report);
  assert.equal((await call(h(s), { action: "financeGet" }, { token: sales })).status, 403);
  assert.equal((await call(h(s), { action: "financeGet" })).status, 401);
  // Finance keys are never exposed through the generic API
  const sa = await loginToken(h(s), "super-admin-pass");
  const read = await get(h(s), "", sa);
  for (const k of Object.values(FINANCE_KEYS)) assert.equal(read.json.data[k], undefined);
  assert.equal((await call(h(s), { key: FINANCE_KEYS.ads, value: [] }, { token: sa })).status, 400);
});

test("S8-2. The accountant can never modify prices or inventory, even with those permissions", async () => {
  const s = seed();
  const acc = await loginToken(h(s), "accountant-pass");
  const products = s.peekValue("products").map((p: any) => ({ ...p, priceDZD: 1 }));
  assert.equal((await call(h(s), { key: "products", value: products }, { token: acc })).status, 403);
  assert.equal(
    (await call(h(s), { action: "adjustStock", opId: "acc-adjust-00001", productId: "p1", quantityChange: 5, type: "in_restock" }, { token: acc })).status,
    403
  );
  assert.equal((await call(h(s), { action: "productSetDiscontinued", productId: "p1", discontinued: true }, { token: acc })).status, 403);
  assert.equal((await call(h(s), { key: "inventoryMovements", value: [{ id: "m1" }] }, { token: acc })).status, 403);
  // Accepting an order moves stock: refused for the accountant role
  assert.equal((await call(h(s), { action: "orderStatus", orderId: "TL-A00002", status: "confirmed" }, { token: acc })).status, 403);
  const p1 = s.peekValue("products")[0];
  assert.equal(p1.priceDZD, 1000);
  assert.equal(p1.stock, 5);
});

test("S8-3. Advertising expenses: Facebook, Instagram or TikTok, positive amount, valid date", async () => {
  const s = seed();
  const acc = await loginToken(h(s), "accountant-pass");
  const ok = await call(h(s), { action: "financeRecordAdExpense", platform: "facebook", amountDZD: 15000, date: "2026-11-10" }, { token: acc });
  assert.equal(ok.status, 200, JSON.stringify(ok.json));
  for (const bad of [
    { platform: "google", amountDZD: 100, date: "2026-11-10" },
    { platform: "tiktok", amountDZD: -5, date: "2026-11-10" },
    { platform: "tiktok", amountDZD: 10.5, date: "2026-11-10" },
    { platform: "tiktok", amountDZD: 100, date: "10/11/2026" },
  ]) {
    assert.equal((await call(h(s), { action: "financeRecordAdExpense", ...bad }, { token: acc })).status, 400, JSON.stringify(bad));
  }
  const sales = await loginToken(h(s), "sales-pass-123");
  assert.equal((await call(h(s), { action: "financeRecordAdExpense", platform: "tiktok", amountDZD: 1, date: "2026-11-10" }, { token: sales })).status, 403);
  assert.equal(s.peekValue(FINANCE_KEYS.ads).length, 1);
});

test("S8-4. Salary configuration is Super Admin only; payments are recorded once per employee per month", async () => {
  const s = seed();
  const acc = await loginToken(h(s), "accountant-pass");
  const sa = await loginToken(h(s), "super-admin-pass");
  assert.equal((await call(h(s), { action: "financeSetSalary", employeeId: "emp-sales", monthlySalaryDZD: 45000 }, { token: acc })).status, 403);
  assert.equal((await call(h(s), { action: "financeSetSalary", employeeId: "emp-sales", monthlySalaryDZD: 45000 }, { token: sa })).status, 200);
  assert.equal(s.peekValue(FINANCE_KEYS.salaryConfig)[0].monthlySalaryDZD, 45000);

  const pay = { action: "financeRecordSalaryPayment", employeeId: "emp-sales", period: "2026-11", amountDZD: 45000, date: "2026-11-30" };
  assert.equal((await call(h(s), pay, { token: acc })).status, 200);
  const dup = await call(h(s), { ...pay, date: "2026-12-01" }, { token: acc });
  assert.equal(dup.status, 409, "no double counting");
  // Concurrent double submission still records only one payment
  await Promise.all([
    call(h(s), { ...pay, period: "2026-12", date: "2026-12-31" }, { token: acc }),
    call(h(s), { ...pay, period: "2026-12", date: "2026-12-31" }, { token: acc }),
  ]);
  assert.equal(s.peekValue(FINANCE_KEYS.salaryPayments).filter((p: any) => p.period === "2026-12").length, 1);
  const sales = await loginToken(h(s), "sales-pass-123");
  assert.equal((await call(h(s), { ...pay, period: "2027-01" }, { token: sales })).status, 403);
});

test("S8-5. Report: revenue, purchase costs, gross profit, advertising, salaries, other expenses, net profit", async () => {
  const s = seed();
  const acc = await loginToken(h(s), "accountant-pass");
  const sa = await loginToken(h(s), "super-admin-pass");
  await call(h(s), { action: "financeRecordAdExpense", platform: "facebook", amountDZD: 5000, date: "2026-11-02" }, { token: acc });
  await call(h(s), { action: "financeRecordAdExpense", platform: "tiktok", amountDZD: 3000, date: "2026-11-15" }, { token: acc });
  await call(h(s), { action: "financeRecordAdExpense", platform: "instagram", amountDZD: 7777, date: "2026-12-01" }, { token: acc });
  await call(h(s), { action: "financeRecordOtherExpense", label: "Loyer", amountDZD: 10000, date: "2026-11-01" }, { token: acc });
  await call(h(s), { action: "financeSetSalary", employeeId: "emp-sales", monthlySalaryDZD: 2000 }, { token: sa });
  await call(h(s), { action: "financeRecordSalaryPayment", employeeId: "emp-sales", period: "2026-11", amountDZD: 2000, date: "2026-11-30" }, { token: acc });

  const r = await call(h(s), { action: "financeReport", from: "2026-11-01", to: "2026-11-30" }, { token: acc });
  assert.equal(r.status, 200);
  assert.deepEqual(r.json.report, {
    from: "2026-11-01",
    to: "2026-11-30",
    ordersCount: 2,
    revenueDZD: 120000,
    pendingReviewRevenueDZD: 20000,
    deliveryFeesDZD: 0,
    purchaseCostsDZD: 85000,
    grossProfitDZD: 35000,
    advertisingDZD: 8000,
    advertisingByPlatformDZD: { facebook: 5000, instagram: 0, tiktok: 3000 },
    salariesDZD: 2000,
    otherExpensesDZD: 10000,
    netProfitDZD: 35000 - 8000 - 2000 - 10000,
  });
});

test("S8-6. Report arithmetic counts each entry once and respects period bounds", () => {
  const rep = computeFinancialReport({
    orders: [order("a", "2026-01-31T23:59:59.000Z", "shipped", 10, 4), order("b", "2026-02-01T00:00:00.000Z", "returned", 99, 1)],
    ads: [{ platform: "facebook", amountDZD: 1, date: "2026-01-31" }],
    other: [],
    salaryPayments: [{ amountDZD: 2, date: "2026-02-01" }],
    from: "2026-01-01",
    to: "2026-01-31",
  });
  assert.equal(rep.revenueDZD, 10);
  assert.equal(rep.salariesDZD, 0);
  assert.equal(rep.netProfitDZD, 10 - 4 - 1);
});
