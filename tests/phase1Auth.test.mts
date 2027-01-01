// Phase 1 regression tests: login, session and the other public endpoints.
import test from "node:test";
import assert from "node:assert/strict";
import { createStoreDataHandler } from "../netlify/functions/store-data.mts";
import { resetMemoryRateLimitForTests } from "../netlify/lib/security.mts";
import { CasMemStore, call, employee, env, get, loginToken, setupTestEnv } from "./helpers/testkit.mts";

setupTestEnv();
const MIN = 60_000;
const seed = () =>
  new CasMemStore({
    products: env([]),
    employees: env([employee("sa", "SUPER_ADMIN", "super-admin-pass"), employee("old", "CASHIER", "court7", ["issue_receipt"])]),
  });
function setup() {
  resetMemoryRateLimitForTests();
  const s = seed();
  const limits = new CasMemStore();
  const clock = { now: Date.parse("2027-01-01T08:00:00.000Z") };
  const handler = createStoreDataHandler({ store: s as any, rateLimitStore: limits as any, now: () => clock.now });
  const login = (passcode: string, ip: string) => call(handler, { action: "login", passcode }, { ip });
  return { s, limits, clock, handler, login };
}

test("P1-L1. New access codes must be long, varied and unique; codes already in use keep working", async () => {
  const { s, handler } = setup();
  const t = await loginToken(handler, "super-admin-pass");
  const create = (passcode: string) =>
    call(handler, { action: "employeeCreate", employee: { name: "N", email: `${passcode}@t.local`, role: "CASHIER", passcode, customPermissions: [] } }, { token: t });
  const before = JSON.stringify(s.peek("employees"));
  for (const weak of ["", "court7", "aaaaaaaa", "12345678", "87654321", "abababab", "super-admin-pass"]) {
    const r = await create(weak);
    assert.equal(r.status, 400, weak);
    if (weak) assert.doesNotMatch(JSON.stringify(r.json), new RegExp(weak), "the code is never echoed");
  }
  assert.equal(JSON.stringify(s.peek("employees")), before);
  assert.equal((await create("caisse-neuve-27")).status, 200);
  assert.equal(s.peekValue("employees").at(-1).passcode, undefined, "only a hash is stored");
  assert.ok(await loginToken(handler, "court7"), "an existing short code still opens the admin");
});

test("P1-L2. Five wrong codes lock the address; attempts sent at the same time all count", async () => {
  const { login, clock } = setup();
  const burst = await Promise.all(Array.from({ length: 12 }, (_, i) => login(`faux-${i}`, "10.9.0.1")));
  assert.ok(burst.filter((r) => r.status === 401).length <= 5, "no more than five codes are checked");
  assert.equal((await login("super-admin-pass", "10.9.0.1")).status, 429, "even the right code waits");
  assert.equal((await login("super-admin-pass", "10.9.0.2")).status, 200, "another address is not locked");
  clock.now += 16 * MIN;
  assert.equal((await login("super-admin-pass", "10.9.0.1")).status, 200);
});

test("P1-L3. A successful login does not clear the daily limit of an address", async () => {
  const { login, clock } = setup();
  let checked = 0;
  for (let round = 0; round < 14; round++) {
    for (let i = 0; i < 4; i++) if ((await login(`faux-${round}-${i}`, "10.9.1.1")).status === 401) checked++;
    await login("court7", "10.9.1.1");
    clock.now += 16 * MIN;
  }
  assert.ok(checked <= 40, `${checked} codes were checked in one day`);
});

test("P1-L4. Guessing from many addresses is slowed down without locking out the shop", async () => {
  const { login, clock } = setup();
  assert.equal((await login("super-admin-pass", "10.9.2.1")).status, 200);
  let checked = 0;
  for (let i = 0; i < 230; i++) if ((await login(`faux-${i}`, `172.16.${i >> 8}.${i & 255}`)).status === 401) checked++;
  assert.ok(checked <= 200, `${checked} codes were checked`);
  assert.equal((await login("super-admin-pass", "172.20.0.1")).status, 429, "an unknown address waits");
  assert.equal((await login("super-admin-pass", "10.9.2.1")).status, 200, "the shop's own address still works");
  clock.now += 16 * MIN;
  assert.equal((await login("super-admin-pass", "172.20.0.1")).status, 200);
});

test("P1-L5. A session ends when the code changes, the account is stopped, or its time is over", async () => {
  const { s, handler, clock } = setup();
  const sa = await loginToken(handler, "super-admin-pass");
  const old = await loginToken(handler, "court7");
  const isStaff = async (t: string) => (await get(handler, "", t)).json.authorized === true;
  assert.equal(await isStaff(old), true);
  assert.equal((await call(handler, { action: "employeeUpdate", id: "old", changes: { passcode: "caisse-neuve-27" } }, { token: sa })).status, 200);
  assert.equal(await isStaff(old), false, "the old session is closed by the new code");
  const fresh = await loginToken(handler, "caisse-neuve-27");
  assert.equal((await call(handler, { action: "employeeSetActive", id: "old", isActive: false }, { token: sa })).status, 200);
  assert.equal(await isStaff(fresh), false);
  clock.now += 3 * 60 * MIN;
  assert.equal(await isStaff(sa), false);
  assert.doesNotMatch(JSON.stringify(s.peek("activityLogs") ?? ""), /caisse-neuve|court7|super-admin-pass/);
});

test("P1-L6. A refused login says nothing about the accounts", async () => {
  const { login } = setup();
  const r = await login("mauvais-code", "10.9.3.1");
  assert.equal(r.status, 401);
  assert.doesNotMatch(JSON.stringify(r.json), /SUPER_ADMIN|CASHIER|test\.local|hash/i);
});
