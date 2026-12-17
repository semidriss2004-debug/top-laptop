// Builds sitemap.xml from the live store data, so a product or category added in
// the admin panel reaches Google without a new deploy.

export const SITE_ORIGIN = "https://www.toplaptop.store";

/** The original ten categories, used when no category list is stored yet. */
export const FALLBACK_CATEGORY_IDS = [
  "gaming",
  "professional",
  "business",
  "laptops",
  "desktops",
  "accessories",
  "components",
  "printers",
  "software_digital",
  "laptop_bags_cases",
];

type Rec = Record<string, unknown>;

function isRecord(v: unknown): v is Rec {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

export function slugifyProductName(text: string): string {
  const ascii = String(text || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return ascii || "product";
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function toDay(value: unknown, fallback: string): string {
  if (typeof value !== "string" || !value) return fallback;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? fallback : d.toISOString().slice(0, 10);
}

/** Visible category ids: the stored active ones, or the fallback list. */
export function activeCategoryIds(categories: unknown): string[] {
  if (!Array.isArray(categories) || categories.length === 0) return FALLBACK_CATEGORY_IDS;
  const ids = categories
    .filter((c): c is Rec => isRecord(c) && typeof c.id === "string" && /^[a-z0-9_]{2,40}$/.test(c.id))
    .filter((c) => c.active !== false)
    .map((c) => c.id as string);
  return ids.length > 0 ? ids : FALLBACK_CATEGORY_IDS;
}

export interface SitemapInput {
  products: unknown;
  categories: unknown;
  origin?: string;
  now?: Date;
}

/**
 * Home page, every visible category that has at least one product, and every
 * product shown in the shop (not discontinued, in a visible category).
 */
export function buildSitemapXml({ products, categories, origin = SITE_ORIGIN, now = new Date() }: SitemapInput): string {
  const today = now.toISOString().slice(0, 10);
  const categorySet = new Set(activeCategoryIds(categories));

  const seenIds = new Set<string>();
  const publicProducts: Rec[] = [];
  for (const p of Array.isArray(products) ? products : []) {
    if (!isRecord(p)) continue;
    if (typeof p.id !== "string" || !p.id.trim()) continue;
    if (typeof p.name !== "string" || !p.name.trim()) continue;
    if (seenIds.has(p.id)) continue;
    if (p.discontinued === true) continue;
    if (typeof p.category !== "string" || !categorySet.has(p.category)) continue;
    seenIds.add(p.id);
    publicProducts.push(p);
  }

  const usedCategories = [...categorySet].filter((id) => publicProducts.some((p) => p.category === id));

  const urls: Array<{ loc: string; lastmod: string; changefreq: string; priority: string }> = [];
  const seenLocs = new Set<string>();
  const add = (loc: string, lastmod: string, changefreq: string, priority: string) => {
    if (seenLocs.has(loc)) return;
    seenLocs.add(loc);
    urls.push({ loc, lastmod, changefreq, priority });
  };

  add(`${origin}/`, today, "daily", "1.0");
  for (const id of usedCategories) {
    add(`${origin}/category/${encodeURIComponent(id)}`, today, "daily", "0.8");
  }
  for (const p of publicProducts) {
    const base = slugifyProductName(p.name as string);
    const collides = publicProducts.some((o) => o.id !== p.id && slugifyProductName(o.name as string) === base);
    const slug = collides ? `${base}--${encodeURIComponent(p.id as string)}` : base;
    add(`${origin}/product/${slug}`, toDay(p.updatedAt ?? p.createdAt, today), "weekly", "0.9");
  }

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...urls.map(
      (u) =>
        `  <url>\n    <loc>${escapeXml(u.loc)}</loc>\n    <lastmod>${u.lastmod}</lastmod>\n    <changefreq>${u.changefreq}</changefreq>\n    <priority>${u.priority}</priority>\n  </url>`
    ),
    "</urlset>",
    "",
  ].join("\n");
}
