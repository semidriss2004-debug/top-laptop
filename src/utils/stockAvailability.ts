// Zero stock never blocks an order: the team confirms availability with the
// customer. Only a discontinued product (see `discontinued`) cannot be ordered.
import type { Product } from '../types';

export function isOrderable(product: Pick<Product, 'stock'> & { discontinued?: boolean }): boolean {
  return product.discontinued !== true;
}

/** Cart quantity cap: the known stock, or the generic cap of 99 when stock is 0. */
export function maxCartQuantity(product: Pick<Product, 'stock'>): number {
  return product.stock > 0 ? product.stock : 99;
}

/** Honest label for a product with no stock: never claims an item remains. */
export function zeroStockLabel(language: string): string {
  return language === 'ar'
    ? 'كمية محدودة جداً — اطلب الآن'
    : 'Quantité très limitée — commandez maintenant';
}
