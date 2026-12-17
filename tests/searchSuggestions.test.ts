import assert from "node:assert/strict";
import test from "node:test";
import {
  buildSearchIndex,
  buildSearchSuggestions,
  countMatches,
  normalizeSearchText,
} from "../src/utils/searchSuggestions.ts";
import { DEFAULT_CATEGORIES } from "../src/data/defaultCategories.ts";

const base = {
  sku: "", barcode: "", purchasePriceDZD: 0, profitDZD: 0, profitMarginPercent: 0,
  stock: 0, minStockAlert: 3, condition: "new", status: "available", images: [],
  description: { fr: "", ar: "" },
};
const products = [
  { ...base, id: "1", name: "HP EliteBook 840 G8 i5 16Go", brand: "HP", category: "business", priceDZD: 90000 },
  { ...base, id: "2", name: "Souris sans fil Logitech M185", brand: "Other", category: "accessories", priceDZD: 2500 },
  { ...base, id: "3", name: "Écran Samsung 24 pouces IPS", brand: "Other", category: "accessories", priceDZD: 25000 },
  { ...base, id: "4", name: "Windows 11 Pro - Licence", brand: "Microsoft", category: "software_digital", priceDZD: 3000 },
  { ...base, id: "5", name: "Câble HDMI 2m", brand: "Other", category: "accessories", priceDZD: 800 },
  // deno-lint-ignore no-explicit-any
] as any[];
const index = buildSearchIndex(products, DEFAULT_CATEGORIES);
const suggest = (q: string, lang: "ar" | "fr" = "ar") =>
  buildSearchSuggestions(q, products, DEFAULT_CATEGORIES, lang, index);

test("normalizer ignores case, French accents and Arabic letter forms", () => {
  assert.equal(normalizeSearchText("Écran  CÂBLE"), "ecran cable");
  assert.equal(normalizeSearchText("فأرة"), normalizeSearchText("فارة"));
  assert.equal(normalizeSearchText("شاشة"), "شاشه");
  assert.equal(normalizeSearchText("أوفيس"), "اوفيس");
});

test("nothing is suggested before 2 letters", () => {
  assert.deepEqual(suggest("ل"), []);
  assert.deepEqual(suggest(" "), []);
});

test("'لاب' completes to 'لابتوب' and lists the laptop", () => {
  const s = suggest("لاب");
  const term = s.find((x) => x.kind === "term");
  assert.ok(term && term.kind === "term");
  assert.equal(term.label, "لابتوب");
  assert.equal(term.count, 1);
  assert.ok(s.some((x) => x.kind === "product" && x.product.id === "1"));
  // Choosing the word gives the same products in the catalogue.
  assert.equal(countMatches(products, index, "لابتوب"), 1);
});

test("Arabic words find products named in French", () => {
  assert.equal(countMatches(products, index, "فأرة"), 1);
  assert.equal(countMatches(products, index, "ماوس"), 1);
  assert.equal(countMatches(products, index, "شاشة"), 1);
  assert.equal(countMatches(products, index, "ويندوز"), 1);
  assert.equal(countMatches(products, index, "كابل"), 1);
});

test("Latin search is accent-insensitive and completes French words", () => {
  assert.equal(countMatches(products, index, "ecran"), 1);
  assert.equal(countMatches(products, index, "cable"), 1);
  const s = suggest("sou", "fr");
  assert.ok(s.some((x) => x.kind === "term" && x.label === "Souris"));
  assert.ok(s.some((x) => x.kind === "product" && x.product.id === "2"));
});

test("words with no product behind them are not suggested", () => {
  const s = suggest("طاب"); // printers: none in this shop
  assert.ok(!s.some((x) => x.kind === "term"));
  assert.ok(!s.some((x) => x.kind === "category"));
});

test("brand detection needs a word start ('hp' is not found inside other words)", () => {
  const extra = [
    // deno-lint-ignore no-explicit-any
    { ...base, id: "9", name: "Licence PHP Storm", brand: "Other", category: "software_digital", priceDZD: 1 } as any,
  ];
  const idx = buildSearchIndex(extra, DEFAULT_CATEGORIES);
  assert.equal(countMatches(extra, idx, "اتش بي"), 0);
});

test("a matching category is offered with its product count", () => {
  const s = suggest("اكسس");
  const cat = s.find((x) => x.kind === "category");
  assert.ok(cat && cat.kind === "category");
  assert.equal(cat.categoryId, "accessories");
  assert.equal(cat.count, 3);
});
