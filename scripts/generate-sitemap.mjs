import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const OUTPUT_PATH = path.join(ROOT_DIR, 'public', 'sitemap.xml');

const SITE_ORIGIN = 'https://www.toplaptop.store';
const CLOUD_ENDPOINT = 'https://top-laptop-dz-store.netlify.app/.netlify/functions/store-data';

const PUBLIC_CATEGORIES = [
  'gaming',
  'professional',
  'business',
  'laptops',
  'desktops',
  'accessories',
  'components',
  'printers',
  'software_digital',
  'laptop_bags_cases',
];

function slugifyProductName(text) {
  const ascii = String(text || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return ascii || 'product';
}

function buildProductSlug(product, allProducts) {
  const baseSlug = slugifyProductName(product.name);
  const hasCollision = allProducts.some(
    (p) => p.id !== product.id && slugifyProductName(p.name) === baseSlug
  );
  return hasCollision ? `${baseSlug}--${encodeURIComponent(product.id)}` : baseSlug;
}

function escapeXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function toW3CDate(isoOrDate, fallbackDate) {
  if (!isoOrDate) return fallbackDate;
  const d = new Date(isoOrDate);
  if (Number.isNaN(d.getTime())) return fallbackDate;
  return d.toISOString().slice(0, 10);
}

// Category ids come from the admin-managed list in the store (visible ones
// only); the original ten are the fallback when the list is not available.
let liveCategoryIds = null;

async function fetchLiveProducts() {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    const res = await fetch(`${CLOUD_ENDPOINT}?t=${Date.now()}`, {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (res.ok) {
      const json = await res.json();
      const cloudCategories = json?.data?.categories?.value;
      if (Array.isArray(cloudCategories) && cloudCategories.length > 0) {
        liveCategoryIds = cloudCategories
          .filter((c) => c && typeof c.id === 'string' && /^[a-z0-9_]{2,40}$/.test(c.id) && c.active !== false)
          .map((c) => c.id);
      }
      const cloudProducts = json?.data?.products?.value;
      if (Array.isArray(cloudProducts) && cloudProducts.length > 0) {
        return cloudProducts;
      }
    }
  } catch {
    // Offline fallback handled below
  }
  return null;
}

function parseInitialProductsFallback() {
  try {
    const src = fs.readFileSync(path.join(ROOT_DIR, 'src', 'data', 'initialProducts.ts'), 'utf8');
    const matches = [...src.matchAll(/id:\s*'([^']+)'[\s\S]*?name:\s*'((?:\\'|[^'])+)'[\s\S]*?category:\s*'([^']+)'/g)];
    return matches.map((m) => ({
      id: m[1],
      name: m[2].replace(/\\'/g, "'"),
      category: m[3],
    }));
  } catch {
    return [];
  }
}

async function main() {
  const today = new Date().toISOString().slice(0, 10);
  let products = await fetchLiveProducts();

  if (!products) {
    // If offline and a valid sitemap.xml already exists, keep it intact rather than downgrading
    if (fs.existsSync(OUTPUT_PATH)) {
      console.log('Cloud unreachable; keeping existing public/sitemap.xml.');
      return;
    }
    products = parseInitialProductsFallback();
  }

  // Deduplicate by ID, restrict to valid active public products, and guard against duplicate <loc> URLs
  const categoryIds = liveCategoryIds && liveCategoryIds.length > 0 ? liveCategoryIds : PUBLIC_CATEGORIES;
  const validCategorySet = new Set(categoryIds);
  const seenIds = new Set();
  const publicProducts = [];
  for (const p of products) {
    if (!p || typeof p.id !== 'string' || !p.id.trim() || typeof p.name !== 'string' || !p.name.trim()) {
      continue;
    }
    if (seenIds.has(p.id)) continue;
    if (p.category && !validCategorySet.has(p.category)) continue;
    if (p.discontinued === true) continue;
    seenIds.add(p.id);
    publicProducts.push(p);
  }

  const seenLocs = new Set();
  const urls = [];
  const pushUniqueUrl = (entry) => {
    if (seenLocs.has(entry.loc)) return;
    seenLocs.add(entry.loc);
    urls.push(entry);
  };

  // 1. Homepage
  pushUniqueUrl({
    loc: `${SITE_ORIGIN}/`,
    lastmod: today,
    changefreq: 'daily',
    priority: '1.0',
  });

  // 2. Public Category Pages
  // Only categories that have at least one product (empty pages hurt on Google).
  for (const cat of categoryIds.filter((c) => publicProducts.some((p) => p.category === c))) {
    pushUniqueUrl({
      loc: `${SITE_ORIGIN}/category/${encodeURIComponent(cat)}`,
      lastmod: today,
      changefreq: 'daily',
      priority: '0.8',
    });
  }

  // 3. Active Public Product Landing Pages
  for (const prod of publicProducts) {
    const slug = buildProductSlug(prod, publicProducts);
    pushUniqueUrl({
      loc: `${SITE_ORIGIN}/product/${slug}`,
      lastmod: toW3CDate(prod.updatedAt || prod.createdAt, today),
      changefreq: 'weekly',
      priority: '0.9',
    });
  }

  const xmlLines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...urls.map(
      (u) =>
        `  <url>\n    <loc>${escapeXml(u.loc)}</loc>\n    <lastmod>${escapeXml(u.lastmod)}</lastmod>\n    <changefreq>${u.changefreq}</changefreq>\n    <priority>${u.priority}</priority>\n  </url>`
    ),
    '</urlset>',
    '',
  ];

  fs.mkdirSync(path.dirname(OUTPUT_PATH), { recursive: true });
  fs.writeFileSync(OUTPUT_PATH, xmlLines.join('\n'), 'utf8');
  console.log(`Generated ${OUTPUT_PATH} with ${urls.length} public URLs (1 home + ${PUBLIC_CATEGORIES.length} categories + ${publicProducts.length} products).`);
}

main();
