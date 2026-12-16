// Holds the current category list (from the admin panel, or the defaults) so
// that plain functions (labels, URLs, SEO, recommendations) can read it.
import type { CategoryDef, Product } from '../types';
import { DEFAULT_CATEGORIES } from '../data/defaultCategories';

let current: CategoryDef[] = DEFAULT_CATEGORIES;
const listeners = new Set<() => void>();

export function setCategories(list: CategoryDef[] | null | undefined): void {
  current = Array.isArray(list) && list.length > 0 ? normalizeCategories(list) : DEFAULT_CATEGORIES;
  listeners.forEach((l) => l());
}

export function onCategoriesChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function normalizeCategories(list: CategoryDef[]): CategoryDef[] {
  return list
    .filter((c) => c && typeof c.id === 'string' && c.id)
    .map((c, i) => ({
      ...c,
      icon: c.icon || 'tag',
      accent: c.accent || 'cyan',
      active: c.active !== false,
      showInMenu: c.showInMenu === true,
      featured: c.featured === true,
      order: Number.isFinite(c.order) ? c.order : i + 1,
      subcategories: Array.isArray(c.subcategories) ? c.subcategories.filter((s) => s && s.id) : [],
    }))
    .sort((a, b) => a.order - b.order);
}

export function getCategories(): CategoryDef[] {
  return current;
}

/** Categories visible in the storefront (inactive ones are hidden). */
export function getActiveCategories(): CategoryDef[] {
  return current.filter((c) => c.active);
}

export function getCategory(id: string | null | undefined): CategoryDef | undefined {
  return id ? current.find((c) => c.id === id) || DEFAULT_CATEGORIES.find((c) => c.id === id) : undefined;
}

export function isValidCategoryId(id: string): boolean {
  return current.some((c) => c.id === id && c.active);
}

export function getCategoryName(id: string, language: string): string {
  const c = getCategory(id);
  if (!c) return id;
  return language === 'ar' ? c.nameAr || c.nameFr : c.nameFr || c.nameAr;
}

export function getProductSubcategoryId(p: Pick<Product, 'subcategory' | 'digitalDetails' | 'bagDetails'>): string | undefined {
  return p.subcategory || p.digitalDetails?.subcategory || p.bagDetails?.subcategory || undefined;
}

export function getSubcategoryName(categoryId: string, subId: string | undefined, language: string): string {
  if (!subId) return '';
  const sub = getCategory(categoryId)?.subcategories.find((s) => s.id === subId);
  if (!sub) return '';
  return language === 'ar' ? sub.nameAr || sub.nameFr : sub.nameFr || sub.nameAr;
}

/** Permanent slug for a new category / subcategory id, unique among `taken`. */
export function slugifyCategoryId(name: string, taken: string[]): string {
  const base =
    String(name || '')
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 40) || 'categorie';
  let id = base;
  let n = 2;
  while (taken.includes(id)) id = `${base}_${n++}`;
  return id;
}
