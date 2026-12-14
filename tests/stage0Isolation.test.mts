import assert from "node:assert/strict";
import test from "node:test";
import { createStoreDataHandler } from "../netlify/functions/store-data.mts";
import { createCustomersHandler } from "../netlify/functions/customers.mts";
import { createSelfTestHandler } from "../netlify/functions/stage0-selftest.mts";
import {
  resolveDeployContextName,
  resolveStoreEnvironment,
  scopedStoreName,
  STORE_ENV_HEADER,
} from "../netlify/lib/environment.mts";
import { runCasSelfTest, type CasStoreLike, type CasWriteResult } from "../netlify/lib/casSelfTest.mts";
import {
  hashPasscode,
  issueSessionToken,
  resetMemoryRateLimitForTests,
  verifySessionTokenFormat,
  type BlobStoreLike,
} from "../netlify/lib/security.mts";

const TEST_SECRET = "local-only-unit-test-hmac-secret-key-2026-stage0-isolation";
const BACKEND = "https://top-laptop-dz-store.netlify.app";
const PREVIEW_BACKEND = "https://deploy-preview-7--top-laptop-dz-store.netlify.app";
const PROD_CTX = { deploy: { context: "production" } } as any;
const PREVIEW_CTX = { deploy: { context: "deploy-preview" } } as any;
const BRANCH_CTX = { deploy: { context: "branch-deploy" } } as any;

class MemStore implements BlobStoreLike {
  data = new Map<string, unknown>();
  writes: string[] = [];
  constructor(initial?: Record<string, unknown>) {
    for (const [k, v] of Object.entries(initial || {})) this.data.set(k, structuredClone(v));
  }
  async get(key: string) {
    const v = this.data.get(key);
    return v === undefined ? null : structuredClone(v);
  }
  async setJSON(key: string, value: unknown) {
    this.writes.push(key);
    this.data.set(key, structuredClone(value));
  }
  async delete(key: string) {
    this.data.delete(key);
  }
}

/** In-memory store with Netlify-Blobs-like ETag / onlyIfNew / onlyIfMatch semantics. */
class FakeCasStore implements CasStoreLike {
  private entries = new Map<string, { data: unknown; etag: string }>();
  private seq = 0;
  constructor(private enforceConditions = true) {}
  private async tick() {
    // Yield so concurrent callers genuinely interleave between read and write.
    await new Promise((r) => setImmediate(r));
  }
  async getWithMetadata(key: string) {
    await this.tick();
    const e = this.entries.get(key);
    return e ? { data: structuredClone(e.data), etag: e.etag } : null;
  }
  async setJSON(key: string, value: unknown, options?: { onlyIfNew?: boolean; onlyIfMatch?: string }): Promise<CasWriteResult> {
    await this.tick();
    const cur = this.entries.get(key);
    if (this.enforceConditions) {
      if (options?.onlyIfNew && cur) return { modified: false };
      if (options?.onlyIfMatch !== undefined && (!cur || cur.etag !== options.onlyIfMatch)) {
        return { modified: false };
      }
    }
    const etag = `"e${++this.seq}"`;
    this.entries.set(key, { data: structuredClone(value), etag });
    return { modified: true, etag };
  }
  async delete(key: string) {
    this.entries.delete(key);
  }
  size() {
    return this.entries.size;
  }
}

function seedWithSuperAdmin(passcode = "stage0-admin-123") {
  return new MemStore({
    employees: {
      updatedAt: 1,
      value: [
        {
          id: "emp-sa-test",
          name: "Test Super Admin",
          email: "sa@test.local",
          role: "SUPER_ADMIN",
          isActive: true,
          customPermissions: [],
          passcodeHash: hashPasscode(passcode),
        },
      ],
    },
    products: { updatedAt: 1, value: [] },
  });
}

async function login(handler: ReturnType<typeof createStoreDataHandler>, ctx: any, passcode: string, url = BACKEND) {
  const res = await handler(
    new Request(`${url}/.netlify/functions/store-data`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: url,
        "x-nf-client-connection-ip": "41.1.2.3",
      },
      body: JSON.stringify({ action: "login", passcode }),
    }),
    ctx
  );
  return { status: res.status, json: (await res.json()) as Record<string, any> };
}

test.beforeEach(() => {
  process.env.ADMIN_SESSION_SECRET = TEST_SECRET;
  delete process.env.CONTEXT;
  delete process.env.NETLIFY_DEV;
  delete process.env.TOP_LAPTOP_LOCAL_TEST;
  resetMemoryRateLimitForTests();
});

test("S0-1. Only the production deploy context maps to production stores (fail closed)", () => {
  assert.equal(resolveStoreEnvironment(PROD_CTX), "production");
  for (const ctx of [PREVIEW_CTX, BRANCH_CTX, { deploy: { context: "dev" } }, { deploy: {} }, {}, null, undefined]) {
    assert.equal(resolveStoreEnvironment(ctx as any), "preview");
  }
  assert.equal(resolveStoreEnvironment({ deploy: { context: "Production" } } as any), "preview");

  // CONTEXT env var is only a fallback when the request context is missing
  process.env.CONTEXT = "production";
  assert.equal(resolveStoreEnvironment(undefined), "production");
  assert.equal(resolveStoreEnvironment(PREVIEW_CTX), "preview");
  process.env.CONTEXT = "deploy-preview";
  assert.equal(resolveStoreEnvironment(undefined), "preview");
  assert.equal(resolveDeployContextName(PREVIEW_CTX), "deploy-preview");

  assert.equal(scopedStoreName("top-laptop-store", "production"), "top-laptop-store");
  assert.equal(scopedStoreName("top-laptop-store", "preview"), "top-laptop-store-preview");
  assert.equal(scopedStoreName("top-laptop-auth-ratelimit", "preview"), "top-laptop-auth-ratelimit-preview");
  assert.equal(scopedStoreName("x-preview", "preview"), "x-preview");
});

test("S0-2. Production CORS is unchanged; preview origins are accepted only by preview backends", async () => {
  const store = seedWithSuperAdmin();
  const handler = createStoreDataHandler({ store, rateLimitStore: new MemStore() });
  const get = (origin: string, ctx: any, url = BACKEND) =>
    handler(new Request(`${url}/.netlify/functions/store-data`, { method: "OPTIONS", headers: { Origin: origin } }), ctx);

  const previewOrigins = [
    "https://top-laptop-git-stage0-semidriss2004-debug.vercel.app",
    "https://top-laptop-abc123-semidriss2004-debugs-projects.vercel.app",
    PREVIEW_BACKEND,
  ];
  for (const origin of previewOrigins) {
    const prod = await get(origin, PROD_CTX);
    assert.equal(prod.status, 403, `production must reject ${origin}`);
  }
  // A preview backend accepts Vercel previews and its own deploy origin
  for (const origin of previewOrigins.slice(0, 2)) {
    const res = await get(origin, PREVIEW_CTX, PREVIEW_BACKEND);
    assert.equal(res.status, 204, `preview should accept ${origin}`);
    assert.equal(res.headers.get(STORE_ENV_HEADER), "preview");
  }
  assert.equal((await get(PREVIEW_BACKEND, PREVIEW_CTX, PREVIEW_BACKEND)).status, 204);
  // ... but a different deploy preview's origin is not "same origin"
  assert.equal((await get("https://deploy-preview-8--top-laptop-dz-store.netlify.app", PREVIEW_CTX, PREVIEW_BACKEND)).status, 403);

  for (const origin of ["https://www.toplaptop.store", "https://toplaptop.store", "https://top-laptop.vercel.app", BACKEND]) {
    const res = await get(origin, PROD_CTX);
    assert.equal(res.status, 204);
    assert.equal(res.headers.get(STORE_ENV_HEADER), "production");
  }
  for (const origin of [
    "https://evil.example",
    "https://top-laptop.vercel.app.attacker.com",
    "https://top-laptop-x.vercel.app.evil.com",
    "http://top-laptop-git-x.vercel.app",
    "https://nottop-laptop-x.vercel.app",
  ]) {
    assert.equal((await get(origin, PROD_CTX)).status, 403);
    assert.equal((await get(origin, PREVIEW_CTX, PREVIEW_BACKEND)).status, 403);
  }
});

test("S0-3. Session tokens cannot cross between preview and production", async () => {
  const sa = { id: "emp-1", name: "A", email: "a@b", role: "SUPER_ADMIN", passcodeHash: hashPasscode("abcdef1") };
  const prodTok = issueSessionToken(sa, { env: "production" }).token;
  const prevTok = issueSessionToken(sa, { env: "preview" }).token;
  const legacyTok = issueSessionToken(sa).token; // existing live tokens

  assert.equal(verifySessionTokenFormat(legacyTok).ok, true);
  assert.equal(verifySessionTokenFormat(prodTok, { env: "production" }).ok, true);
  assert.equal(verifySessionTokenFormat(prevTok, { env: "production" }).ok, false);
  assert.equal(verifySessionTokenFormat(prevTok, { env: "preview" }).ok, true);
  assert.equal(verifySessionTokenFormat(prodTok, { env: "preview" }).ok, false);
  assert.equal(verifySessionTokenFormat(legacyTok, { env: "preview" }).ok, false);

  // End to end: same employee data and secret on both sides, token still refused
  const store = seedWithSuperAdmin("same-pass-1");
  const handler = createStoreDataHandler({ store, rateLimitStore: new MemStore() });
  const prevLogin = await login(handler, PREVIEW_CTX, "same-pass-1", PREVIEW_BACKEND);
  const prodLogin = await login(handler, PROD_CTX, "same-pass-1");
  assert.equal(prevLogin.status, 200);
  assert.equal(prodLogin.status, 200);

  const readEmployees = (token: string, ctx: any, url: string) =>
    handler(
      new Request(`${url}/.netlify/functions/store-data?key=employees`, {
        headers: { Origin: url, Authorization: `Bearer ${token}` },
      }),
      ctx
    );
  // GET is public by design: a refused token is treated as an anonymous visitor,
  // so the response must say "not authorized" and contain no staff data.
  const asJson = async (r: Response) => (await r.json()) as Record<string, any>;
  const crossToProd = await asJson(await readEmployees(prevLogin.json.token, PROD_CTX, BACKEND));
  assert.equal(crossToProd.authorized, false);
  assert.equal(crossToProd.data?.employees, undefined);
  const crossToPreview = await asJson(await readEmployees(prodLogin.json.token, PREVIEW_CTX, PREVIEW_BACKEND));
  assert.equal(crossToPreview.authorized, false);
  assert.equal(crossToPreview.data?.employees, undefined);
  const sameEnv = await asJson(await readEmployees(prodLogin.json.token, PROD_CTX, BACKEND));
  assert.equal(sameEnv.authorized, true);

  const cust = createCustomersHandler({ store });
  const custRes = await cust(
    new Request(`${BACKEND}/.netlify/functions/customers`, {
      headers: { Origin: BACKEND, Authorization: `Bearer ${prevLogin.json.token}` },
    }),
    PROD_CTX
  );
  assert.equal(custRes.status, 401);
});

test("S0-4. Bootstrap Super Admin works on an empty preview store only", async () => {
  process.env.BOOTSTRAP_ADMIN_KEY = "preview-bootstrap-key-xyz";
  try {
    const handler = createStoreDataHandler({ store: new MemStore(), rateLimitStore: new MemStore() });
    const ok = await login(handler, PREVIEW_CTX, "preview-bootstrap-key-xyz", PREVIEW_BACKEND);
    assert.equal(ok.status, 200);
    assert.equal(ok.json.employee?.role, "SUPER_ADMIN");

    // The bootstrap key is useless once the store has employees (as production does)
    const popHandler = createStoreDataHandler({ store: seedWithSuperAdmin(), rateLimitStore: new MemStore() });
    const refused = await login(popHandler, PROD_CTX, "preview-bootstrap-key-xyz");
    assert.equal(refused.status, 401);
  } finally {
    delete process.env.BOOTSTRAP_ADMIN_KEY;
  }
});

test("S0-5. Self-test endpoint never runs on production and requires a preview Super Admin", async () => {
  const appStore = seedWithSuperAdmin("selftest-pass-1");
  const handler = createStoreDataHandler({ store: appStore, rateLimitStore: new MemStore() });
  const prevLogin = await login(handler, PREVIEW_CTX, "selftest-pass-1", PREVIEW_BACKEND);
  const prodLogin = await login(handler, PROD_CTX, "selftest-pass-1");
  const scratch = new FakeCasStore();
  const selftest = createSelfTestHandler({ appStore, scratchStore: scratch });
  const call = (token: string | null, ctx: any, url = PREVIEW_BACKEND) =>
    selftest(
      new Request(`${url}/.netlify/functions/stage0-selftest`, {
        method: "POST",
        headers: { Origin: url, "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ concurrency: 12 }),
      }),
      ctx
    );

  assert.equal((await call(prodLogin.json.token, PROD_CTX, BACKEND)).status, 404);
  assert.equal((await call(null, PREVIEW_CTX)).status, 401);
  assert.equal((await call(prodLogin.json.token, PREVIEW_CTX)).status, 401);

  const res = await call(prevLogin.json.token, PREVIEW_CTX);
  assert.equal(res.status, 200);
  const body = (await res.json()) as any;
  assert.equal(body.ok, true);
  assert.equal(body.environment, "preview");
  assert.equal(body.storesInUse.application, "top-laptop-store-preview");
  assert.equal(body.storesInUse.selfTestScratch, "top-laptop-selftest-preview");
  assert.equal(scratch.size(), 0, "scratch keys are cleaned up");
  assert.deepEqual(appStore.writes.filter((k) => !k.startsWith("rl_")), [], "application data untouched by the self-test");

  // Optional header key (preview only, >= 24 chars)
  const keyCall = (key: string, ctx: any, url = PREVIEW_BACKEND) =>
    selftest(new Request(`${url}/.netlify/functions/stage0-selftest`, { method: "POST", headers: { Origin: url, "X-Selftest-Key": key } }), ctx);
  process.env.STAGE0_SELFTEST_KEY = "k".repeat(32);
  try {
    assert.equal((await keyCall("k".repeat(32), PREVIEW_CTX)).status, 200);
    assert.equal((await keyCall("wrong-key-wrong-key-wrong-key", PREVIEW_CTX)).status, 401);
    assert.equal((await keyCall("k".repeat(32), PROD_CTX, BACKEND)).status, 404);
    process.env.STAGE0_SELFTEST_KEY = "too-short";
    assert.equal((await keyCall("too-short", PREVIEW_CTX)).status, 401);
  } finally {
    delete process.env.STAGE0_SELFTEST_KEY;
  }
});

test("S0-6. CAS self-test passes on a correct store and detects a store without conditional writes", async () => {
  const good = await runCasSelfTest(new FakeCasStore(true), { runId: "good", concurrency: 25 });
  assert.equal(good.passed, true, JSON.stringify(good.checks));
  assert.equal(good.checks.length, 4);

  const broken = await runCasSelfTest(new FakeCasStore(false), { runId: "broken", concurrency: 25 });
  assert.equal(broken.passed, false);
  assert.ok(broken.checks.filter((c) => !c.passed).length >= 3);
});
