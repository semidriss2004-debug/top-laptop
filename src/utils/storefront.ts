import type { CategoryDef, Product } from '../types';
import { hasRealDiscount } from './pricing';

/** Categories that have at least one product to show; empty ones stay hidden from visitors. */
export function categoriesWithProducts(categories: CategoryDef[], products: Product[]): CategoryDef[] {
  const used = new Set<string>(products.map((p) => p.category));
  return categories.filter((c) => used.has(c.id));
}

/**
 * Products for the home page stage: one per category first (in the category
 * order of the admin panel), then more products until `limit` is reached.
 * Within a category, in-stock products come first, then real discounts.
 */
export function pickStageProducts(categories: CategoryDef[], products: Product[], limit = 4): Product[] {
  const rank = (p: Product) => (p.stock > 0 ? 0 : 2) + (hasRealDiscount(p) ? 0 : 1);
  const ranked = products
    .filter((p) => Boolean(p.images?.[0]))
    .sort((a, b) => rank(a) - rank(b));
  const picked: Product[] = [];
  for (const c of categories) {
    const first = ranked.find((p) => p.category === c.id);
    if (first) picked.push(first);
  }
  for (const p of ranked) {
    if (!picked.includes(p)) picked.push(p);
  }
  return picked.slice(0, limit);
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
