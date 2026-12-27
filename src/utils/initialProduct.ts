import type { Product } from '../types';

/** Id of the JSON element the server adds to a /product/<address> page. */
export const INITIAL_PRODUCT_SCRIPT_ID = 'top-laptop-initial-product';

export function parseInitialProduct(json: string | null | undefined): Product | null {
  if (!json) return null;
  try {
    const parsed = JSON.parse(json) as Partial<Product> | null;
    if (!parsed || typeof parsed !== 'object') return null;
    if (typeof parsed.id !== 'string' || typeof parsed.name !== 'string') return null;
    return parsed as Product;
  } catch {
    return null;
  }
}

let cached: Product | null | undefined;

/** The product the server put in this page, if any. Read once. */
export function readInitialProduct(): Product | null {
  if (cached === undefined) {
    cached =
      typeof document === 'undefined'
        ? null
        : parseInitialProduct(document.getElementById(INITIAL_PRODUCT_SCRIPT_ID)?.textContent);
  }
  return cached;
}
