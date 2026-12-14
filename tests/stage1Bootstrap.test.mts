import assert from "node:assert/strict";
import test from "node:test";
import { createStoreDataHandler } from "../netlify/functions/store-data.mts";
import { CasMemStore, PREVIEW_CTX, call, loginToken, setupTestEnv } from "./helpers/testkit.mts";

const BOOT_KEY = "preview-bootstrap-key-stage1";

test.beforeEach(() => {
  setupTestEnv();
  process.env.BOOTSTRAP_ADMIN_KEY = BOOT_KEY;
});
test.afterEach(() => {
  delete process.env.BOOTSTRAP_ADMIN_KEY;
});

const bootstrapRecord = {
  id: "emp-bootstrap-admin",
  name: "Bootstrap Super Admin",
  email: "admin@toplaptop-dz.com",
  role: "SUPER_ADMIN",
  isActive: true,
  customPermissions: [],
};

test("S1-1. Bootstrap admin can create the first real Super Admin while the client list still holds the bootstrap record", async () => {
  const store = new CasMemStore();
  const handler = createStoreDataHandler({ store: store as any, rateLimitStore: new CasMemStore() as any });
  const token = await loginToken(handler, BOOT_KEY, PREVIEW_CTX);

  const res = await call(
    handler,
    {
      key: "employees",
      value: [
        bootstrapRecord, // credential-less bootstrap record sent back by the client
        {
          id: "emp-first-admin",
          name: "First Admin",
          email: "first@test.local",
          role: "SUPER_ADMIN",
          isActive: true,
          customPermissions: [],
          passcode: "first-admin-pass-123",
        },
      ],
    },
    { token, ctx: PREVIEW_CTX }
  );
  assert.equal(res.status, 200, JSON.stringify(res.json));

  const saved = store.peekValue("employees");
  assert.equal(saved.length, 1);
  assert.equal(saved[0].id, "emp-first-admin");
  assert.ok(saved[0].passcodeHash, "passcode stored hashed");
  assert.equal(saved[0].passcode, undefined, "no plaintext passcode stored");
  assert.ok(!saved.some((e: any) => e.id === "emp-bootstrap-admin"), "bootstrap record never persisted");

  // The new account works; the bootstrap key no longer does.
  await loginToken(handler, "first-admin-pass-123", PREVIEW_CTX);
  const refused = await call(handler, { action: "login", passcode: BOOT_KEY }, { ctx: PREVIEW_CTX });
  assert.equal(refused.status, 401);
});

test("S1-2. The first account created through bootstrap must be a Super Admin (clear error)", async () => {
  const store = new CasMemStore();
  const handler = createStoreDataHandler({ store: store as any, rateLimitStore: new CasMemStore() as any });
  const token = await loginToken(handler, BOOT_KEY, PREVIEW_CTX);
  const res = await call(
    handler,
    {
      key: "employees",
      value: [
        bootstrapRecord,
        {
          id: "emp-sales-1",
          name: "Sales",
          email: "s@test.local",
          role: "SALES_AGENT",
          isActive: true,
          customPermissions: ["manage_orders"],
          passcode: "sales-pass-123",
        },
      ],
    },
    { token, ctx: PREVIEW_CTX }
  );
  assert.equal(res.status, 400);
  assert.match(res.json.error, /first employee account must be an active SUPER_ADMIN/);
  assert.equal(store.peek("employees"), null, "nothing written");
});

test("S1-3. A stored employee may never be named emp-bootstrap-admin by a non-bootstrap write either", async () => {
  // Even outside bootstrap mode, a new credential-less bootstrap-id record is dropped, not stored.
  const store = new CasMemStore();
  const handler = createStoreDataHandler({ store: store as any, rateLimitStore: new CasMemStore() as any });
  const token = await loginToken(handler, BOOT_KEY, PREVIEW_CTX);
  await call(
    handler,
    {
      key: "employees",
      value: [
        bootstrapRecord,
        { id: "emp-a", name: "A", email: "a@t.l", role: "SUPER_ADMIN", isActive: true, customPermissions: [], passcode: "aaaaaa-123" },
      ],
    },
    { token, ctx: PREVIEW_CTX }
  );
  const t2 = await loginToken(handler, "aaaaaa-123", PREVIEW_CTX);
  const res = await call(
    handler,
    {
      key: "employees",
      value: [
        { id: "emp-a", name: "A", email: "a@t.l", role: "SUPER_ADMIN", isActive: true, customPermissions: [] },
        bootstrapRecord,
      ],
    },
    { token: t2, ctx: PREVIEW_CTX }
  );
  assert.equal(res.status, 200);
  assert.deepEqual(store.peekValue("employees").map((e: any) => e.id), ["emp-a"]);
});
