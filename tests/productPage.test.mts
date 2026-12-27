import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { renderProductPage } from "../netlify/lib/productPage.mts";
import { INITIAL_PRODUCT_SCRIPT_ID, parseInitialProduct } from "../src/utils/initialProduct.ts";
import { getProductRouteState, resolveRouteProduct } from "../src/utils/productRouteState.ts";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const pngPixel = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const categories = [{ id: "accessories", nameFr: "Accessoires", nameAr: "ملحقات", active: true }];
const base = {
  brand: "Other",
  category: "accessories",
  condition: "new",
  stock: 5,
  status: "available",
  priceDZD: 50000,
  purchasePriceDZD: 41234,
};
const products = [
  {
    ...base,
    id: "ht6",
    name: "Vidéoprojecteur Smartbarry HT6 Full HD (Data Show)",
    description: { fr: 'Image "Full HD" </script><script>alert(1)</script>', ar: "" },
    images: [pngPixel, "https://cdn.example.com/a.jpg"],
  },
  { ...base, id: "s1", name: "Souris", description: { fr: "", ar: "" }, images: [] },
  { ...base, id: "s2", name: "Souris", description: { fr: "", ar: "" }, images: [] },
];
const render = (routeParam: string, list: unknown = products) =>
  renderProductPage({ html, routeParam, products: list, categories });

const count = (text: string, re: RegExp) => (text.match(re) || []).length;
const embedded = (page: string) =>
  parseInitialProduct(
    page.match(new RegExp(`<script id="${INITIAL_PRODUCT_SCRIPT_ID}" type="application/json">([\\s\\S]*?)</script>`))?.[1]
  );

test("a product page carries its own title, canonical address and index permission", () => {
  const page = render("videoprojecteur-smartbarry-ht6-full-hd-data-show");
  assert.equal(page.status, 200);
  assert.match(page.html, /<title>Vidéoprojecteur Smartbarry HT6 Full HD \(Data Show\) \| TOP LAPTOP ALGERIE<\/title>/);
  assert.match(
    page.html,
    /rel="canonical" href="https:\/\/www\.toplaptop\.store\/product\/videoprojecteur-smartbarry-ht6-full-hd-data-show"/
  );
  assert.match(page.html, /<meta name="robots" content="index,follow/);
  assert.doesNotMatch(page.html, /noindex|introuvable/);
  // The general tags of the home page are replaced, not doubled.
  assert.equal(count(page.html, /<title>/g), 1);
  assert.equal(count(page.html, /rel="canonical"/g), 1);
  assert.equal(count(page.html, /name="robots"/g), 1);
  assert.equal(count(page.html, /name="description"/g), 1);
  assert.equal(count(page.html, /id="top-laptop-seo-jsonld"/g), 1);
  // The rest of the built page is untouched.
  assert.match(page.html, /<div id="root"><\/div>/);
  assert.match(page.html, /fbq\('init'/);
});

test("the Schema.org data describes the product", () => {
  const page = render("videoprojecteur-smartbarry-ht6-full-hd-data-show");
  const raw = page.html.match(/<script id="top-laptop-seo-jsonld"[^>]*>([\s\S]*?)<\/script>/)?.[1] || "";
  const node = JSON.parse(raw)["@graph"].find((n: Record<string, unknown>) => n["@type"] === "Product");
  assert.equal(node.offers.price, 50000);
  assert.deepEqual(node.image, [
    "https://www.toplaptop.store/product-image/ht6/0",
    "https://cdn.example.com/a.jpg",
  ]);
});

test("the product is embedded without private fields, inline photos or live markup", () => {
  const page = render("videoprojecteur-smartbarry-ht6-full-hd-data-show");
  const product = embedded(page.html);
  assert.equal(product?.id, "ht6");
  assert.deepEqual(product?.images, ["/product-image/ht6/0", "https://cdn.example.com/a.jpg"]);
  assert.equal(product?.description.fr, products[0].description.fr);
  assert.doesNotMatch(page.html, /41234|purchasePriceDZD|data:image/);
  assert.doesNotMatch(page.html, /<script>alert/);
});

test("same-name products keep the address used in the sitemap", () => {
  assert.match(render("souris--s2").html, /href="https:\/\/www\.toplaptop\.store\/product\/souris--s2"/);
});

test("a product that does not exist answers 404 and noindex", () => {
  const page = render("nope");
  assert.equal(page.status, 404);
  assert.match(page.html, /<meta name="robots" content="noindex,follow"/);
  assert.equal(embedded(page.html), null);
});

test("an unreadable product list is an error, never a 404", () => {
  assert.throws(() => render("nope", null));
  assert.throws(() => render("nope", { broken: true }));
});

test("the browser never says 'not found' before the live catalogue has answered", () => {
  const state = (catalogStatus: "loading" | "ready" | "unavailable", isSlow = false, hasProduct = false) =>
    getProductRouteState({ routeParam: "ht6", hasProduct, catalogStatus, isSlow });
  assert.equal(state("loading"), "loading");
  assert.equal(state("loading", true), "unavailable");
  assert.equal(state("unavailable"), "unavailable");
  assert.equal(state("ready"), "not-found");
  assert.equal(state("unavailable", false, true), "product");
  assert.equal(getProductRouteState({ routeParam: null, hasProduct: false, catalogStatus: "ready", isSlow: false }), "none");
});

test("the embedded product is used only until the live catalogue arrives", () => {
  const initialProduct = embedded(render("videoprojecteur-smartbarry-ht6-full-hd-data-show").html);
  const routeParam = "videoprojecteur-smartbarry-ht6-full-hd-data-show";
  const resolve = (catalogStatus: "loading" | "ready" | "unavailable", param = routeParam) =>
    resolveRouteProduct({ products: [], initialProduct, routeParam: param, catalogStatus })?.id ?? null;
  assert.equal(resolve("loading"), "ht6");
  assert.equal(resolve("unavailable"), "ht6");
  assert.equal(resolve("ready"), null);
  assert.equal(resolve("loading", "another-product"), null);
});
