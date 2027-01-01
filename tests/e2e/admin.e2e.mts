// Browser check of the admin panel against the real server code, with an
// in-memory store and invented data. Every outside request is blocked.
//   npx vite build --outDir .e2e-dist   (with VITE_TEST_BACKEND_ORIGIN, see tests.yml)
//   npx tsx tests/e2e/admin.e2e.mts
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { extname, join } from "node:path";
import { createStoreDataHandler } from "../../netlify/functions/store-data.mts";
import { createCustomersHandler } from "../../netlify/functions/customers.mts";
import { CasMemStore, PREVIEW_CTX, call, employee, env, loginToken, setupTestEnv } from "../helpers/testkit.mts";
import { createRequire } from "node:module";

// Installed only where this check runs (see tests.yml), so it is not a project dependency.
const playwright = createRequire(import.meta.url)("playwright");

setupTestEnv();
const DIST = process.env.E2E_DIST || ".e2e-dist";
const SHOTS = process.env.E2E_SHOTS;
const SITE = "http://localhost:4199";
const BACKEND = "https://deploy-preview-0--top-laptop-dz-store.netlify.app";

const product = (id: string) => ({
  id, sku: `SKU-${id}`, name: `Produit ${id}`, brand: "Other", category: "accessories", priceDZD: 1000, purchasePriceDZD: 600, stock: 5,
  minStockAlert: 3, status: "available", condition: "new", images: [], description: { fr: "x", ar: "x" }, specs: {}, createdAt: "2026-01-01T00:00:00.000Z",
});
const store = new CasMemStore({
  products: env([product("p1"), product("p2")]),
  orders: env([]),
  customers: env([]),
  settings: env({ storeName: "Boutique Test", contactPhone: "0550000000", socialLinks: {} }),
  employees: env([
    employee("sa", "SUPER_ADMIN", "super-admin-pass"),
    employee("cash", "CASHIER", "cashier-pass-1", ["view_documents", "issue_receipt"]),
  ]),
});
const handler = createStoreDataHandler({ store: store as any, rateLimitStore: new CasMemStore() as any, backupStore: new CasMemStore() as any });
const customers = createCustomersHandler({ store: store as any });
const TYPES: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp", ".json": "application/json" };

const browser = await playwright.chromium.launch(process.env.E2E_CHROMIUM ? { executablePath: process.env.E2E_CHROMIUM } : {});
const errors: string[] = [];
let clientIp = 0;
async function newPage() {
  const ip = `10.1.0.${++clientIp}`;
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: "fr-FR" });
  await ctx.route("**/*", async (route: any) => {
    const req = route.request();
    const url = new URL(req.url());
    const isApi = url.origin === BACKEND || (url.origin === SITE && url.pathname.startsWith("/api/customers"));
    if (isApi) {
      if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: { "access-control-allow-origin": SITE, "access-control-allow-headers": "*", "access-control-allow-methods": "*" } });
      const headers = new Headers(req.headers());
      headers.set("x-nf-client-connection-ip", ip);
      headers.set("origin", BACKEND);
      const isCustomers = url.pathname.includes("customers");
      const target = BACKEND + (isCustomers ? url.pathname.replace("/api/customers", "/.netlify/functions/customers") : url.pathname) + url.search;
      const body = req.method() === "GET" ? undefined : req.postData();
      const res = await (isCustomers ? customers : handler)(new Request(target, { method: req.method(), headers, body }), PREVIEW_CTX);
      return route.fulfill({ status: res.status, headers: { ...Object.fromEntries(res.headers), "access-control-allow-origin": SITE }, body: await res.text() });
    }
    if (url.origin !== SITE) return route.abort();
    const file = join(DIST, url.pathname);
    const path = url.pathname !== "/" && existsSync(file) ? file : join(DIST, "index.html");
    return route.fulfill({ status: 200, contentType: TYPES[extname(path)] || "application/octet-stream", body: readFileSync(path) });
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  page.on("pageerror", (e: Error) => errors.push(String(e)));
  page.on("dialog", (d: any) => d.accept());
  return page;
}
async function login(page: any, passcode: string) {
  await page.goto(SITE);
  await page.getByText("Espace équipe").first().click();
  await page.getByPlaceholder("Code d'accès employé").fill(passcode);
  await page.locator('form button[type="submit"]').last().click();
}
const shot = async (page: any, name: string) => SHOTS && page.screenshot({ path: `${SHOTS}/${name}.png` });
const step = (name: string) => console.log(`ok - ${name}`);

try {
  const page = await newPage();
  await login(page, "mauvais-code-9");
  await page.waitForTimeout(800);
  assert.equal(await page.getByText("Sauvegardes BD").count(), 0);
  step("a wrong code does not open the admin");

  await login(page, "super-admin-pass");
  await page.getByText("Sauvegardes BD").first().waitFor();
  await shot(page, "1-admin");
  step("a Super Admin logs in");

  // Two people edit the same product: the second save is refused, with a message.
  await page.getByText("Produit p1").first().waitFor();
  const row = page.locator("tr", { hasText: "Produit p1" }).first();
  await row.locator("button").filter({ has: page.locator("svg.lucide-pen, svg.lucide-square-pen, svg.lucide-pen-line, svg.lucide-edit") }).first().click();
  const price = page.getByPlaceholder("ex: 180000");
  await price.fill("2222");
  const other = await loginToken(handler, "super-admin-pass", PREVIEW_CTX);
  assert.equal((await call(handler, { action: "productUpdate", id: "p1", expectedRev: 0, changes: { priceDZD: 1500 } }, { token: other, ctx: PREVIEW_CTX })).status, 200);
  const submit = page.locator('form button[type="submit"]').last();
  await submit.click();
  await page.getByText("quelqu’un a modifié cette fiche avant vous").waitFor();
  await shot(page, "2-conflict");
  assert.equal(store.peekValue("products")[0].priceDZD, 1500, "the newer price is kept");
  assert.ok(await price.isVisible(), "the form stays open so nothing typed is lost");
  step("a stale product edit is refused and the form stays open");

  await page.reload();
  await page.getByText("Sauvegardes BD").first().click();
  await page.locator("button", { hasText: /sauvegarde/i }).filter({ hasNotText: "Sauvegardes BD" }).first().click();
  await page.getByText("Sauvegardes sur le serveur (1)").waitFor();
  await shot(page, "3-backups");
  step("the backup screen creates and lists a backup");

  const cash = await newPage();
  await login(cash, "cashier-pass-1");
  await cash.getByText("Sauvegardes BD").first().waitFor();
  assert.equal(await cash.getByRole("button", { name: "Sauvegardes BD" }).isDisabled(), true);
  const local = await cash.evaluate(() => JSON.stringify(localStorage));
  assert.doesNotMatch(local, /purchasePriceDZD":600|passcodeHash/);
  await shot(cash, "4-cashier");
  step("a cashier sees no backups, cost prices or access codes");

  assert.deepEqual(errors, []);
  step("no script errors");
} finally {
  await browser.close();
}
