import type { Product } from '../types';

/** True only when the old price is really higher than the current price. */
export function hasRealDiscount(p: Pick<Product, 'originalPriceDZD' | 'priceDZD'>): boolean {
  return typeof p.originalPriceDZD === 'number' && p.originalPriceDZD > (p.priceDZD || 0);
}
