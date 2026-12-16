import assert from "node:assert/strict";
import test from "node:test";
import { createStoreDataHandler } from "../netlify/functions/store-data.mts";
import { DEFAULT_CATEGORIES } from "../src/data/defaultCategories.ts";
import {
  getCategoryName,
  isValidCategoryId,
  setCategories,
  slugifyCategoryId,
} from "../src/utils/categoryRegistry.ts";
import { CasMemStore, call, employee, env, get, loginToken, setupTestEnv } from "./helpers/testkit.mts";

function seed() {
  return new CasMemStore({
    products: env([
      { id: "p1", name: "Laptop", category: "gaming", priceDZD: 1, stock: 1, status: "available" },
      { id: "p2", name: "Antivirus", category: "software_digital", priceDZD: 1, stock: 1, status: "available", digitalDetails: { subcategory: "security_antivirus" } },
    ]),
    employees: env([
      employee("emp-sa", "SUPER_ADMIN", "super-admin-pass"),
      employee("emp-pm", "PRODUCT_MANAGER", "product-pass-1", ["manage_products"]),
      employee("emp-acc", "ACCOUNTANT", "accountant-pass", ["manage_products"]),
      employee("emp-sales", "SALES_AGENT", "sales-pass-123", ["manage_orders"]),
    ]),
  });
}
const h = (s: CasMemStore) => createStoreDataHandler({ store: s as any, rateLimitStore: new CasMemStore() as any });
const clone = () => structuredClone(DEFAULT_CATEGORIES) as any[];

test.beforeEach(setupTestEnv);

test("CAT-1. Super Admin and manage_products can save categories with subcategories; the list is public", async () => {
  const s = seed();
  const pm = await loginToken(h(s), "product-pass-1");
  const list = clone();
  list.push({
    id: "accessoires_pc", nameFr: "Accessoires PC", nameAr: "ملحقات الحاسوب", icon: "mouse", accent: "cyan",
    active: true, showInMenu: true, featured: false, order: 11,
    subcategories: [
      { id: "souris", nameFr: "Souris", nameAr: "فأرة" },
      { id: "clavier", nameFr: "Clavier", nameAr: "لوحة مفاتيح" },
    ],
  });
  const r = await call(h(s), { action: "categoriesSave", categories: list }, { token: pm });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.categories.length, 11);
  const pub = await get(h(s));
  assert.equal(pub.json.data.categories.value.find((c: any) => c.id === "accessoires_pc").subcategories.length, 2);
});

test("CAT-2. Other employees, the accountant and the public cannot change categories", async () => {
  const s = seed();
  for (const pass of ["accountant-pass", "sales-pass-123"]) {
    const t = await loginToken(h(s), pass);
    assert.equal((await call(h(s), { action: "categoriesSave", categories: clone() }, { token: t })).status, 403);
    assert.equal((await call(h(s), { key: "categories", value: clone() }, { token: t })).status, 403);
  }
  assert.equal((await call(h(s), { action: "categoriesSave", categories: clone() })).status, 401);
  assert.equal(s.peek("categories"), null);
});

test("CAT-3. A category or subcategory used by products cannot be deleted (hiding is allowed)", async () => {
  const s = seed();
  const sa = await loginToken(h(s), "super-admin-pass");
  const noGaming = clone().filter((c) => c.id !== "gaming");
  const r1 = await call(h(s), { action: "categoriesSave", categories: noGaming }, { token: sa });
  assert.equal(r1.status, 409);
  assert.match(r1.json.error, /gaming/);
  const noSub = clone().map((c) => (c.id === "software_digital" ? { ...c, subcategories: c.subcategories.filter((x: any) => x.id !== "security_antivirus") } : c));
  assert.equal((await call(h(s), { action: "categoriesSave", categories: noSub }, { token: sa })).status, 409);
  const hidden = clone().map((c) => (c.id === "gaming" ? { ...c, active: false } : c));
  assert.equal((await call(h(s), { action: "categoriesSave", categories: hidden }, { token: sa })).status, 200);
  // Unused categories can be deleted
  const noPrinters = clone().filter((c) => c.id !== "printers");
  assert.equal((await call(h(s), { action: "categoriesSave", categories: noPrinters }, { token: sa })).status, 200);
});

test("CAT-4. Invalid lists are refused", async () => {
  const s = seed();
  const sa = await loginToken(h(s), "super-admin-pass");
  const bad = [
    [],
    [...clone(), { ...clone()[0] }],
    clone().map((c, i) => (i === 0 ? { ...c, nameAr: "" } : c)),
    clone().map((c, i) => (i === 0 ? { ...c, id: "Bad Id!" } : c)),
  ];
  for (const categories of bad) {
    const r = await call(h(s), { action: "categoriesSave", categories }, { token: sa });
    assert.ok(r.status === 400 || r.status === 409, JSON.stringify(r.json));
  }
});

test("CAT-5. Storefront registry: names, valid URLs, hidden categories, permanent ids", () => {
  setCategories(null);
  assert.equal(getCategoryName("gaming", "fr"), "Gaming & e-Sport");
  assert.equal(isValidCategoryId("software_digital"), true);
  const list = clone();
  list.push({ id: "moniteurs", nameFr: "Moniteurs", nameAr: "شاشات", icon: "monitor", accent: "teal", active: true, showInMenu: true, featured: false, order: 11, subcategories: [] });
  list[0] = { ...list[0], active: false };
  setCategories(list);
  assert.equal(getCategoryName("moniteurs", "ar"), "شاشات");
  assert.equal(isValidCategoryId("moniteurs"), true);
  assert.equal(isValidCategoryId("gaming"), false, "hidden category URL not valid");
  assert.equal(slugifyCategoryId("Écrans & Moniteurs", ["ecrans_moniteurs"]), "ecrans_moniteurs_2");
  setCategories(null);
});
