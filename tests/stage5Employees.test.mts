import assert from "node:assert/strict";
import test from "node:test";
import { createStoreDataHandler } from "../netlify/functions/store-data.mts";
import { CasMemStore, call, employee, env, loginToken, setupTestEnv } from "./helpers/testkit.mts";

function seed() {
  return new CasMemStore({
    employees: env([
      employee("emp-sa", "SUPER_ADMIN", "super-admin-pass"),
      employee("emp-mgr", "MANAGER", "manager-pass-1", ["manage_employees", "manage_orders"]),
      employee("emp-sales", "SALES_AGENT", "sales-pass-123", ["manage_orders"]),
      employee("emp-acc", "ACCOUNTANT", "accountant-pass", ["view_costs_profits"]),
    ]),
  });
}
const h = (s: CasMemStore) => createStoreDataHandler({ store: s as any, rateLimitStore: new CasMemStore() as any });
const emp = (s: CasMemStore, id: string) => s.peekValue("employees").find((e: any) => e.id === id);

test.beforeEach(setupTestEnv);

test("S5-1. Only a Super Admin can create, edit, re-key or delete employees", async () => {
  const s = seed();
  const sa = await loginToken(h(s), "super-admin-pass");
  const mgr = await loginToken(h(s), "manager-pass-1");
  const newEmp = { name: "New", email: "new@test.local", role: "SALES_AGENT", customPermissions: ["manage_orders"], passcode: "new-pass-123" };

  assert.equal((await call(h(s), { action: "employeeCreate", employee: newEmp }, { token: mgr })).status, 403);
  const created = await call(h(s), { action: "employeeCreate", employee: newEmp }, { token: sa });
  assert.equal(created.status, 200, JSON.stringify(created.json));
  const id = created.json.employeeId;
  assert.ok(emp(s, id).passcodeHash);
  assert.equal(created.json.employees.find((e: any) => e.id === id).passcodeHash, undefined, "never returned");
  await loginToken(h(s), "new-pass-123");

  for (const changes of [{ role: "MANAGER" }, { customPermissions: ["manage_employees"] }, { passcode: "hijack-123" }, { name: "X" }]) {
    assert.equal((await call(h(s), { action: "employeeUpdate", id, changes }, { token: mgr })).status, 403);
  }
  assert.equal((await call(h(s), { action: "employeeDelete", id }, { token: mgr })).status, 403);

  const upd = await call(h(s), { action: "employeeUpdate", id, changes: { role: "MANAGER", customPermissions: ["manage_orders", "view_analytics"], passcode: "rotated-pass-9" } }, { token: sa });
  assert.equal(upd.status, 200);
  assert.equal(emp(s, id).role, "MANAGER");
  assert.deepEqual(emp(s, id).customPermissions, ["manage_orders", "view_analytics"]);
  await loginToken(h(s), "rotated-pass-9");

  assert.equal((await call(h(s), { action: "employeeDelete", id }, { token: sa })).status, 200);
  assert.equal(emp(s, id), undefined);
});

test("S5-2. Employees can never grant themselves (or others) permissions", async () => {
  const s = seed();
  const sales = await loginToken(h(s), "sales-pass-123");
  const mgr = await loginToken(h(s), "manager-pass-1");
  assert.equal((await call(h(s), { action: "employeeUpdate", id: "emp-sales", changes: { customPermissions: ["manage_employees"] } }, { token: sales })).status, 403);
  assert.equal((await call(h(s), { action: "employeeUpdate", id: "emp-mgr", changes: { role: "SUPER_ADMIN" } }, { token: mgr })).status, 403);

  // Generic full-list writes: the same rules
  const list = s.peekValue("employees").map((e: any) => {
    const { passcodeHash: _h, ...rest } = e;
    return e.id === "emp-mgr" ? { ...rest, customPermissions: [...rest.customPermissions, "manage_backups"] } : rest;
  });
  const generic = await call(h(s), { key: "employees", value: list }, { token: mgr });
  assert.equal(generic.status, 403);
  assert.deepEqual(emp(s, "emp-mgr").customPermissions, ["manage_employees", "manage_orders"]);
  const salesGeneric = await call(h(s), { key: "employees", value: list }, { token: sales });
  assert.equal(salesGeneric.status, 403);
});

test("S5-3. manage_employees holders may only (de)activate non-Super-Admin accounts other than their own", async () => {
  const s = seed();
  const mgr = await loginToken(h(s), "manager-pass-1");
  const off = await call(h(s), { action: "employeeSetActive", id: "emp-sales", isActive: false }, { token: mgr });
  assert.equal(off.status, 200);
  assert.equal(emp(s, "emp-sales").isActive, false);
  assert.equal((await call(h(s), { action: "employeeSetActive", id: "emp-sales", isActive: true }, { token: mgr })).status, 200);
  assert.equal((await call(h(s), { action: "employeeSetActive", id: "emp-sa", isActive: false }, { token: mgr })).status, 403);
  assert.equal((await call(h(s), { action: "employeeSetActive", id: "emp-mgr", isActive: false }, { token: mgr })).status, 403);
  const sales = await loginToken(h(s), "sales-pass-123");
  assert.equal((await call(h(s), { action: "employeeSetActive", id: "emp-acc", isActive: false }, { token: sales })).status, 403);
  // The staff list is visible to manage_employees holders, without credentials
  const list = off.json.employees;
  assert.equal(list.length, 4);
  assert.ok(list.every((e: any) => e.passcodeHash === undefined && e.passcode === undefined));
});

test("S5-4. Deactivated accounts lose access immediately", async () => {
  const s = seed();
  const sa = await loginToken(h(s), "super-admin-pass");
  const salesToken = await loginToken(h(s), "sales-pass-123");
  await call(h(s), { action: "employeeSetActive", id: "emp-sales", isActive: false }, { token: sa });
  assert.equal((await call(h(s), { action: "orderStatus", orderId: "x", status: "confirmed" }, { token: salesToken })).status, 401);
  assert.equal((await call(h(s), { action: "login", passcode: "sales-pass-123" })).status, 401);
});

test("S5-5. The last active Super Admin can never be removed, demoted or deactivated", async () => {
  const s = seed();
  const sa = await loginToken(h(s), "super-admin-pass");
  assert.equal((await call(h(s), { action: "employeeDelete", id: "emp-sa" }, { token: sa })).status, 400);
  assert.equal((await call(h(s), { action: "employeeUpdate", id: "emp-sa", changes: { role: "MANAGER" } }, { token: sa })).status, 400);
  assert.equal((await call(h(s), { action: "employeeSetActive", id: "emp-sa", isActive: false }, { token: sa })).status, 400);
  assert.equal(emp(s, "emp-sa").role, "SUPER_ADMIN");
});

test("S5-6. Concurrent per-record edits by two admins are both kept (no stale-list overwrite)", async () => {
  const s = seed();
  const sa = await loginToken(h(s), "super-admin-pass");
  const mgr = await loginToken(h(s), "manager-pass-1");
  await Promise.all([
    call(h(s), { action: "employeeUpdate", id: "emp-acc", changes: { customPermissions: ["view_costs_profits", "view_analytics"] } }, { token: sa }),
    call(h(s), { action: "employeeSetActive", id: "emp-sales", isActive: false }, { token: mgr }),
    call(h(s), { action: "employeeUpdate", id: "emp-mgr", changes: { name: "Renamed Manager" } }, { token: sa }),
  ]);
  assert.deepEqual(emp(s, "emp-acc").customPermissions, ["view_costs_profits", "view_analytics"]);
  assert.equal(emp(s, "emp-sales").isActive, false);
  assert.equal(emp(s, "emp-mgr").name, "Renamed Manager");
});

test("S5-7. Invalid roles, permissions and duplicate emails are refused", async () => {
  const s = seed();
  const sa = await loginToken(h(s), "super-admin-pass");
  const base = { name: "N", email: "n@test.local", role: "SALES_AGENT", passcode: "nnnnnn-1" };
  assert.equal((await call(h(s), { action: "employeeCreate", employee: { ...base, role: "GOD" } }, { token: sa })).status, 400);
  assert.equal((await call(h(s), { action: "employeeCreate", employee: { ...base, customPermissions: ["root"] } }, { token: sa })).status, 400);
  assert.equal((await call(h(s), { action: "employeeCreate", employee: { ...base, passcode: "123" } }, { token: sa })).status, 400);
  assert.equal((await call(h(s), { action: "employeeCreate", employee: { ...base, email: "emp-sales@test.local" } }, { token: sa })).status, 409);
});
