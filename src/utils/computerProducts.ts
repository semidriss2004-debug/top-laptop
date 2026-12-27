import type { Product, ProductCategory } from '../types/index.ts';

/** Categories that hold desktop and laptop computers. */
export const COMPUTER_CATEGORIES = new Set<ProductCategory>([
  'laptops',
  'gaming',
  'professional',
  'business',
  'desktops',
]);

/**
 * True for desktop and laptop computers. The CPU / RAM / SSD / GPU spec block
 * belongs to these only, never to accessories (headsets, keyboards, mice...).
 * A product in an admin-created category also counts when it lists both a
 * processor and RAM, since only a computer has those.
 */
export function isComputerProduct(product: Product): boolean {
  if (product.isDigital) return false;
  if (COMPUTER_CATEGORIES.has(product.category)) return true;
  return Boolean(product.processor?.trim() && product.ram?.trim());
}

export type ComputerSpecKey = 'processor' | 'ram' | 'storage' | 'gpu';

/**
 * The CPU / RAM / SSD / GPU values to show on a product card, in that order.
 * Only computers get them, and only the values actually filled in: an empty
 * field shows nothing (no placeholder text such as "CPU Pro").
 */
export function getFilledComputerSpecs(product: Product): { key: ComputerSpecKey; value: string }[] {
  if (!isComputerProduct(product)) return [];
  const keys: ComputerSpecKey[] = ['processor', 'ram', 'storage', 'gpu'];
  return keys
    .map((key) => ({ key, value: (product[key] ?? '').trim() }))
    .filter((spec) => spec.value !== '');
}
