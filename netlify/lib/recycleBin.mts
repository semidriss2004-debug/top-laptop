// ============================================================================
// ORDERS RECYCLE BIN (Stage 6)
// ----------------------------------------------------------------------------
// - Only a Super Admin can delete orders. Deleting moves the order into the
//   "ordersRecycleBin" key (never readable through the generic API).
// - An order whose stock is deducted must be cancelled (stock restored) first.
// - Only a Super Admin can list, restore or permanently delete bin entries.
// - Entries are kept at most 20 days, then purged by a daily scheduled function
//   and opportunistically whenever the bin is touched. Purging is idempotent.
// - Moves between "orders" and the bin are done bin-first, so a crash can leave
//   an order temporarily in both places but never in neither.
// ============================================================================

import { casUpdate, envelopeValue, type CasCapableStore } from "./cas.mts";
import { deductionOf } from "./stockOps.mts";

export const RECYCLE_BIN_KEY = "ordersRecycleBin";
export const RECYCLE_RETENTION_MS = 20 * 24 * 60 * 60 * 1000;

type Rec = Record<string, unknown>;

export interface BinEntry {
  order: Rec;
  deletedAt: string;
  deletedBy: string;
  purgeAfter: string;
}

export type BinResult =
  | { ok: true; entries: BinEntry[]; orders?: Rec[]; purged?: number }
  | { ok: false; status: number; code: string; error: string };

const fail = (status: number, code: string, error: string): BinResult => ({ ok: false, status, code, error });

function listOf<T>(raw: unknown): T[] {
  const v = envelopeValue(raw);
  return Array.isArray(v) ? (v as T[]) : [];
}

function isExpired(e: BinEntry, now: number): boolean {
  const t = Date.parse(e.purgeAfter);
  return Number.isFinite(t) && t <= now;
}

/** Permanently removes expired entries (and, optionally, one specific order). */
export async function purgeRecycleBin(store: CasCapableStore, now: number, onlyOrderId?: string): Promise<number> {
  return casUpdate<number>(store, RECYCLE_BIN_KEY, (current) => {
    const entries = listOf<BinEntry>(current);
    const keep = entries.filter(
      (e) => !(onlyOrderId ? e?.order?.id === onlyOrderId : false) && !isExpired(e, now)
    );
    const removed = entries.length - keep.length;
    if (removed === 0) return { write: false, result: 0 };
    return { write: true, value: { updatedAt: now, value: keep }, result: removed };
  });
}

export async function listRecycleBin(store: CasCapableStore, now: number): Promise<BinResult> {
  await purgeRecycleBin(store, now);
  const raw = await store.get(RECYCLE_BIN_KEY, { type: "json", consistency: "strong" });
  return { ok: true, entries: listOf<BinEntry>(raw) };
}

export async function deleteOrderToBin(
  store: CasCapableStore,
  args: { orderId: string; actor: string; now: number }
): Promise<BinResult> {
  const { orderId, actor, now } = args;
  const ordersRaw = await store.get("orders", { type: "json", consistency: "strong" });
  const order = listOf<Rec>(ordersRaw).find((o) => o && o.id === orderId);
  if (!order) {
    // Already moved (retry): report the bin as it is.
    const inBin = listOf<BinEntry>(await store.get(RECYCLE_BIN_KEY, { type: "json", consistency: "strong" })).some(
      (e) => e?.order?.id === orderId
    );
    if (inBin) return listRecycleBin(store, now);
    return fail(404, "NOT_FOUND", "Order not found");
  }
  const sd = deductionOf(order);
  if (sd.status === "deducted" || sd.status === "deducting" || sd.status === "restoring") {
    return fail(409, "CANCEL_FIRST", "Cancel this order first: its stock is deducted and must be restored before deletion");
  }

  const iso = new Date(now).toISOString();
  // 1. Copy into the bin (idempotent by order id).
  await casUpdate<null>(store, RECYCLE_BIN_KEY, (current) => {
    const entries = listOf<BinEntry>(current).filter((e) => !isExpired(e, now));
    if (entries.some((e) => e?.order?.id === orderId)) return { write: false, result: null };
    const entry: BinEntry = {
      order,
      deletedAt: iso,
      deletedBy: actor,
      purgeAfter: new Date(now + RECYCLE_RETENTION_MS).toISOString(),
    };
    return { write: true, value: { updatedAt: now, value: [entry, ...entries] }, result: null };
  });

  // 2. Remove from the active orders, re-checking that it is still safe to delete.
  const removed = await casUpdate<{ ok: true; orders: Rec[] } | { ok: false }>(store, "orders", (current) => {
    const orders = listOf<Rec>(current);
    const live = orders.find((o) => o && o.id === orderId);
    if (!live) return { write: false, result: { ok: true, orders } };
    const liveSd = deductionOf(live);
    if (liveSd.status === "deducted" || liveSd.status === "deducting" || liveSd.status === "restoring") {
      return { write: false, result: { ok: false } };
    }
    const next = orders.filter((o) => !(o && o.id === orderId));
    return { write: true, value: { updatedAt: now, value: next }, result: { ok: true, orders: next } };
  });
  if (!removed.ok) {
    // The order was accepted meanwhile: undo the bin copy, nothing is deleted.
    await purgeRecycleBin(store, now, orderId);
    return fail(409, "CANCEL_FIRST", "This order was accepted meanwhile; cancel it before deleting");
  }
  const bin = await listRecycleBin(store, now);
  return bin.ok ? { ...bin, orders: removed.orders } : bin;
}

export async function restoreOrderFromBin(
  store: CasCapableStore,
  args: { orderId: string; now: number }
): Promise<BinResult> {
  const { orderId, now } = args;
  await purgeRecycleBin(store, now);
  const entry = listOf<BinEntry>(await store.get(RECYCLE_BIN_KEY, { type: "json", consistency: "strong" })).find(
    (e) => e?.order?.id === orderId
  );
  if (!entry) return fail(404, "NOT_FOUND", "This order is not in the Recycle Bin (it may have expired)");

  // 1. Put it back into the active orders (unchanged), unless already there.
  const restored = await casUpdate<Rec[]>(store, "orders", (current) => {
    const orders = listOf<Rec>(current);
    if (orders.some((o) => o && o.id === orderId)) return { write: false, result: orders };
    const next = [entry.order, ...orders];
    return { write: true, value: { updatedAt: now, value: next }, result: next };
  });
  // 2. Remove it from the bin.
  await purgeRecycleBin(store, now, orderId);
  const bin = await listRecycleBin(store, now);
  return bin.ok ? { ...bin, orders: restored } : bin;
}

export async function permanentlyDeleteFromBin(
  store: CasCapableStore,
  args: { orderId: string; now: number }
): Promise<BinResult> {
  const purged = await purgeRecycleBin(store, args.now, args.orderId);
  const bin = await listRecycleBin(store, args.now);
  return bin.ok ? { ...bin, purged } : bin;
}
