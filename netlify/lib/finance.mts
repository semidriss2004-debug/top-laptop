// ============================================================================
// FINANCE: ADVERTISING, OTHER EXPENSES, SALARIES, REPORTS (Stage 8)
// ----------------------------------------------------------------------------
// - Viewing finance: Super Admin, the ACCOUNTANT role, or view_finance.
// - Recording advertising / other expenses: Super Admin, ACCOUNTANT, or
//   record_expenses. Recording salary payments: Super Admin, ACCOUNTANT, or
//   record_salaries. Salary configuration: Super Admin only.
// - One salary payment per employee per month (no double counting).
// - Report (same revenue rule as the existing Analytics view): revenue and
//   purchase cost of orders created in the period that are not cancelled or
//   returned; gross profit = revenue − purchase cost; then advertising,
//   salaries (by payment date) and other expenses (by date) are subtracted,
//   each shown separately, giving net profit.
// - Finance data lives in dedicated keys that the generic API cannot read or
//   write; every change is a conditional (CAS) write.
// ============================================================================

import { randomBytes } from "node:crypto";
import { casUpdate, envelopeValue, type CasCapableStore } from "./cas.mts";
import type { AuthenticatedPrincipal } from "./security.mts";

export const FINANCE_KEYS = {
  ads: "financeAdExpenses",
  other: "financeOtherExpenses",
  salaryConfig: "financeSalaryConfig",
  salaryPayments: "financeSalaryPayments",
} as const;

export const AD_PLATFORMS = new Set(["facebook", "instagram", "tiktok"]);

type Rec = Record<string, unknown>;
type FinanceResult = { ok: true; data: Rec } | { ok: false; status: number; error: string };
const fail = (status: number, error: string): FinanceResult => ({ ok: false, status, error });

export function canViewFinance(p: AuthenticatedPrincipal): boolean {
  return p.isSuperAdmin || p.employee.role === "ACCOUNTANT" || p.permissions.has("view_finance");
}
function canRecordExpenses(p: AuthenticatedPrincipal): boolean {
  return p.isSuperAdmin || p.employee.role === "ACCOUNTANT" || p.permissions.has("record_expenses");
}
function canRecordSalaries(p: AuthenticatedPrincipal): boolean {
  return p.isSuperAdmin || p.employee.role === "ACCOUNTANT" || p.permissions.has("record_salaries");
}

const DATE_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const PERIOD_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

function amount(v: unknown): number | null {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 && n <= 1_000_000_000 ? n : null;
}
function text(v: unknown, max: number): string {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}
function listOf(raw: unknown): Rec[] {
  const v = envelopeValue(raw);
  return Array.isArray(v) ? (v as Rec[]) : [];
}
function newId(prefix: string): string {
  return `${prefix}-${randomBytes(6).toString("hex")}`;
}

async function readAll(store: CasCapableStore) {
  const [ads, other, salaryConfig, salaryPayments] = await Promise.all(
    Object.values(FINANCE_KEYS).map((k) => store.get(k, { type: "json", consistency: "strong" }))
  );
  return {
    ads: listOf(ads),
    other: listOf(other),
    salaryConfig: listOf(salaryConfig),
    salaryPayments: listOf(salaryPayments),
  };
}

async function appendTo(store: CasCapableStore, key: string, now: number, entry: Rec, unique?: (e: Rec) => boolean) {
  return casUpdate<boolean>(store, key, (current) => {
    const list = listOf(current);
    if (unique && list.some(unique)) return { write: false, result: false };
    return { write: true, value: { updatedAt: now, value: [entry, ...list] }, result: true };
  });
}

async function removeFrom(store: CasCapableStore, key: string, now: number, id: string) {
  return casUpdate<boolean>(store, key, (current) => {
    const list = listOf(current);
    if (!list.some((e) => e.id === id)) return { write: false, result: false };
    return { write: true, value: { updatedAt: now, value: list.filter((e) => e.id !== id) }, result: true };
  });
}

function inRange(date: string, from: string, to: string): boolean {
  return date >= from && date <= to;
}

export function computeFinancialReport(args: {
  orders: Rec[];
  ads: Rec[];
  other: Rec[];
  salaryPayments: Rec[];
  from: string; // YYYY-MM-DD inclusive
  to: string; // YYYY-MM-DD inclusive
}) {
  const { from, to } = args;
  let revenue = 0;
  let purchaseCost = 0;
  let deliveryFees = 0;
  let pendingRevenue = 0;
  let ordersCount = 0;
  for (const o of args.orders) {
    const day = typeof o.createdAt === "string" ? o.createdAt.slice(0, 10) : "";
    if (!day || !inRange(day, from, to)) continue;
    if (o.status === "cancelled" || o.status === "returned") continue;
    // The delivery price goes to the delivery company: it is neither revenue nor profit.
    const deliveryFee = Number(o.deliveryFeeDZD) || 0;
    const total = (Number(o.totalDZD) || 0) - deliveryFee;
    deliveryFees += deliveryFee;
    revenue += total;
    purchaseCost += Number(o.totalPurchaseCostDZD) || 0;
    if (o.status === "new") pendingRevenue += total;
    ordersCount++;
  }
  const sumBy = (list: Rec[]) =>
    list.filter((e) => typeof e.date === "string" && inRange(e.date as string, from, to)).reduce((s, e) => s + (Number(e.amountDZD) || 0), 0);
  const adsByPlatform: Record<string, number> = { facebook: 0, instagram: 0, tiktok: 0 };
  for (const e of args.ads) {
    if (typeof e.date === "string" && inRange(e.date as string, from, to)) {
      const p = String(e.platform);
      adsByPlatform[p] = (adsByPlatform[p] || 0) + (Number(e.amountDZD) || 0);
    }
  }
  const advertising = sumBy(args.ads);
  const salaries = sumBy(args.salaryPayments);
  const otherExpenses = sumBy(args.other);
  const grossProfit = revenue - purchaseCost;
  return {
    from,
    to,
    ordersCount,
    revenueDZD: revenue,
    pendingReviewRevenueDZD: pendingRevenue,
    deliveryFeesDZD: deliveryFees,
    purchaseCostsDZD: purchaseCost,
    grossProfitDZD: grossProfit,
    advertisingDZD: advertising,
    advertisingByPlatformDZD: adsByPlatform,
    salariesDZD: salaries,
    otherExpensesDZD: otherExpenses,
    netProfitDZD: grossProfit - advertising - salaries - otherExpenses,
  };
}

export async function handleFinanceAction(
  store: CasCapableStore,
  principal: AuthenticatedPrincipal,
  body: Rec,
  now: number
): Promise<FinanceResult | null> {
  const action = typeof body.action === "string" ? body.action : "";
  if (!action.startsWith("finance")) return null;
  const by = principal.sanitizedEmployee.name;
  const iso = new Date(now).toISOString();

  if (action === "financeGet" || action === "financeReport") {
    if (!canViewFinance(principal)) return fail(403, "Forbidden: finance access required");
    const all = await readAll(store);
    const from = text(body.from, 10);
    const to = text(body.to, 10);
    let report: Rec | null = null;
    if (DATE_RE.test(from) && DATE_RE.test(to) && from <= to) {
      const orders = listOf(await store.get("orders", { type: "json", consistency: "strong" }));
      report = computeFinancialReport({ orders, ads: all.ads, other: all.other, salaryPayments: all.salaryPayments, from, to });
    } else if (action === "financeReport") {
      return fail(400, "Invalid period");
    }
    return { ok: true, data: { ...all, ...(report ? { report } : {}) } };
  }

  if (action === "financeRecordAdExpense" || action === "financeRecordOtherExpense") {
    if (!canRecordExpenses(principal)) return fail(403, "Forbidden: you cannot record expenses");
    const amt = amount(body.amountDZD);
    const date = text(body.date, 10);
    if (amt === null || !DATE_RE.test(date)) return fail(400, "A positive amount and a valid date are required");
    const isAd = action === "financeRecordAdExpense";
    const platform = text(body.platform, 20).toLowerCase();
    const label = text(body.label, 120);
    if (isAd && !AD_PLATFORMS.has(platform)) return fail(400, "Platform must be Facebook, Instagram or TikTok");
    if (!isAd && !label) return fail(400, "A description is required");
    const entry: Rec = {
      id: newId(isAd ? "ad" : "exp"),
      ...(isAd ? { platform } : { label }),
      amountDZD: amt,
      date,
      note: text(body.note, 300),
      createdBy: by,
      createdAt: iso,
    };
    await appendTo(store, isAd ? FINANCE_KEYS.ads : FINANCE_KEYS.other, now, entry);
    return { ok: true, data: { ...(await readAll(store)), entry } };
  }

  if (action === "financeDeleteExpense") {
    if (!canRecordExpenses(principal)) return fail(403, "Forbidden: you cannot change expenses");
    const key = body.kind === "ad" ? FINANCE_KEYS.ads : body.kind === "other" ? FINANCE_KEYS.other : "";
    if (!key) return fail(400, "Unknown expense kind");
    const removed = await removeFrom(store, key, now, text(body.id, 80));
    if (!removed) return fail(404, "Expense not found");
    return { ok: true, data: await readAll(store) };
  }

  if (action === "financeSetSalary") {
    if (!principal.isSuperAdmin) return fail(403, "Forbidden: only a Super Admin can configure salaries");
    const employeeId = text(body.employeeId, 80);
    const monthly = Number(body.monthlySalaryDZD);
    if (!employeeId || !Number.isInteger(monthly) || monthly < 0 || monthly > 1_000_000_000) {
      return fail(400, "Invalid salary");
    }
    const employees = listOf(await store.get("employees", { type: "json", consistency: "strong" }));
    const emp = employees.find((e) => e.id === employeeId);
    if (!emp) return fail(404, "Employee not found");
    await casUpdate<null>(store, FINANCE_KEYS.salaryConfig, (current) => {
      const list = listOf(current).filter((c) => c.employeeId !== employeeId);
      const entry = { employeeId, employeeName: emp.name, monthlySalaryDZD: monthly, updatedBy: by, updatedAt: iso };
      return { write: true, value: { updatedAt: now, value: [entry, ...list] }, result: null };
    });
    return { ok: true, data: await readAll(store) };
  }

  if (action === "financeRecordSalaryPayment") {
    if (!canRecordSalaries(principal)) return fail(403, "Forbidden: you cannot record salary payments");
    const employeeId = text(body.employeeId, 80);
    const period = text(body.period, 7);
    const date = text(body.date, 10);
    const amt = amount(body.amountDZD);
    if (!employeeId || !PERIOD_RE.test(period) || !DATE_RE.test(date) || amt === null) {
      return fail(400, "Employee, month (YYYY-MM), payment date and a positive amount are required");
    }
    const employees = listOf(await store.get("employees", { type: "json", consistency: "strong" }));
    const emp = employees.find((e) => e.id === employeeId);
    if (!emp) return fail(404, "Employee not found");
    const entry: Rec = {
      id: newId("sal"),
      employeeId,
      employeeName: emp.name,
      period,
      amountDZD: amt,
      date,
      note: text(body.note, 300),
      createdBy: by,
      createdAt: iso,
    };
    const added = await appendTo(
      store,
      FINANCE_KEYS.salaryPayments,
      now,
      entry,
      (e) => e.employeeId === employeeId && e.period === period
    );
    if (!added) return fail(409, `A salary payment for ${emp.name} for ${period} is already recorded`);
    return { ok: true, data: { ...(await readAll(store)), entry } };
  }

  if (action === "financeDeleteSalaryPayment") {
    if (!canRecordSalaries(principal)) return fail(403, "Forbidden: you cannot change salary payments");
    const removed = await removeFrom(store, FINANCE_KEYS.salaryPayments, now, text(body.id, 80));
    if (!removed) return fail(404, "Salary payment not found");
    return { ok: true, data: await readAll(store) };
  }

  return fail(400, "Unknown finance action");
}
