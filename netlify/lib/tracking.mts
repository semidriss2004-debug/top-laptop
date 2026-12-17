// Public order tracking: the customer needs the order code AND the phone number
// used for the order, and sees only the status steps, never staff notes or names.
import { normalizeAlgerianPhone } from "./phone.mts";

type Rec = Record<string, unknown>;

function samePhone(a: unknown, b: string): boolean {
  const na = normalizeAlgerianPhone(typeof a === "string" ? a : "");
  if (na && b) return na === b;
  // Older orders may hold a number that is not in the strict format: compare digits.
  const da = typeof a === "string" ? a.replace(/\D+/g, "") : "";
  const db = b.replace(/\D+/g, "");
  return da.length >= 9 && db.length >= 9 && da.slice(-9) === db.slice(-9);
}

export function findTrackedOrder(orders: unknown, code: string, phone: string): Rec | null {
  const wanted = code.trim().toUpperCase();
  const phoneNorm = normalizeAlgerianPhone(phone) || phone.replace(/\D+/g, "");
  if (!wanted || phoneNorm.replace(/\D+/g, "").length < 9) return null;
  const list = Array.isArray(orders) ? (orders as Rec[]) : [];
  const match = list.find(
    (o) => o && typeof o.id === "string" && o.id.toUpperCase() === wanted && samePhone(o.customerPhone, phoneNorm)
  );
  return match || null;
}

export function publicTrackingView(order: Rec): Rec {
  const history = Array.isArray(order.statusHistory) ? (order.statusHistory as Rec[]) : [];
  return {
    id: order.id,
    status: order.status,
    deliveryCompanyName: order.deliveryCompanyName,
    wilaya: order.wilaya,
    commune: order.commune,
    // Only the step and its time: staff notes and names stay private.
    statusHistory: history
      .filter((h) => h && typeof h.status === "string")
      .map((h) => ({ status: h.status, changedAt: h.changedAt })),
    createdAt: order.createdAt,
  };
}
