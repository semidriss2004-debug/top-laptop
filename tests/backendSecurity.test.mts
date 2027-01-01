import assert from "node:assert/strict";
import test from "node:test";
import { createStoreDataHandler } from "../netlify/functions/store-data.mts";
import { createCustomersHandler } from "../netlify/functions/customers.mts";
import {
  DEFAULT_SESSION_TTL_MS,
  hashPasscode,
  RATE_LIMIT_LOCKOUT_MS,
  resetMemoryRateLimitForTests,
  type BlobStoreLike,
} from "../netlify/lib/security.mts";

class InMemoryBlobStore implements BlobStoreLike {
  public data = new Map<string, unknown>();
  public writeLog: Array<{ key: string; value: unknown }> = [];

  constructor(initial?: Record<string, unknown>) {
    if (initial) {
      for (const [k, v] of Object.entries(initial)) {
        this.data.set(k, structuredClone(v));
      }
    }
  }

  async get(key: string): Promise<unknown> {
    const val = this.data.get(key);
    return val === undefined ? null : structuredClone(val);
  }

  async setJSON(key: string, value: unknown): Promise<void> {
    const cloned = structuredClone(value);
    this.data.set(key, cloned);
    this.writeLog.push({ key, value: cloned });
  }

  async delete(key: string): Promise<void> {
    this.data.delete(key);
  }
}

const TEST_SECRET = "local-only-unit-test-hmac-secret-key-2026-xyz987654321";
const PROD_URL = "https://top-laptop-dz-store.netlify.app/.netlify/functions/store-data";
const CUST_URL = "https://top-laptop-dz-store.netlify.app/.netlify/functions/customers";

function buildSeedStore() {
  const ts = 1764600000000;
  return new InMemoryBlobStore({
    products: {
      updatedAt: ts,
      value: [
        {
          id: "tl-rog-strix-g16",
          sku: "TL-ASUS-G16-4070-01",
          name: "ASUS ROG Strix G16",
          brand: "ASUS",
          category: "gaming",
          purchasePriceDZD: 210000,
          priceDZD: 245000,
          profitDZD: 35000,
          profitMarginPercent: 14.29,
          stock: 6,
          status: "available",
          images: [],
          description: { fr: "ROG", ar: "ROG" },
          createdAt: "2026-11-01T00:00:00.000Z",
        },
        {
          id: "tl-win11-pro",
          sku: "TL-WIN11",
          name: "Windows 11 Pro",
          brand: "Microsoft",
          category: "software_digital",
          purchasePriceDZD: 2000,
          priceDZD: 4900,
          profitDZD: 2900,
          profitMarginPercent: 59.18,
          stock: 10,
          status: "available",
          isDigital: true,
          images: [],
          description: { fr: "Win", ar: "Win" },
          digitalDetails: {
            subcategory: "operating_systems",
            licenseType: "Retail",
            duration: "Lifetime",
            devicesCount: 1,
            activationInstructions: { fr: "Activer", ar: "تنشيط" },
            isAutoDelivery: true,
            licenseKeys: [{ id: "lk-real-1", key: "REAL-SECRET-PROD-KEY-001", isUsed: false }],
          },
          createdAt: "2026-11-01T00:00:00.000Z",
        },
      ],
    },
    employees: {
      updatedAt: ts,
      value: [
        // Legacy plaintext account (simulates existing unmigrated production Netlify Blobs record)
        {
          id: "emp-super-legacy",
          name: "Legacy Super Admin",
          email: "super@example.com",
          role: "SUPER_ADMIN",
          isActive: true,
          passcode: "legacy-super-pass-111",
          customPermissions: [],
          createdAt: "2026-01-01T00:00:00.000Z",
        },
        // Newly hashed employee accounts covering every RBAC role
        {
          id: "emp-manager",
          name: "Store Manager",
          email: "manager@example.com",
          role: "MANAGER",
          isActive: true,
          passcodeHash: hashPasscode("manager-pass-222"),
          customPermissions: [
            "manage_products",
            "view_costs_profits",
            "manage_orders",
            "manage_delivery",
            "manage_employees",
            "view_analytics",
            "manage_inventory",
            "manage_settings",
            "manage_customers",
          ],
          createdAt: "2026-01-01T00:00:00.000Z",
        },
        {
          id: "emp-prodmgr",
          name: "Product Manager",
          email: "catalog@example.com",
          role: "PRODUCT_MANAGER",
          isActive: true,
          passcodeHash: hashPasscode("prodmgr-pass-333"),
          customPermissions: ["manage_products", "manage_inventory"],
          createdAt: "2026-01-01T00:00:00.000Z",
        },
        {
          id: "emp-accountant",
          name: "Chief Accountant",
          email: "acct@example.com",
          role: "ACCOUNTANT",
          isActive: true,
          passcodeHash: hashPasscode("acct-pass-444"),
          customPermissions: ["view_costs_profits", "view_analytics", "manage_orders"],
          createdAt: "2026-01-01T00:00:00.000Z",
        },
        {
          id: "emp-delivery",
          name: "Delivery Lead",
          email: "ship@example.com",
          role: "DELIVERY_MANAGER",
          isActive: true,
          passcodeHash: hashPasscode("delivery-pass-555"),
          customPermissions: ["manage_delivery", "manage_orders"],
          createdAt: "2026-01-01T00:00:00.000Z",
        },
        {
          id: "emp-cashier",
          name: "Desk Cashier",
          email: "cashier@example.com",
          role: "CASHIER",
          isActive: true,
          passcodeHash: hashPasscode("cashier-pass-666"),
          customPermissions: ["view_documents", "issue_receipt"],
          createdAt: "2026-01-01T00:00:00.000Z",
        },
        {
          id: "emp-sales",
          name: "Sales Agent",
          email: "sales@example.com",
          role: "SALES_AGENT",
          isActive: true,
          passcodeHash: hashPasscode("sales-pass-777"),
          customPermissions: ["manage_orders", "manage_customers"],
          createdAt: "2026-01-01T00:00:00.000Z",
        },
      ],
    },
    orders: {
      updatedAt: ts,
      value: [
        {
          id: "TL-5001",
          customerName: "Client One",
          customerPhone: "0551112233",
          items: [
            {
              productId: "tl-win11-pro",
              sku: "TL-WIN11",
              name: "Windows 11 Pro",
              priceDZD: 4900,
              purchasePriceDZD: 2000,
              quantity: 1,
              image: "",
              assignedLicenseKey: "REAL-ASSIGNED-KEY-999",
            },
          ],
          subtotalDZD: 4900,
          deliveryFeeDZD: 0,
          totalDZD: 4900,
          totalPurchaseCostDZD: 2000,
          netProfitDZD: 2900,
          status: "delivered",
          statusHistory: [],
          createdAt: "2026-11-10T00:00:00.000Z",
        },
      ],
    },
    customers: {
      updatedAt: ts,
      value: [
        {
          id: "cust-1",
          companyName: "SARL Tech DZ",
          contactPerson: "Karim",
          clientType: "company",
          phone: "0550112233",
          wilayaCode: 16,
          wilayaNameFr: "16 - Alger",
          wilayaNameAr: "16 - الجزائر",
          address: "Alger",
          createdAt: "2026-11-01T00:00:00.000Z",
        },
      ],
    },
    activityLogs: {
      updatedAt: ts,
      value: [
        {
          id: "log-init",
          employeeName: "Legacy Super Admin",
          employeeRole: "SUPER_ADMIN",
          action: "LOGIN",
          details: "Initial audit log",
          timestamp: "2026-11-01T00:00:00.000Z",
        },
      ],
    },
  });
}

async function loginAs(
  handler: ReturnType<typeof createStoreDataHandler>,
  passcode: string,
  ip = "41.100.20.10"
) {
  const req = new Request(PROD_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: "https://top-laptop.vercel.app",
      "x-nf-client-connection-ip": ip,
    },
    body: JSON.stringify({ action: "login", passcode }),
  });
  const res = await handler(req);
  const json = (await res.json()) as Record<string, any>;
  return { status: res.status, headers: res.headers, json };
}

test("1. Strict CORS allows only approved production domains and blocks unauthorized/localhost origins in production", async () => {
  process.env.ADMIN_SESSION_SECRET = TEST_SECRET;
  delete process.env.NETLIFY_DEV;
  delete process.env.TOP_LAPTOP_LOCAL_TEST;

  const store = buildSeedStore();
  const rlStore = new InMemoryBlobStore();
  const handler = createStoreDataHandler({ store, rateLimitStore: rlStore });
  const custHandler = createCustomersHandler({ store });

  for (const validOrigin of [
    "https://top-laptop.vercel.app",
    "https://top-laptop-dz-store.netlify.app",
    "https://toplaptop.store",
    "https://www.toplaptop.store",
  ]) {
    const res = await handler(
      new Request(PROD_URL, { method: "GET", headers: { Origin: validOrigin } })
    );
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("access-control-allow-origin"), validOrigin);
    assert.equal(res.headers.get("vary"), "Origin");
  }

  for (const blockedOrigin of [
    "https://evil-site.example",
    "https://top-laptop.vercel.app.attacker.com",
    "https://toplaptop.store.attacker.com",
    "https://evil.toplaptop.store",
    "http://www.toplaptop.store",
    "http://localhost:3000",
  ]) {
    const preflight = await handler(
      new Request(PROD_URL, { method: "OPTIONS", headers: { Origin: blockedOrigin } })
    );
    assert.equal(preflight.status, 403);
    assert.equal(preflight.headers.get("access-control-allow-origin"), null);

    const getRes = await handler(
      new Request(PROD_URL, { method: "GET", headers: { Origin: blockedOrigin } })
    );
    assert.equal(getRes.status, 403);

    const custRes = await custHandler(
      new Request(CUST_URL, { method: "GET", headers: { Origin: blockedOrigin } })
    );
    assert.equal(custRes.status, 403);
  }
});

test("2. Hardcoded BOOTSTRAP_ADMIN_KEY is removed; env-only bootstrap works strictly when employees is empty", async () => {
  process.env.ADMIN_SESSION_SECRET = TEST_SECRET;
  delete process.env.BOOTSTRAP_ADMIN_KEY;
  resetMemoryRateLimitForTests();

  const emptyStore = new InMemoryBlobStore();
  const rlStore = new InMemoryBlobStore();
  const handler = createStoreDataHandler({ store: emptyStore, rateLimitStore: rlStore });

  // Former hardcoded default must be rejected
  const legacyAttempt = await loginAs(handler, "code-par-defaut-1", "10.0.0.1");
  assert.equal(legacyAttempt.status, 401);

  // When BOOTSTRAP_ADMIN_KEY env var is explicitly set on an empty store, login succeeds
  process.env.BOOTSTRAP_ADMIN_KEY = "env-only-bootstrap-secret-2026";
  const bootAttempt = await loginAs(handler, "env-only-bootstrap-secret-2026", "10.0.0.2");
  assert.equal(bootAttempt.status, 200);
  assert.equal(typeof bootAttempt.json.token, "string");

  // Once real employees exist in Blobs, BOOTSTRAP_ADMIN_KEY is ignored
  const populatedStore = buildSeedStore();
  const popHandler = createStoreDataHandler({ store: populatedStore, rateLimitStore: rlStore });
  const ignoredAttempt = await loginAs(popHandler, "env-only-bootstrap-secret-2026", "10.0.0.3");
  assert.equal(ignoredAttempt.status, 401);
  delete process.env.BOOTSTRAP_ADMIN_KEY;
});

test("3. Legacy accounts authenticate without modifying Blobs, and zero passcodes/hashes ever appear in API responses", async () => {
  process.env.ADMIN_SESSION_SECRET = TEST_SECRET;
  resetMemoryRateLimitForTests();

  const store = buildSeedStore();
  const rlStore = new InMemoryBlobStore();
  const handler = createStoreDataHandler({ store, rateLimitStore: rlStore });

  const loginRes = await loginAs(handler, "legacy-super-pass-111", "41.100.1.1");
  assert.equal(loginRes.status, 200);
  assert.equal(store.writeLog.length, 0, "Login must NEVER write or mutate production Blobs");

  const loginBodyText = JSON.stringify(loginRes.json);
  assert.equal(loginBodyText.includes("passcode"), false);
  assert.equal(loginBodyText.includes("passcodeHash"), false);
  assert.equal(loginBodyText.includes("legacy-super-pass-111"), false);
  assert.equal(loginBodyText.includes("pbkdf2_sha256"), false);

  const authedGet = await handler(
    new Request(PROD_URL, {
      method: "GET",
      headers: {
        Origin: "https://top-laptop.vercel.app",
        Authorization: `Bearer ${loginRes.json.token}`,
      },
    })
  );
  const getJson = await authedGet.json();
  const getText = JSON.stringify(getJson);
  assert.equal(getJson.authorized, true);
  assert.equal(getText.includes("passcode"), false);
  assert.equal(getText.includes("passcodeHash"), false);
  assert.equal(getText.includes("pbkdf2_sha256"), false);
  assert.equal(store.writeLog.length, 0, "Authenticated GET must NEVER mutate production Blobs");
});

test("4. All 7 employee roles enforce least-privilege read/write RBAC & protect SUPER_ADMIN accounts", async () => {
  process.env.ADMIN_SESSION_SECRET = TEST_SECRET;
  resetMemoryRateLimitForTests();

  const store = buildSeedStore();
  const rlStore = new InMemoryBlobStore();
  const handler = createStoreDataHandler({ store, rateLimitStore: rlStore });
  const custHandler = createCustomersHandler({ store });

  const superSession = await loginAs(handler, "legacy-super-pass-111", "41.1.0.1");
  const managerSession = await loginAs(handler, "manager-pass-222", "41.1.0.2");
  const prodMgrSession = await loginAs(handler, "prodmgr-pass-333", "41.1.0.3");
  const acctSession = await loginAs(handler, "acct-pass-444", "41.1.0.4");
  const deliverySession = await loginAs(handler, "delivery-pass-555", "41.1.0.5");
  const cashierSession = await loginAs(handler, "cashier-pass-666", "41.1.0.6");
  const salesSession = await loginAs(handler, "sales-pass-777", "41.1.0.7");

  for (const s of [
    superSession,
    managerSession,
    prodMgrSession,
    acctSession,
    deliverySession,
    cashierSession,
    salesSession,
  ]) {
    assert.equal(s.status, 200);
    assert.ok(s.json.token);
  }

  // Low-privilege roles ONLY see themselves in `employees` (never SUPER_ADMIN or peers)
  for (const low of [prodMgrSession, acctSession, deliverySession, cashierSession, salesSession]) {
    assert.equal(low.json.employees.length, 1);
    assert.equal(low.json.employees[0].id, low.json.employee.id);
    assert.notEqual(low.json.employees[0].role, "SUPER_ADMIN");
  }

  // CASHIER: cannot see costs, licenseKeys, activityLogs, or customers; blocked from writing products/employees/customers
  const cashierGet = await (
    await handler(
      new Request(PROD_URL, {
        headers: { Authorization: `Bearer ${cashierSession.json.token}` },
      })
    )
  ).json();
  assert.equal(cashierGet.data.activityLogs, undefined);
  assert.equal(cashierGet.data.products.value[0].purchasePriceDZD, undefined);
  assert.equal(cashierGet.data.products.value[1].digitalDetails.licenseKeys, undefined);
  assert.equal(cashierGet.data.orders.value[0].netProfitDZD, undefined);
  assert.equal(cashierGet.data.orders.value[0].items[0].assignedLicenseKey, undefined);

  const cashierProdWrite = await handler(
    new Request(PROD_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${cashierSession.json.token}`,
      },
      body: JSON.stringify({ key: "products", value: [] }),
    })
  );
  assert.equal(cashierProdWrite.status, 403);

  const cashierCustWrite = await custHandler(
    new Request(CUST_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${cashierSession.json.token}`,
      },
      body: JSON.stringify({
        companyName: "X",
        contactPerson: "Y",
        clientType: "shop",
        phone: "0550000000",
      }),
    })
  );
  assert.equal(cashierCustWrite.status, 403);

  // ACCOUNTANT: sees costs/profits, does NOT see licenseKeys, cannot write products
  const acctGet = await (
    await handler(
      new Request(PROD_URL, {
        headers: { Authorization: `Bearer ${acctSession.json.token}` },
      })
    )
  ).json();
  assert.equal(acctGet.data.products.value[0].purchasePriceDZD, 210000);
  assert.equal(acctGet.data.products.value[1].digitalDetails.licenseKeys, undefined);

  // PRODUCT_MANAGER (no view_costs_profits): sees licenseKeys, does NOT see purchasePriceDZD,
  // and saving product updates preserves purchasePriceDZD on the server!
  const pmGet = await (
    await handler(
      new Request(PROD_URL, {
        headers: { Authorization: `Bearer ${prodMgrSession.json.token}` },
      })
    )
  ).json();
  assert.equal(pmGet.data.products.value[0].purchasePriceDZD, undefined);
  assert.equal(pmGet.data.products.value[1].digitalDetails.licenseKeys.length, 1);

  const pmEditedProducts = pmGet.data.products.value.map((p: Record<string, any>) =>
    p.id === "tl-rog-strix-g16" ? { ...p, stock: 9, purchasePriceDZD: 0 } : p
  );
  const pmSave = await handler(
    new Request(PROD_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${prodMgrSession.json.token}`,
      },
      body: JSON.stringify({ key: "products", value: pmEditedProducts }),
    })
  );
  assert.equal(pmSave.status, 200);
  const storedProducts = (await store.get("products")) as { value: Array<Record<string, any>> };
  assert.equal(storedProducts.value[0].purchasePriceDZD, 210000);
  assert.equal(storedProducts.value[0].profitDZD, 35000);
  // Stage 4: stock is server-owned. A generic products save keeps the stored stock;
  // a stock change goes through the adjustStock action (recorded once, by op id).
  assert.equal(storedProducts.value[0].stock, 6);
  const pmAdjust = await handler(
    new Request(PROD_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${prodMgrSession.json.token}`,
      },
      body: JSON.stringify({
        action: "adjustStock",
        opId: "rbac-test-restock-0001",
        productId: "tl-rog-strix-g16",
        quantityChange: 3,
        type: "in_restock",
        reason: "test",
      }),
    })
  );
  assert.equal(pmAdjust.status, 200);
  assert.equal(((await store.get("products")) as { value: Array<Record<string, any>> }).value[0].stock, 9);

  // MANAGER (has manage_employees, NOT SUPER_ADMIN): blocked from modifying or rotating SUPER_ADMIN passcode,
  // and blocked from promoting anyone to SUPER_ADMIN!
  const managerHijackSuper = await handler(
    new Request(PROD_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${managerSession.json.token}`,
      },
      body: JSON.stringify({
        key: "employees",
        value: managerSession.json.employees.map((e: Record<string, any>) =>
          e.role === "SUPER_ADMIN" ? { ...e, passcode: "hijacked-pass-999" } : e
        ),
      }),
    })
  );
  assert.equal(managerHijackSuper.status, 403);

  const managerEscalateSelf = await handler(
    new Request(PROD_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${managerSession.json.token}`,
      },
      body: JSON.stringify({
        key: "employees",
        value: managerSession.json.employees.map((e: Record<string, any>) =>
          e.id === "emp-manager" ? { ...e, role: "SUPER_ADMIN" } : e
        ),
      }),
    })
  );
  assert.equal(managerEscalateSelf.status, 403);

  // SUPER_ADMIN creates a new employee -> stored with PBKDF2 passcodeHash (zero plaintext passcode in Blobs)
  const newStaffList = [
    ...superSession.json.employees,
    {
      id: "emp-new-staff",
      name: "New Staff",
      email: "new@example.com",
      role: "SALES_AGENT",
      isActive: true,
      passcode: "brand-new-secret-888",
      customPermissions: ["manage_orders"],
      createdAt: "2026-12-01T00:00:00.000Z",
    },
  ];
  const createStaffRes = await handler(
    new Request(PROD_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${superSession.json.token}`,
      },
      body: JSON.stringify({ key: "employees", value: newStaffList }),
    })
  );
  assert.equal(createStaffRes.status, 200);
  const storedEmps = (await store.get("employees")) as { value: Array<Record<string, any>> };
  const savedNewEmp = storedEmps.value.find((e) => e.id === "emp-new-staff")!;
  assert.equal(savedNewEmp.passcode, undefined);
  assert.match(savedNewEmp.passcodeHash, /^pbkdf2_sha256\$120000\$/);
  // Existing legacy SUPER_ADMIN passcode was preserved without destructive mutation
  const savedSuper = storedEmps.value.find((e) => e.id === "emp-super-legacy")!;
  assert.equal(savedSuper.passcode, "legacy-super-pass-111");
});

test("5. Session tokens expire strictly after TTL and immediately revoke upon passcode rotation", async () => {
  process.env.ADMIN_SESSION_SECRET = TEST_SECRET;
  resetMemoryRateLimitForTests();

  let fakeNow = 1_765_000_000_000;
  const store = buildSeedStore();
  const rlStore = new InMemoryBlobStore();
  const handler = createStoreDataHandler({
    store,
    rateLimitStore: rlStore,
    now: () => fakeNow,
  });
  const custHandler = createCustomersHandler({ store, now: () => fakeNow });

  const salesLogin = await loginAs(handler, "sales-pass-777", "41.2.0.1");
  assert.equal(salesLogin.status, 200);
  const salesToken = salesLogin.json.token as string;

  // Valid before TTL
  const okCust = await custHandler(
    new Request(CUST_URL, { headers: { Authorization: `Bearer ${salesToken}` } })
  );
  assert.equal(okCust.status, 200);

  // Advance clock past 2-hour TTL -> token must expire everywhere
  fakeNow += DEFAULT_SESSION_TTL_MS + 1000;

  const expiredCust = await custHandler(
    new Request(CUST_URL, { headers: { Authorization: `Bearer ${salesToken}` } })
  );
  assert.equal(expiredCust.status, 401);
  const expiredCustJson = await expiredCust.json();
  assert.equal(expiredCustJson.code, "SESSION_EXPIRED");

  const expiredGet = await (
    await handler(
      new Request(PROD_URL, { headers: { Authorization: `Bearer ${salesToken}` } })
    )
  ).json();
  assert.equal(expiredGet.authorized, false);
  assert.equal(expiredGet.authError, "SESSION_EXPIRED");

  // Issue fresh token, then rotate sales employee passcode -> old token immediately invalidated before TTL!
  const freshSales = await loginAs(handler, "sales-pass-777", "41.2.0.2");
  const superLogin = await loginAs(handler, "legacy-super-pass-111", "41.2.0.3");
  await handler(
    new Request(PROD_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${superLogin.json.token}`,
      },
      body: JSON.stringify({
        key: "employees",
        value: superLogin.json.employees.map((e: Record<string, any>) =>
          e.id === "emp-sales" ? { ...e, passcode: "rotated-sales-pass-999" } : e
        ),
      }),
    })
  );

  const revokedCheck = await custHandler(
    new Request(CUST_URL, { headers: { Authorization: `Bearer ${freshSales.json.token}` } })
  );
  assert.equal(revokedCheck.status, 401);
});

test("6. Shared rate limiting blocks brute-force attacks across separate stateless function instances without touching store data", async () => {
  process.env.ADMIN_SESSION_SECRET = TEST_SECRET;
  resetMemoryRateLimitForTests();

  let fakeNow = 1_766_000_000_000;
  const prodDataStore = buildSeedStore();
  const sharedRateLimitBlobs = new InMemoryBlobStore();

  // Simulate 6 separate cold-started stateless serverless containers sharing only `sharedRateLimitBlobs`
  const makeColdInstance = () => {
    resetMemoryRateLimitForTests(); // wipe local memory to prove state is shared via Blobs, not RAM!
    return createStoreDataHandler({
      store: prodDataStore,
      rateLimitStore: sharedRateLimitBlobs,
      now: () => fakeNow,
    });
  };

  for (let i = 1; i <= 4; i++) {
    const res = await loginAs(makeColdInstance(), `wrong-attempt-${i}`, "197.200.10.55");
    assert.equal(res.status, 401);
  }

  // 5th failure triggers shared 429 lockout
  const fifth = await loginAs(makeColdInstance(), "wrong-attempt-5", "197.200.10.55");
  assert.equal(fifth.status, 429);
  assert.ok(Number(fifth.headers.get("retry-after")) > 0);

  // 6th attempt from same IP on a brand-new cold instance — even with VALID passcode — is blocked 429!
  const sixthBlocked = await loginAs(makeColdInstance(), "legacy-super-pass-111", "197.200.10.55");
  assert.equal(sixthBlocked.status, 429);

  // Legitimate admin on a different IP is unaffected
  const otherIpOk = await loginAs(makeColdInstance(), "legacy-super-pass-111", "197.200.10.99");
  assert.equal(otherIpOk.status, 200);

  // Production store (`top-laptop-store`) received ZERO writes!
  assert.equal(prodDataStore.writeLog.length, 0);

  // Advance clock past lockout window -> login succeeds again
  fakeNow += RATE_LIMIT_LOCKOUT_MS + 5000;
  const unlocked = await loginAs(makeColdInstance(), "legacy-super-pass-111", "197.200.10.55");
  assert.equal(unlocked.status, 200);
});
