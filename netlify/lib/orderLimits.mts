// Limits on orders placed from the public checkout, against fake or spam
// orders: a few per connection per hour, and a few per phone number per day.
// Staff signed in to the admin panel are never limited.
import { createHash } from "node:crypto";

export const ORDER_LIMIT_PER_IP = 5;
export const ORDER_IP_WINDOW_MS = 60 * 60 * 1000; // 1 hour
export const ORDER_LIMIT_PER_PHONE = 3;
export const ORDER_PHONE_WINDOW_MS = 24 * 60 * 60 * 1000; // 24 hours

export interface LimitStoreLike {
  get(key: string, options?: { type?: "json"; consistency?: "strong" | "eventual" }): Promise<unknown>;
  setJSON(key: string, value: unknown): Promise<unknown>;
}

function keyFor(kind: "ip" | "phone", value: string): string {
  return `ord_${kind}_` + createHash("sha256").update(value, "utf8").digest("hex").slice(0, 32);
}

async function readTimes(store: LimitStoreLike | null, key: string, memory: Map<string, number[]>): Promise<number[]> {
  if (store) {
    try {
      const raw = await store.get(key, { type: "json", consistency: "strong" });
      if (raw && typeof raw === "object" && Array.isArray((raw as { times?: unknown }).times)) {
        return ((raw as { times: unknown[] }).times).filter((t): t is number => typeof t === "number");
      }
      return [];
    } catch {
      // fall through to memory
    }
  }
  return memory.get(key) || [];
}

async function writeTimes(store: LimitStoreLike | null, key: string, times: number[], memory: Map<string, number[]>): Promise<void> {
  memory.set(key, times);
  if (store) {
    try {
      await store.setJSON(key, { times });
    } catch {
      // memory copy stays
    }
  }
}

const memoryFallback = new Map<string, number[]>();

export function resetOrderLimitsMemoryForTests(): void {
  memoryFallback.clear();
}

export type OrderLimitCheck = { allowed: true } | { allowed: false; retryAfterSeconds: number; reason: "ip" | "phone" };

/** Whether one more order may be placed now from this connection and phone. */
export async function checkOrderLimits(
  store: LimitStoreLike | null,
  ip: string,
  phone: string,
  now: number
): Promise<OrderLimitCheck> {
  const ipTimes = (await readTimes(store, keyFor("ip", ip), memoryFallback)).filter((t) => now - t < ORDER_IP_WINDOW_MS);
  if (ipTimes.length >= ORDER_LIMIT_PER_IP) {
    const oldest = Math.min(...ipTimes);
    return { allowed: false, reason: "ip", retryAfterSeconds: Math.max(60, Math.ceil((oldest + ORDER_IP_WINDOW_MS - now) / 1000)) };
  }
  if (phone) {
    const phoneTimes = (await readTimes(store, keyFor("phone", phone), memoryFallback)).filter(
      (t) => now - t < ORDER_PHONE_WINDOW_MS
    );
    if (phoneTimes.length >= ORDER_LIMIT_PER_PHONE) {
      const oldest = Math.min(...phoneTimes);
      return {
        allowed: false,
        reason: "phone",
        retryAfterSeconds: Math.max(60, Math.ceil((oldest + ORDER_PHONE_WINDOW_MS - now) / 1000)),
      };
    }
  }
  return { allowed: true };
}

/** Counts one new order for this connection and phone. */
export async function recordOrderPlaced(store: LimitStoreLike | null, ip: string, phone: string, now: number): Promise<void> {
  const ipKey = keyFor("ip", ip);
  const ipTimes = (await readTimes(store, ipKey, memoryFallback)).filter((t) => now - t < ORDER_IP_WINDOW_MS);
  await writeTimes(store, ipKey, [...ipTimes, now], memoryFallback);
  if (phone) {
    const phoneKey = keyFor("phone", phone);
    const phoneTimes = (await readTimes(store, phoneKey, memoryFallback)).filter((t) => now - t < ORDER_PHONE_WINDOW_MS);
    await writeTimes(store, phoneKey, [...phoneTimes, now], memoryFallback);
  }
}

/** A hidden form field that people never fill in; automated scripts often do. */
export function isHoneypotFilled(body: Record<string, unknown>): boolean {
  const v = body.hp;
  return typeof v === "string" && v.trim().length > 0;
}
