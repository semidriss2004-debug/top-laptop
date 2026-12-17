import { test } from "node:test";
import assert from "node:assert/strict";
import { buildSitemapXml } from "../netlify/lib/sitemap.mts";

const now = new Date("2026-12-17T10:00:00Z");
const categories = [
  { id: "laptops", active: true },
  { id: "desktops", active: true },
  { id: "old_stuff", active: false },
];

test("lists home, categories with products, and visible products", () => {
  const xml = buildSitemapXml({
    products: [
      { id: "p1", name: "Lenovo IdeaPad 5", category: "laptops", updatedAt: "2026-12-10T08:00:00Z" },
      { id: "p2", name: "Hidden one", category: "laptops", discontinued: true },
      { id: "p3", name: "Old thing", category: "old_stuff" },
    ],
    categories,
    now,
  });
  assert.match(xml, /<loc>https:\/\/www\.toplaptop\.store\/<\/loc>/);
  assert.match(xml, /\/category\/laptops<\/loc>/);
  assert.doesNotMatch(xml, /\/category\/desktops/); // no products in it
  assert.doesNotMatch(xml, /old_stuff|old-thing|hidden-one/);
  assert.match(xml, /\/product\/lenovo-ideapad-5<\/loc>\n    <lastmod>2026-12-10<\/lastmod>/);
});

test("same names get the id suffix", () => {
  const xml = buildSitemapXml({
    products: [
      { id: "a1", name: "Souris", category: "laptops" },
      { id: "a2", name: "Souris", category: "laptops" },
    ],
    categories,
    now,
  });
  assert.match(xml, /\/product\/souris--a1</);
  assert.match(xml, /\/product\/souris--a2</);
});

test("falls back to the original categories when none are stored", () => {
  const xml = buildSitemapXml({ products: [{ id: "x", name: "Clavier", category: "accessories" }], categories: null, now });
  assert.match(xml, /\/category\/accessories</);
  assert.match(xml, /\/product\/clavier</);
});

test("escapes special characters", () => {
  const xml = buildSitemapXml({
    products: [{ id: "q&1", name: "A", category: "laptops" }, { id: "q2", name: "A", category: "laptops" }],
    categories,
    now,
  });
  assert.match(xml, /a--q%261/);
});
