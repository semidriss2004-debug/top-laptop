import type { Product } from '../types';
import { findProductByRouteParam } from './productRouting';

export type ProductRouteState = 'none' | 'product' | 'loading' | 'unavailable' | 'not-found';

/**
 * The product of a /product/<address> page. The one the server put in the page
 * is used until the live catalogue arrives; after that only the catalogue counts.
 */
export function resolveRouteProduct(input: {
  products: Product[];
  initialProduct: Product | null;
  routeParam: string | null;
  catalogStatus: 'loading' | 'ready' | 'unavailable';
}): Product | null {
  const { products, initialProduct, routeParam, catalogStatus } = input;
  const fromCatalogue = findProductByRouteParam(products, routeParam);
  if (fromCatalogue || catalogStatus === 'ready' || !initialProduct) return fromCatalogue;
  return findProductByRouteParam([initialProduct], routeParam);
}

/** What the home and category pages show while there is no real catalogue. */
export function getListingState(input: {
  isCatalogueMissing: boolean;
  catalogStatus: 'loading' | 'ready' | 'unavailable';
  isSlow: boolean;
}): 'products' | 'loading' | 'unavailable' {
  if (!input.isCatalogueMissing) return 'products';
  return input.catalogStatus === 'unavailable' || input.isSlow ? 'unavailable' : 'loading';
}

/** "Not found" is only ever said after the live catalogue has answered. */
export function getProductRouteState(input: {
  routeParam: string | null;
  hasProduct: boolean;
  catalogStatus: 'loading' | 'ready' | 'unavailable';
  isSlow: boolean;
}): ProductRouteState {
  if (!input.routeParam) return 'none';
  if (input.hasProduct) return 'product';
  if (input.catalogStatus === 'ready') return 'not-found';
  if (input.catalogStatus === 'unavailable' || input.isSlow) return 'unavailable';
  return 'loading';
}
