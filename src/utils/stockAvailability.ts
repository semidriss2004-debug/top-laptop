// What a customer sees about stock. The count itself is internal: a product stays
// "available", even at zero, until the shop marks it unavailable by hand.
import type { Product } from '../types';

type StockFields = Partial<Pick<Product, 'stock' | 'minStockAlert' | 'limitedStock' | 'unavailable' | 'discontinued'>>;

export type CustomerAvailability = 'available' | 'limited' | 'unavailable';

export const DEFAULT_LOW_STOCK = 3;
/** Quantity cap per order line; the real count is never revealed through it. */
export const MAX_CART_QUANTITY = 99;

export function isOrderable(product: StockFields): boolean {
  return product.discontinued !== true && product.unavailable !== true;
}

export function isLimitedStock(product: StockFields): boolean {
  // Visitors receive `limitedStock` from the server instead of the count.
  if (typeof product.limitedStock === 'boolean') return product.limitedStock;
  const stock = Number(product.stock) || 0;
  return stock > 0 && stock <= (Number(product.minStockAlert) || DEFAULT_LOW_STOCK);
}

export function customerAvailability(product: StockFields): CustomerAvailability {
  if (!isOrderable(product)) return 'unavailable';
  return isLimitedStock(product) ? 'limited' : 'available';
}

export function availabilityLabel(product: StockFields, language: string): string {
  const ar = language === 'ar';
  switch (customerAvailability(product)) {
    case 'unavailable':
      return ar ? 'غير متوفر' : 'Indisponible';
    case 'limited':
      return ar ? 'متوفر وبكمية محدودة جدًا' : 'Disponible en quantité très limitée';
    default:
      return ar ? 'متوفر' : 'Disponible';
  }
}

export function maxCartQuantity(_product?: StockFields): number {
  return MAX_CART_QUANTITY;
}
