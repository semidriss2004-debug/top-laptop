// Builds the HTML of a /product/<address> page with the product already inside:
// its title, description, canonical address, Schema.org data, and the product
// itself as JSON. Google and slow phones then no longer depend on the full
// catalogue download to know that the product exists.

import type { CategoryDef, DeliveryCompany, Product, StoreSettings } from "../../src/types/index.ts";
import { buildSeoHead, type SeoHead } from "../../src/utils/seo.ts";
import { findProductByRouteParam } from "../../src/utils/productRouting.ts";
import { getActiveCategories, setCategories } from "../../src/utils/categoryRegistry.ts";
import { INITIAL_PRODUCT_SCRIPT_ID } from "../../src/utils/initialProduct.ts";
import { normalizeProductList } from "./products.mts";
import { sanitizeProducts } from "./publicProducts.mts";

const INLINE_PHOTO = /^data:image\/(?:webp|jpeg|jpg|png|gif|avif);base64,/i;

/** Photos stored inside the product are replaced by their /product-image address. */
export function withPhotoAddresses(product: Product): Product {
  if (!Array.isArray(product.images)) return product;
  const images = product.images.flatMap((img, index) => {
    if (typeof img !== "string" || !img) return [];
    if (!img.startsWith("data:")) return [img];
    return INLINE_PHOTO.test(img) ? [`/product-image/${encodeURIComponent(product.id)}/${index}`] : [];
  });
  return { ...product, images };
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** JSON that is safe inside a <script> element. */
function scriptJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Replaces the head tags of the built index.html with those of one page. */
export function applyHeadToHtml(html: string, head: SeoHead, product: Product | null): string {
  if (!/<\/head>/i.test(html) || !html.includes('id="root"')) {
    throw new Error("Unexpected index.html");
  }
  let out = html
    .replace(/<html\b[^>]*>/i, () => `<html lang="${head.lang}" dir="${head.dir}">`)
    .replace(/<title>[\s\S]*?<\/title>/i, "")
    .replace(/<link\b[^>]*\brel="canonical"[^>]*>/gi, "")
    .replace(/<script\b[^>]*\bid="top-laptop-seo-jsonld"[^>]*>[\s\S]*?<\/script>/gi, "");

  const tags = [`<title>${escapeHtml(head.title)}</title>`];
  for (const { attribute, key, content } of head.metas) {
    out = out.replace(new RegExp(`<meta\\b[^>]*\\b${attribute}="${escapeRegExp(key)}"[^>]*>`, "gi"), "");
    if (content !== null) tags.push(`<meta ${attribute}="${escapeHtml(key)}" content="${escapeHtml(content)}" />`);
  }
  tags.push(`<link rel="canonical" href="${escapeHtml(head.canonical)}" />`);
  if (head.jsonLd) {
    tags.push(`<script id="top-laptop-seo-jsonld" type="application/ld+json">${scriptJson(head.jsonLd)}</script>`);
  }
  if (product) {
    tags.push(`<script id="${INITIAL_PRODUCT_SCRIPT_ID}" type="application/json">${scriptJson(product)}</script>`);
  }
  return out.replace(/<\/head>/i, () => `${tags.join("\n    ")}\n  </head>`);
}

export interface ProductPageInput {
  html: string;
  routeParam: string;
  products: unknown;
  categories?: unknown;
  settings?: unknown;
  deliveryCompanies?: unknown;
}

export interface ProductPageResult {
  status: 200 | 404;
  html: string;
}

export function renderProductPage(input: ProductPageInput): ProductPageResult {
  // An unreadable or missing list is a failure, never "this product does not exist".
  if (!Array.isArray(input.products)) throw new Error("Product list unavailable");

  setCategories(Array.isArray(input.categories) ? (input.categories as CategoryDef[]) : null);
  const visibleCategories = new Set(getActiveCategories().map((c) => c.id));

  const products = (
    sanitizeProducts(normalizeProductList(input.products), { includeCosts: false, includeLicenseKeys: false, includeStock: false }) as Product[]
  ).filter((p) => p && typeof p.id === "string" && typeof p.name === "string");

  const found = findProductByRouteParam(products, input.routeParam);
  const product = found ? withPhotoAddresses(found) : null;

  const head = buildSeoHead({
    product,
    allProducts: products.filter((p) => !p.discontinued && visibleCategories.has(p.category)),
    category: null,
    categoryLabel: "",
    language: "fr",
    settings: (input.settings ?? null) as Partial<StoreSettings> | null,
    deliveryCompanies: Array.isArray(input.deliveryCompanies) ? (input.deliveryCompanies as DeliveryCompany[]) : undefined,
    isNotFound: !product,
  });

  return { status: product ? 200 : 404, html: applyHeadToHtml(input.html, head, product) };
}
