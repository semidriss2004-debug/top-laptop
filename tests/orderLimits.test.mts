import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import {
  checkOrderLimits,
  recordOrderPlaced,
  resetOrderLimitsMemoryForTests,
  isHoneypotFilled,
  ORDER_LIMIT_PER_IP,
  ORDER_LIMIT_PER_PHONE,
} from "../netlify/lib/orderLimits.mts";
import { normalizeAlgerianPhone } from "../netlify/lib/phone.mts";

function memStore() {
  const data = new Map<string, unknown>();
  return {
    data,
    async get(k: string) { return data.has(k) ? JSON.parse(JSON.stringify(data.get(k))) : null; },
    async setJSON(k: string, v: unknown) { data.set(k, v); },
  };
}

beforeEach(() => resetOrderLimitsMemoryForTests());

test("blocks a connection after the hourly limit, and frees it an hour later", async () => {
  const s = memStore();
  const t0 = 1_000_000_000;
  for (let i = 0; i < ORDER_LIMIT_PER_IP; i++) {
    assert.deepEqual(await checkOrderLimits(s, "1.1.1.1", `055500000${i}`, t0 + i), { allowed: true });
    await recordOrderPlaced(s, "1.1.1.1", `055500000${i}`, t0 + i);
  }
  const blocked = await checkOrderLimits(s, "1.1.1.1", "0666000000", t0 + 10);
  assert.equal(blocked.allowed, false);
  assert.equal((blocked as { reason: string }).reason, "ip");
  assert.deepEqual(await checkOrderLimits(s, "2.2.2.2", "0666000000", t0 + 10), { allowed: true });
  assert.deepEqual(await checkOrderLimits(s, "1.1.1.1", "0666000000", t0 + 60 * 60 * 1000 + 10), { allowed: true });
});

test("blocks a phone number after the daily limit, from any connection", async () => {
  const s = memStore();
  const t0 = 2_000_000_000;
  for (let i = 0; i < ORDER_LIMIT_PER_PHONE; i++) {
    await recordOrderPlaced(s, `10.0.0.${i}`, "0770123456", t0 + i);
  }
  const blocked = await checkOrderLimits(s, "10.0.0.99", "0770123456", t0 + 100);
  assert.equal(blocked.allowed, false);
  assert.equal((blocked as { reason: string }).reason, "phone");
});

test("honeypot", () => {
  assert.equal(isHoneypotFilled({ hp: "http://spam" }), true);
  assert.equal(isHoneypotFilled({ hp: "" }), false);
  assert.equal(isHoneypotFilled({}), false);
});

test("Algerian phone numbers", () => {
  assert.equal(normalizeAlgerianPhone("0555 12 34 56"), "0555123456");
  assert.equal(normalizeAlgerianPhone("+213 661 12 34 56"), "0661123456");
  assert.equal(normalizeAlgerianPhone("00213770123456"), "0770123456");
  assert.equal(normalizeAlgerianPhone("023 45 67 89"), "023456789");
  assert.equal(normalizeAlgerianPhone("055512345"), ""); // mobile with 9 digits
  assert.equal(normalizeAlgerianPhone("0855123456"), "");
  assert.equal(normalizeAlgerianPhone("05551234567"), "");
  assert.equal(normalizeAlgerianPhone(""), "");
});
