import type { CategoryDef, Product } from '../types';

/**
 * Shared storefront search: one normalizer and one "searchable text" per product,
 * used both by the catalogue filter and by the suggestions under the search box,
 * so every suggestion leads to products that really exist.
 */

/** Lower-case, accent-free, Arabic-letter-insensitive text. */
export function normalizeSearchText(txt: unknown): string {
  return String(txt ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '') // Latin accents (é -> e)
    .toLowerCase()
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '') // harakat, hamza marks, tatweel
    .replace(/\s+/g, ' ')
    .trim();
}

export function splitSearchKeywords(query: string): string[] {
  return normalizeSearchText(query).split(' ').filter(Boolean);
}

/**
 * Everyday words (Arabic, French, English) for what the shop sells. A product gets
 * a group's words in its searchable text when it belongs to one of the group's
 * categories or its name/brand contains one of the group's `detect` words.
 * `ar` and `fr` are the words shown first in the suggestions.
 */
interface TermGroup {
  id: string;
  ar: string;
  fr: string;
  words: string[];
  categories?: string[];
  detect?: string[];
}

export const SEARCH_TERM_GROUPS: TermGroup[] = [
  {
    id: 'laptop', ar: 'لابتوب', fr: 'PC portable',
    words: ['لاب توب', 'حاسوب محمول', 'كمبيوتر محمول', 'جهاز محمول', 'ordinateur portable', 'laptop', 'notebook'],
    categories: ['laptops', 'gaming', 'professional', 'business'],
    detect: ['laptop', 'notebook', 'pc portable', 'ordinateur portable', 'macbook', 'thinkpad', 'elitebook', 'probook',
      'latitude', 'vivobook', 'zenbook', 'ideapad', 'inspiron', 'vostro', 'legion', 'victus', 'pavilion', 'predator',
      'aspire', 'xps'],
  },
  {
    id: 'desktop', ar: 'كمبيوتر مكتبي', fr: 'PC de bureau',
    words: ['حاسوب مكتبي', 'جهاز مكتبي', 'ordinateur de bureau', 'unite centrale', 'desktop', 'all in one'],
    categories: ['desktops'],
    detect: ['desktop', 'unite centrale', 'all in one', 'all-in-one', 'imac'],
  },
  {
    id: 'monitor', ar: 'شاشة', fr: 'Écran',
    words: ['شاشات', 'moniteur', 'monitor', 'display'],
    detect: ['ecran', 'moniteur', 'monitor'],
  },
  {
    id: 'mouse', ar: 'فأرة', fr: 'Souris',
    words: ['ماوس', 'فارة كمبيوتر', 'mouse'],
    detect: ['souris', 'mouse'],
  },
  {
    id: 'keyboard', ar: 'لوحة مفاتيح', fr: 'Clavier',
    words: ['كيبورد', 'keyboard'],
    detect: ['clavier', 'keyboard'],
  },
  {
    id: 'headset', ar: 'سماعة', fr: 'Casque',
    words: ['سماعات', 'كاسك', 'ecouteurs', 'headset', 'headphones'],
    detect: ['casque', 'ecouteur', 'headset', 'headphone', 'earbuds', 'airpods'],
  },
  {
    id: 'cable', ar: 'كابل', fr: 'Câble',
    words: ['كابلات', 'سلك', 'cordon', 'cable'],
    detect: ['cable', 'cordon'],
  },
  {
    id: 'adapter', ar: 'محول', fr: 'Adaptateur',
    words: ['محولات', 'مقبس متعدد', 'convertisseur', 'hub usb', 'adapter'],
    detect: ['adaptateur', 'convertisseur', 'hub', 'dongle', 'adapter'],
  },
  {
    id: 'charger', ar: 'شاحن', fr: 'Chargeur',
    words: ['شواحن', 'alimentation', 'charger'],
    detect: ['chargeur', 'charger', 'alimentation'],
  },
  {
    id: 'storage', ar: 'قرص تخزين', fr: 'Disque SSD',
    words: ['هارد ديسك', 'ذاكرة تخزين', 'disque dur', 'ssd', 'hdd', 'nvme'],
    detect: ['ssd', 'hdd', 'nvme', 'disque'],
  },
  {
    id: 'bag', ar: 'حقيبة', fr: 'Sacoche',
    words: ['حقائب', 'شنطة', 'sac a dos', 'housse', 'backpack'],
    categories: ['laptop_bags_cases'],
    detect: ['sacoche', 'sac a dos', 'housse', 'backpack', 'sleeve'],
  },
  {
    id: 'license', ar: 'رخصة', fr: 'Licence',
    words: ['رخص', 'برنامج', 'برامج', 'مفتاح تفعيل', 'logiciel', 'license'],
    categories: ['software_digital'],
  },
  {
    id: 'windows', ar: 'ويندوز', fr: 'Windows',
    words: [],
    detect: ['windows'],
  },
  {
    id: 'office', ar: 'أوفيس', fr: 'Office',
    words: ['اوفيس', 'مايكروسوفت أوفيس'],
    detect: ['office', 'microsoft 365'],
  },
  {
    id: 'antivirus', ar: 'مضاد فيروسات', fr: 'Antivirus',
    words: ['حماية'],
    detect: ['antivirus', 'kaspersky', 'eset', 'norton', 'bitdefender'],
  },
  {
    id: 'printer', ar: 'طابعة', fr: 'Imprimante',
    words: ['طابعات', 'printer'],
    categories: ['printers'],
    detect: ['imprimante', 'printer'],
  },
  {
    id: 'gaming', ar: 'قيمينق', fr: 'Gaming',
    words: ['قيمنق', 'جيمنج', 'العاب', 'gamer'],
    categories: ['gaming'],
    detect: ['gaming', 'gamer', 'rtx'],
  },
  { id: 'macbook', ar: 'ماك بوك', fr: 'MacBook', words: ['ماكبوك'], detect: ['macbook'] },
  { id: 'apple', ar: 'آبل', fr: 'Apple', words: ['ابل'], detect: ['apple'] },
  { id: 'hp', ar: 'اتش بي', fr: 'HP', words: [], detect: ['hp'] },
  { id: 'dell', ar: 'ديل', fr: 'Dell', words: [], detect: ['dell'] },
  { id: 'lenovo', ar: 'لينوفو', fr: 'Lenovo', words: [], detect: ['lenovo'] },
  { id: 'asus', ar: 'أسوس', fr: 'ASUS', words: [], detect: ['asus'] },
  { id: 'acer', ar: 'أيسر', fr: 'Acer', words: [], detect: ['acer'] },
  { id: 'msi', ar: 'ام اس اي', fr: 'MSI', words: [], detect: ['msi'] },
  { id: 'logitech', ar: 'لوجيتك', fr: 'Logitech', words: [], detect: ['logitech'] },
  { id: 'samsung', ar: 'سامسونج', fr: 'Samsung', words: ['سامسونغ'], detect: ['samsung'] },
];

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Detect words must start a word (so "hp" does not match inside "php").
const GROUP_DETECTORS = SEARCH_TERM_GROUPS.map((g) => ({
  group: g,
  categories: new Set(g.categories || []),
  regex: g.detect && g.detect.length
    ? new RegExp(`(^|[^a-z0-9])(${g.detect.map((w) => escapeRegExp(normalizeSearchText(w))).join('|')})`)
    : null,
}));

/** Ids of the term groups a product belongs to. */
export function productTermGroups(product: Product): string[] {
  const nameText = normalizeSearchText(`${product.name || ''} ${product.brand || ''}`);
  const ids: string[] = [];
  for (const d of GROUP_DETECTORS) {
    if (d.categories.has(product.category) || (d.regex && d.regex.test(nameText))) {
      ids.push(d.group.id);
    }
  }
  return ids;
}

/** Normalized text that search keywords are matched against. */
export function buildProductSearchText(product: Product, categories: CategoryDef[] = []): string {
  const cat = categories.find((c) => c.id === product.category);
  const subId = product.subcategory || product.digitalDetails?.subcategory || product.bagDetails?.subcategory;
  const sub = cat && subId ? cat.subcategories.find((s) => s.id === subId) : undefined;
  const groupWords = productTermGroups(product).flatMap((id) => {
    const g = SEARCH_TERM_GROUPS.find((x) => x.id === id)!;
    return [g.ar, g.fr, ...g.words];
  });

  return normalizeSearchText(
    [
      product.name,
      product.brand,
      product.category,
      product.sku,
      product.barcode,
      product.description?.fr,
      product.description?.ar,
      product.processor,
      product.ram,
      product.storage,
      product.gpu,
      product.screenSize,
      product.digitalDetails?.subcategory,
      product.digitalDetails?.licenseType,
      product.digitalDetails?.duration,
      product.digitalDetails?.activationInstructions?.fr,
      product.digitalDetails?.activationInstructions?.ar,
      product.bagDetails?.subcategory,
      product.bagDetails?.material,
      product.bagDetails?.color,
      product.bagDetails?.compatibleSizes?.join(' '),
      cat?.nameFr,
      cat?.nameAr,
      cat?.menuNameFr,
      cat?.menuNameAr,
      sub?.nameFr,
      sub?.nameAr,
      ...groupWords,
    ]
      .filter(Boolean)
      .join(' | ')
  );
}

export type SearchIndex = Map<string, string>;

export function buildSearchIndex(products: Product[], categories: CategoryDef[] = []): SearchIndex {
  const index: SearchIndex = new Map();
  for (const p of products) index.set(p.id, buildProductSearchText(p, categories));
  return index;
}

export function matchesKeywords(text: string, keywords: string[]): boolean {
  return keywords.every((kw) => text.includes(kw));
}

export function countMatches(products: Product[], index: SearchIndex, query: string): number {
  const keywords = splitSearchKeywords(query);
  if (!keywords.length) return products.length;
  let n = 0;
  for (const p of products) if (matchesKeywords(index.get(p.id) || '', keywords)) n++;
  return n;
}

// ---------------------------------------------------------------------------
// Suggestions under the search box
// ---------------------------------------------------------------------------

export type SearchSuggestion =
  | { kind: 'term'; key: string; label: string; query: string; count: number }
  | { kind: 'category'; key: string; label: string; categoryId: string; count: number }
  | { kind: 'product'; key: string; product: Product };

export const MIN_SUGGESTION_CHARS = 2;

const wordStarts = (text: string, prefix: string) =>
  text.startsWith(prefix) || text.includes(` ${prefix}`);

export function buildSearchSuggestions(
  rawQuery: string,
  products: Product[],
  categories: CategoryDef[],
  language: 'ar' | 'fr',
  index: SearchIndex = buildSearchIndex(products, categories),
  limits = { terms: 3, categories: 2, products: 5 }
): SearchSuggestion[] {
  const q = normalizeSearchText(rawQuery);
  if (q.replace(/\s/g, '').length < MIN_SUGGESTION_CHARS) return [];
  const keywords = q.split(' ');
  const last = keywords[keywords.length - 1];
  const before = keywords.slice(0, -1);
  const beforeRaw = rawQuery.trim().split(/\s+/).slice(0, -1).join(' ');

  // 1. Word completions ("لاب" -> "لابتوب"), only when they lead to products.
  const terms: Extract<SearchSuggestion, { kind: 'term' }>[] = [];
  const seenTerm = new Set<string>();
  for (const g of SEARCH_TERM_GROUPS) {
    if (terms.length >= limits.terms) break;
    const ordered = language === 'ar' ? [g.ar, g.fr, ...g.words] : [g.fr, g.ar, ...g.words];
    const hit = ordered.find((w) => wordStarts(normalizeSearchText(w), last));
    if (!hit) continue;
    const nHit = normalizeSearchText(hit);
    const fullNorm = [...before, nHit].join(' ');
    if (fullNorm === q || seenTerm.has(fullNorm)) continue;
    const queryText = beforeRaw ? `${beforeRaw} ${hit}` : hit;
    const count = countMatches(products, index, queryText);
    if (!count) continue;
    seenTerm.add(fullNorm);
    terms.push({ kind: 'term', key: `term:${g.id}`, label: queryText, query: queryText, count });
  }

  // 2. Categories whose name matches (only when the query is a single word or more of their name).
  const cats: Extract<SearchSuggestion, { kind: 'category' }>[] = [];
  for (const c of categories) {
    if (cats.length >= limits.categories) break;
    const names = [c.nameAr, c.nameFr, c.menuNameAr, c.menuNameFr].filter(Boolean).map(normalizeSearchText);
    if (!names.some((n) => wordStarts(n, q))) continue;
    const count = products.filter((p) => p.category === c.id).length;
    if (!count) continue;
    cats.push({
      kind: 'category',
      key: `cat:${c.id}`,
      label: language === 'ar' ? c.nameAr : c.nameFr,
      categoryId: c.id,
      count,
    });
  }

  // 3. Products that match, names starting with the query first.
  const scored: { p: Product; score: number }[] = [];
  for (const p of products) {
    if (!matchesKeywords(index.get(p.id) || '', keywords)) continue;
    const name = normalizeSearchText(p.name);
    const score = name.startsWith(q) ? 0 : wordStarts(name, q) ? 1 : name.includes(q) ? 2 : 3;
    scored.push({ p, score });
  }
  scored.sort((a, b) => a.score - b.score || (b.p.isFeatured ? 1 : 0) - (a.p.isFeatured ? 1 : 0));
  const prods = scored
    .slice(0, limits.products)
    .map(({ p }) => ({ kind: 'product' as const, key: `p:${p.id}`, product: p }));

  return [...terms, ...cats, ...prods];
}
