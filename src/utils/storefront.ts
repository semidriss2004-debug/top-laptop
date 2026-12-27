import type { CategoryDef, Product } from '../types';
import { hasRealDiscount } from './pricing';

/** Categories that have at least one product to show; empty ones stay hidden from visitors. */
export function categoriesWithProducts(categories: CategoryDef[], products: Product[]): CategoryDef[] {
  const used = new Set<string>(products.map((p) => p.category));
  return categories.filter((c) => used.has(c.id));
}

export interface ProductGroup {
  id: string;
  nameFr: string;
  nameAr: string;
  products: Product[];
}

// "Accessories" holds very different things, so the entry screen names them by
// what they are, read from the product name.
const ACCESSORY_KINDS: { id: string; nameFr: string; nameAr: string; match: RegExp }[] = [
  { id: 'projector', nameFr: 'Vidéoprojecteurs', nameAr: 'أجهزة عرض', match: /projecteur|data ?show|projector/i },
  { id: 'controller', nameFr: 'Manettes', nameAr: 'مانيتات', match: /manette|gamepad|controller/i },
  { id: 'keyboard', nameFr: 'Claviers', nameAr: 'لوحات مفاتيح', match: /clavier|keyboard/i },
  { id: 'headset', nameFr: 'Casques', nameAr: 'سماعات', match: /casque|headset|écouteurs/i },
  { id: 'mouse', nameFr: 'Souris', nameAr: 'فأرات', match: /souris|mouse/i },
];

/**
 * What the shop sells, in the category order of the admin panel. Accessories are
 * split by kind; accessories of no known kind stay under the category name.
 */
export function groupProducts(categories: CategoryDef[], products: Product[]): ProductGroup[] {
  return categoriesWithProducts(categories, products).flatMap((c) => {
    const own: ProductGroup = {
      id: c.id,
      nameFr: c.menuNameFr || c.nameFr,
      nameAr: c.menuNameAr || c.nameAr,
      products: products.filter((p) => p.category === c.id),
    };
    if (c.id !== 'accessories') return [own];
    const kindOf = (p: Product) => ACCESSORY_KINDS.find((k) => k.match.test(p.name))?.id;
    const kinds = ACCESSORY_KINDS.map(({ id, nameFr, nameAr }) => ({
      id,
      nameFr,
      nameAr,
      products: own.products.filter((p) => kindOf(p) === id),
    }));
    return [...kinds, { ...own, products: own.products.filter((p) => !kindOf(p)) }].filter(
      (g) => g.products.length > 0
    );
  });
}

export interface StageItem {
  product: Product;
  group: ProductGroup;
}

/**
 * Products for the home page stage: one per group first, then more products
 * until `limit` is reached. In-stock products come first, then real discounts.
 */
export function pickStage(groups: ProductGroup[], limit = 4): StageItem[] {
  const rank = ({ product: p }: StageItem) => (p.stock > 0 ? 0 : 2) + (hasRealDiscount(p) ? 0 : 1);
  const ranked = groups.map((group) =>
    group.products
      .filter((p) => Boolean(p.images?.[0]))
      .map((product) => ({ product, group }))
      .sort((a, b) => rank(a) - rank(b))
  );
  const firsts = ranked.flatMap((items) => items.slice(0, 1));
  const others = ranked.flatMap((items) => items.slice(1));
  return [...firsts, ...others].slice(0, limit);
}

/** "Aaa, bbb et ccc" (names like "PC" keep their capitals) / "أ، ب وج" */
export function joinNames(names: string[], language: string): string {
  if (names.length < 2) return names[0] || '';
  if (language === 'ar') {
    return `${names.slice(0, -1).join('، ')} و${names[names.length - 1]}`;
  }
  const inline = names.map((n, i) => (i > 0 && /^\p{Lu}\p{Ll}/u.test(n) ? n[0].toLowerCase() + n.slice(1) : n));
  return `${inline.slice(0, -1).join(', ')} et ${inline[inline.length - 1]}`;
}

/** Warranty length with the right plural; empty when the product has no warranty set. */
export function warrantyLabel(months: number | undefined, language: string): string {
  if (!months || months <= 0) return '';
  if (language !== 'ar') return `Garantie ${months} mois`;
  if (months === 1) return 'ضمان شهر واحد';
  if (months === 2) return 'ضمان شهرين';
  return `ضمان ${months} ${months <= 10 ? 'أشهر' : 'شهرًا'}`;
}
