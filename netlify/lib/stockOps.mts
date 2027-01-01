// ============================================================================
// ORDER ACCEPTANCE & STOCK OPERATIONS (Stage 4)
// ----------------------------------------------------------------------------
// - New orders start pending review (status "new", stockDeduction "pending").
// - Stock is deducted only when an employee with manage_orders (or a Super
//   Admin) accepts the order, never below zero. If a line exceeds the stock,
//   nothing changes unless the employee confirms the shortage: then only what is
//   there is taken, the missing quantity is recorded, and a cancellation puts back
//   exactly what was taken.
// - Every stock operation has an id recorded in a ledger stored next to the
//   products ("stockOps" in the products envelope), so a retry, a crash between
//   steps or a concurrent request can never apply the same operation twice.
// - Cancelling or returning a deducted order restores its stock once.
// ============================================================================

import { casUpdate, envelopeValue, type CasCapableStore } from "./cas.mts";
import { normalizeProductList } from "./products.mts";

export type DeductionStatus = "pending" | "deducting" | "deducted" | "restoring" | "restored";

export interface StockDeduction {
  status: DeductionStatus;
  cycle: number;
  updatedAt?: string;
  by?: string;
  lockedAt?: number;
  legacy?: boolean;
  /** Quantities accepted beyond the stock, still to be supplied. */
  missing?: Record<string, number>;
}

export interface StockLine {
  productId: string;
  delta: number; // negative = take out of stock, positive = put back
}

export interface Shortage {
  productId: string;
  name: string;
  requested: number;
  available: number;
}

export const ACCEPTED_STATUSES = new Set([
  "confirmed",
  "preparing",
  "ready_shipping",
  "shipped",
  "out_for_delivery",
  "delivered",
]);
export const DELIVERY_STATUSES = new Set(["ready_shipping", "shipped", "out_for_delivery", "delivered", "returned"]);
export const ALL_ORDER_STATUSES = new Set(["new", ...ACCEPTED_STATUSES, "cancelled", "returned"]);
const STOCK_OPS_LEDGER_LIMIT = 5000;
const LOCK_STALE_MS = 60_000;

type Rec = Record<string, unknown>;

/**
 * Orders created before Stage 4 had their stock deducted at submission. They
 * carry no stockDeduction: treat them as deducted (or restored once cancelled).
 */
export function deductionOf(order: Rec): StockDeduction {
  const sd = order.stockDeduction as StockDeduction | undefined;
  if (sd && typeof sd === "object" && typeof sd.status === "string") {
    return { ...sd, cycle: Number(sd.cycle) || 0 };
  }
  const cancelled = order.status === "cancelled" || order.status === "returned";
  return { status: cancelled ? "restored" : "deducted", cycle: 0, legacy: true };
}

function orderLines(order: Rec, sign: -1 | 1): StockLine[] {
  const items = Array.isArray(order.items) ? (order.items as Rec[]) : [];
  const byId = new Map<string, number>();
  for (const it of items) {
    const id = typeof it?.productId === "string" ? it.productId : "";
    const q = Math.max(0, Math.floor(Number(it?.quantity) || 0));
    if (id && q > 0) byId.set(id, (byId.get(id) || 0) + q);
  }
  return [...byId].map(([productId, q]) => ({ productId, delta: sign * q }));
}

/**
 * Applies a set of stock changes exactly once (identified by `opId`).
 * With `requireSufficient`, a removal that exceeds available stock aborts the
 * whole operation and nothing is written.
 */
export async function applyStockOperation(
  store: CasCapableStore,
  args: {
    opId: string;
    lines: StockLine[];
    requireSufficient: boolean;
    /** Accept a shortage: take what is there and record what is missing. */
    allowShortage?: boolean;
    /** For a restore: the deduction it reverses, so only what was taken comes back. */
    reverses?: string;
    movementType: string;
    reason: string;
    performedBy: string;
    orderId?: string;
    now: number;
  }
): Promise<
  { ok: true; applied: boolean; products: Rec[]; missing: Record<string, number> } | { ok: false; shortages: Shortage[] }
> {
  const iso = new Date(args.now).toISOString();
  const outcome = await casUpdate<
    | { ok: true; applied: boolean; products: Rec[]; moves: Rec[]; missing: Record<string, number> }
    | { ok: false; shortages: Shortage[] }
  >(store, "products", (current) => {
    const envelope: Rec = current && typeof current === "object" ? { ...(current as Rec) } : {};
    const list = envelopeValue(current);
    const products = Array.isArray(list) ? (list as Rec[]) : [];
    const ledger = Array.isArray(envelope.stockOps) ? (envelope.stockOps as string[]) : [];
    const shortfalls = { ...((envelope.stockShortfalls as Record<string, Record<string, number>>) || {}) };
    if (ledger.includes(args.opId)) {
      const missing = shortfalls[args.opId] || {};
      return { write: false, result: { ok: true, applied: false, products, moves: [], missing } };
    }

    const byId = new Map(products.map((p) => [String(p.id), p]));
    const shortages: Shortage[] = [];
    for (const line of args.lines) {
      const p = byId.get(line.productId);
      const stock = p && typeof p.stock === "number" ? (p.stock as number) : 0;
      if (args.requireSufficient && line.delta < 0 && (!p || stock < -line.delta)) {
        shortages.push({
          productId: line.productId,
          name: p ? String(p.name || line.productId) : line.productId,
          requested: -line.delta,
          available: p ? Math.max(0, stock) : 0,
        });
      }
    }
    if (shortages.length > 0 && !args.allowShortage) return { write: false, result: { ok: false, shortages } };
    const missing = Object.fromEntries(shortages.map((s) => [s.productId, s.requested - s.available]));
    if (shortages.length > 0) shortfalls[args.opId] = missing;
    const neverTaken = (args.reverses && shortfalls[args.reverses]) || {};
    if (args.reverses) delete shortfalls[args.reverses];

    const moves: Rec[] = [];
    const deltas = new Map(args.lines.map((l) => [l.productId, l.delta - (neverTaken[l.productId] || 0)]));
    const next = products.map((p) => {
      const delta = deltas.get(String(p.id));
      if (delta === undefined || delta === 0) return p;
      const prevStock = typeof p.stock === "number" ? (p.stock as number) : 0;
      const newStock = Math.max(0, prevStock + delta);
      moves.push({
        id: `mov-${args.opId}-${String(p.id)}`,
        productId: p.id,
        productName: p.name || "Produit",
        sku: p.sku || "N/A",
        type: args.movementType,
        quantityChange: newStock - prevStock,
        previousStock: prevStock,
        newStock,
        ...(args.orderId ? { orderId: args.orderId } : {}),
        reason: args.reason,
        performedBy: args.performedBy,
        createdAt: iso,
      });
      return { ...p, stock: newStock, updatedAt: iso };
    });

    const value = normalizeProductList(next, iso) as Rec[];
    return {
      write: true,
      value: {
        ...envelope,
        updatedAt: args.now,
        value,
        stockOps: [args.opId, ...ledger].slice(0, STOCK_OPS_LEDGER_LIMIT),
        stockShortfalls: shortfalls,
      },
      result: { ok: true, applied: true, products: value, moves, missing },
    };
  });

  if (!outcome.ok) return outcome;
  if (outcome.moves.length > 0) {
    await casUpdate<null>(store, "inventoryMovements", (current) => {
      const list = envelopeValue(current);
      const existing = Array.isArray(list) ? (list as Rec[]) : [];
      const seen = new Set(existing.map((m) => String(m.id)));
      const fresh = outcome.moves.filter((m) => !seen.has(String(m.id)));
      if (fresh.length === 0) return { write: false, result: null };
      return { write: true, value: { updatedAt: args.now, value: [...fresh, ...existing].slice(0, 5000) }, result: null };
    });
  }
  return { ok: true, applied: outcome.applied, products: outcome.products, missing: outcome.missing };
}

export interface TransitionActor {
  name: string;
  canAccept: boolean; // manage_orders or Super Admin
  canDeliver: boolean; // manage_delivery
}

export type TransitionResult =
  | { ok: true; order: Rec; orders: Rec[]; products?: Rec[]; changed: boolean }
  | { ok: false; status: number; code: string; error: string; shortages?: Shortage[] };

/** Read-modify-write of one order inside the orders list (CAS). */
async function updateOrder(
  store: CasCapableStore,
  orderId: string,
  mutate: (order: Rec) => { order: Rec } | { error: TransitionResult },
  now: number
): Promise<{ order: Rec; orders: Rec[] } | { error: TransitionResult }> {
  return casUpdate<{ order: Rec; orders: Rec[] } | { error: TransitionResult }>(store, "orders", (current) => {
    const list = envelopeValue(current);
    const orders = Array.isArray(list) ? (list as Rec[]) : [];
    const idx = orders.findIndex((o) => o && o.id === orderId);
    if (idx < 0) {
      return {
        write: false,
        result: { error: { ok: false, status: 404, code: "NOT_FOUND", error: "Order not found" } as TransitionResult },
      };
    }
    const res = mutate(orders[idx]);
    if ("error" in res) return { write: false, result: res };
    const next = orders.slice();
    next[idx] = res.order;
    return { write: true, value: { updatedAt: now, value: next }, result: { order: res.order, orders: next } };
  });
}

function withStatus(order: Rec, status: string, actor: string, iso: string, note?: string): Rec {
  if (order.status === status) return order;
  const history = Array.isArray(order.statusHistory) ? (order.statusHistory as Rec[]) : [];
  return {
    ...order,
    status,
    statusHistory: [...history, { status, changedAt: iso, changedBy: actor, ...(note ? { note } : {}) }],
    updatedAt: iso,
  };
}

/**
 * Changes an order's status, deducting stock on acceptance and restoring it on
 * cancellation/return, each exactly once.
 */
export async function transitionOrderStatus(
  store: CasCapableStore,
  args: { orderId: string; target: string; note?: string; actor: TransitionActor; allowShortage?: boolean; now: number }
): Promise<TransitionResult> {
  const { orderId, target, actor, now } = args;
  const iso = new Date(now).toISOString();
  const note = typeof args.note === "string" ? args.note.slice(0, 500) : undefined;
  if (!ALL_ORDER_STATUSES.has(target)) {
    return { ok: false, status: 400, code: "INVALID_STATUS", error: "Unknown order status" };
  }
  if (!actor.canAccept && !actor.canDeliver) {
    return { ok: false, status: 403, code: "FORBIDDEN", error: "Forbidden: manage_orders permission required" };
  }

  const ordersRaw = await (store.getWithMetadata
    ? store.getWithMetadata("orders", { type: "json", consistency: "strong" }).then((r) => (r ? r.data : null))
    : store.get("orders", { type: "json", consistency: "strong" }));
  const current = (Array.isArray(envelopeValue(ordersRaw)) ? (envelopeValue(ordersRaw) as Rec[]) : []).find(
    (o) => o && o.id === orderId
  );
  if (!current) return { ok: false, status: 404, code: "NOT_FOUND", error: "Order not found" };

  const sd = deductionOf(current);
  const wantsAccepted = ACCEPTED_STATUSES.has(target);
  const wantsReleased = target === "cancelled" || target === "returned" || target === "new";

  // Delivery staff may only move orders that were already accepted, along the delivery flow.
  if (!actor.canAccept) {
    if (!DELIVERY_STATUSES.has(target) || sd.status !== "deducted") {
      return {
        ok: false,
        status: 403,
        code: "FORBIDDEN",
        error: "Only employees with manage_orders can accept, reopen or cancel orders",
      };
    }
  }

  // ---- Acceptance: deduct stock once --------------------------------------------------
  if (wantsAccepted && sd.status !== "deducted") {
    if (sd.status === "deducting" || sd.status === "restoring") {
      const stale = !sd.lockedAt || now - sd.lockedAt > LOCK_STALE_MS;
      if (!stale) {
        return { ok: false, status: 409, code: "IN_PROGRESS", error: "This order is already being processed" };
      }
    }
    // A pending restore must finish before a new acceptance cycle starts.
    if (sd.status === "restoring") {
      const r = await finishRestore(store, current, sd, actor, now, note, current.status as string);
      if (!r.ok) return r;
      return transitionOrderStatus(store, args);
    }
    const lock = await updateOrder(
      store,
      orderId,
      (o) => {
        const cur = deductionOf(o);
        if (cur.status === "deducted") return { order: o }; // someone else finished first
        const busy = cur.status === "deducting" || cur.status === "restoring";
        if (busy && cur.lockedAt && now - cur.lockedAt <= LOCK_STALE_MS) {
          return { error: { ok: false, status: 409, code: "IN_PROGRESS", error: "This order is already being processed" } };
        }
        // Taking over a stale "deducting" lock keeps its cycle so its ledger entry is reused.
        const cycle = cur.status === "restored" ? cur.cycle + 1 : cur.cycle;
        return {
          order: { ...o, stockDeduction: { status: "deducting", cycle, lockedAt: now, by: actor.name, updatedAt: iso } },
        };
      },
      now
    );
    if ("error" in lock) return lock.error;
    const locked = deductionOf(lock.order);
    if (locked.status === "deducted") return transitionOrderStatus(store, args);
    const cycle = locked.cycle;

    const op = await applyStockOperation(store, {
      opId: `deduct:${orderId}:${cycle}`,
      lines: orderLines(current, -1),
      requireSufficient: true,
      allowShortage: args.allowShortage === true,
      movementType: "out_sale",
      reason: `Acceptation de la commande ${orderId}`,
      performedBy: actor.name,
      orderId,
      now,
    });
    if (!op.ok) {
      // Release the lock: the order stays pending review, nothing was deducted.
      await updateOrder(
        store,
        orderId,
        (o) => ({ order: { ...o, stockDeduction: { status: sd.status === "restored" ? "restored" : "pending", cycle: sd.cycle, updatedAt: iso } } }),
        now
      );
      return {
        ok: false,
        status: 409,
        code: "INSUFFICIENT_STOCK",
        error: "Not enough stock to accept this order. Nothing was deducted.",
        shortages: op.shortages,
      };
    }
    const done = await updateOrder(
      store,
      orderId,
      (o) => ({
        order: withStatus(
          {
            ...o,
            stockDeduction: {
              status: "deducted",
              cycle,
              by: actor.name,
              updatedAt: iso,
              ...(Object.keys(op.missing).length > 0 ? { missing: op.missing } : {}),
            },
          },
          target,
          actor.name,
          iso,
          note
        ),
      }),
      now
    );
    if ("error" in done) return done.error;
    return { ok: true, order: done.order, orders: done.orders, products: op.products, changed: true };
  }

  // ---- Cancellation / return / reopening: restore stock once --------------------------
  if (wantsReleased && (sd.status === "deducted" || sd.status === "restoring")) {
    return finishRestore(store, current, sd, actor, now, note, target);
  }

  // ---- Plain status change (no stock effect) ------------------------------------------
  const plain = await updateOrder(
    store,
    orderId,
    (o) => {
      let next = withStatus(o, target, actor.name, iso, note);
      // Reopening a cancelled order starts a new pending-review cycle.
      if (target === "new") {
        const cur = deductionOf(o);
        if (cur.status === "restored") next = { ...next, stockDeduction: { status: "pending", cycle: cur.cycle + 1, updatedAt: iso } };
      }
      return { order: next };
    },
    now
  );
  if ("error" in plain) return plain.error;
  return { ok: true, order: plain.order, orders: plain.orders, changed: plain.order !== current };
}

async function finishRestore(
  store: CasCapableStore,
  current: Rec,
  sd: StockDeduction,
  actor: TransitionActor,
  now: number,
  note: string | undefined,
  target: string
): Promise<TransitionResult> {
  const orderId = String(current.id);
  const iso = new Date(now).toISOString();
  const lock = await updateOrder(
    store,
    orderId,
    (o) => {
      const cur = deductionOf(o);
      if (cur.status !== "deducted" && cur.status !== "restoring") return { order: o };
      return { order: { ...o, stockDeduction: { ...cur, legacy: undefined, status: "restoring", lockedAt: now, updatedAt: iso } } };
    },
    now
  );
  if ("error" in lock) return lock.error;
  const cur = deductionOf(lock.order);
  if (cur.status !== "restoring") return transitionOrderStatus(store, { orderId, target, note, actor, now });

  const op = await applyStockOperation(store, {
    opId: `restore:${orderId}:${sd.cycle}`,
    reverses: `deduct:${orderId}:${sd.cycle}`,
    lines: orderLines(current, 1),
    requireSufficient: false,
    movementType: "return_customer",
    reason: `Retour/Annulation de la commande ${orderId}`,
    performedBy: actor.name,
    orderId,
    now,
  });
  if (!op.ok) return { ok: false, status: 500, code: "RESTORE_FAILED", error: "Stock restore failed" };

  const done = await updateOrder(
    store,
    orderId,
    (o) => {
      const restoredCycle = sd.cycle;
      const deduction: StockDeduction =
        target === "new"
          ? { status: "pending", cycle: restoredCycle + 1, updatedAt: iso }
          : { status: "restored", cycle: restoredCycle, by: actor.name, updatedAt: iso };
      return { order: withStatus({ ...o, stockDeduction: deduction }, target, actor.name, iso, note) };
    },
    now
  );
  if ("error" in done) return done.error;
  return { ok: true, order: done.order, orders: done.orders, products: op.products, changed: true };
}

/** Manual stock adjustment (restock, damage, correction) applied server-side once. */
export async function adjustStock(
  store: CasCapableStore,
  args: { opId: string; productId: string; quantityChange: number; type: string; reason: string; performedBy: string; now: number }
) {
  return applyStockOperation(store, {
    opId: `adjust:${args.opId}`,
    lines: [{ productId: args.productId, delta: args.quantityChange }],
    requireSufficient: false,
    movementType: args.type,
    reason: args.reason,
    performedBy: args.performedBy,
    now: args.now,
  });
}
