import { Product, ProductCategory } from '../types';
import { isValidCategoryId } from './categoryRegistry';
import { POLICY_IDS, type PolicyId } from '../data/policies';

export const PUBLIC_CATEGORIES: ProductCategory[] = [
  'gaming',
  'professional',
  'business',
  'laptops',
  'desktops',
  'accessories',
  'components',
  'printers',
  'software_digital',
  'laptop_bags_cases',
];

// Valid category URLs follow the admin-managed category list.
const VALID_CATEGORY_SET = { has: (id: string) => isValidCategoryId(id) };

/**
 * Generates a clean, URL-safe slug from a product name + ID fallback.
 */
export function slugifyProductName(text: string): string {
  const ascii = text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return ascii || 'product';
}

export function buildProductSlug(product: Product, allProducts?: Product[]): string {
  const baseSlug = slugifyProductName(product.name);
  if (allProducts) {
    const hasCollision = allProducts.some(
      (p) => p.id !== product.id && slugifyProductName(p.name) === baseSlug
    );
    if (hasCollision) {
      return `${baseSlug}--${encodeURIComponent(product.id)}`;
    }
  }
  return baseSlug;
}

export function buildProductUrl(product: Product, allProducts?: Product[]): string {
  const slug = buildProductSlug(product, allProducts);
  if (typeof window !== 'undefined' && window.location.protocol === 'file:') {
    return `#/product/${slug}`;
  }
  return `/product/${slug}`;
}

export function buildCategoryUrl(category: string): string {
  if (!category || category === 'all' || !VALID_CATEGORY_SET.has(category)) {
    return typeof window !== 'undefined' && window.location.protocol === 'file:' ? '#' : '/';
  }
  if (typeof window !== 'undefined' && window.location.protocol === 'file:') {
    return `#/category/${category}`;
  }
  return `/category/${category}`;
}

/**
 * Extracts the active `/product/:param` identifier from pathname (or hash in file:// mode).
 */
export function getProductParamFromLocation(): string | null {
  if (typeof window === 'undefined') return null;

  if (window.location.protocol === 'file:') {
    const hashMatch = window.location.hash.match(/^#\/product\/([^/?#]+)/i);
    return hashMatch ? decodeURIComponent(hashMatch[1]) : null;
  }

  const pathMatch = window.location.pathname.match(/^\/product\/([^/?#]+)\/?$/i);
  if (pathMatch) {
    return decodeURIComponent(pathMatch[1]);
  }

  const hashFallback = window.location.hash.match(/^#\/product\/([^/?#]+)/i);
  return hashFallback ? decodeURIComponent(hashFallback[1]) : null;
}

/**
 * Extracts the active `/category/:category` identifier from pathname (or `?category=` / hash).
 */
export function getCategoryParamFromLocation(): ProductCategory | null {
  if (typeof window === 'undefined') return null;

  if (window.location.protocol === 'file:') {
    const hashCat = window.location.hash.match(/^#\/category\/([^/?#]+)/i);
    const decoded = hashCat ? decodeURIComponent(hashCat[1]).toLowerCase() : '';
    return VALID_CATEGORY_SET.has(decoded) ? (decoded as ProductCategory) : null;
  }

  const pathMatch = window.location.pathname.match(/^\/category\/([^/?#]+)\/?$/i);
  if (pathMatch) {
    const decoded = decodeURIComponent(pathMatch[1]).toLowerCase();
    if (VALID_CATEGORY_SET.has(decoded)) {
      return decoded as ProductCategory;
    }
  }

  const qCat = new URLSearchParams(window.location.search).get('category')?.toLowerCase() || '';
  if (VALID_CATEGORY_SET.has(qCat)) {
    return qCat as ProductCategory;
  }

  return null;
}

export function buildPolicyUrl(policy: PolicyId): string {
  return `/politique/${policy}`;
}

/** The returns, terms or privacy page named in the address, if any. */
export function getPolicyFromLocation(): PolicyId | null {
  if (typeof window === 'undefined') return null;
  const match = window.location.pathname.match(/^\/politique\/([a-z]+)\/?$/i);
  const id = match?.[1].toLowerCase();
  return POLICY_IDS.find((policy) => policy === id) ?? null;
}

/**
 * Returns true if the current URL path is an unrecognized SPA path (e.g. /admin, /cart, /category/invalid)
 * rather than `/`, a valid `/category/:category`, or `/product/:param`.
 */
export function isUnknownLocationPath(): boolean {
  if (typeof window === 'undefined' || window.location.protocol === 'file:') return false;
  const pathname = window.location.pathname;
  if (pathname === '/' || pathname === '') return false;
  if (/^\/product\/[^/?#]+\/?$/i.test(pathname)) return false;
  if (getPolicyFromLocation()) return false;
  const catMatch = pathname.match(/^\/category\/([^/?#]+)\/?$/i);
  if (catMatch) {
    return !VALID_CATEGORY_SET.has(decodeURIComponent(catMatch[1]).toLowerCase());
  }
  return true;
}

/**
 * Resolves a product from `/product/:param` supporting slug, `--id` suffix, raw `id`, or `sku`.
 */
export function findProductByRouteParam(products: Product[], param: string | null): Product | null {
  if (!param) return null;
  const cleaned = param.trim();
  if (!cleaned) return null;
  const lower = cleaned.toLowerCase();

  // 1. Exact ID match (/product/tl-rog-strix-g16)
  const byId = products.find((p) => p.id === cleaned || p.id.toLowerCase() === lower);
  if (byId) return byId;

  // 2. Collision-safe `slug--id` suffix match
  const suffixIdx = cleaned.lastIndexOf('--');
  if (suffixIdx !== -1) {
    const idPart = cleaned.slice(suffixIdx + 2);
    const bySuffixId = products.find((p) => p.id === idPart || p.id.toLowerCase() === idPart.toLowerCase());
    if (bySuffixId) return bySuffixId;
  }

  // 3. Clean slug match (/product/asus-rog-strix-g16-2024)
  const bySlug = products.find((p) => slugifyProductName(p.name) === lower);
  if (bySlug) return bySlug;

  // 4. SKU match (/product/TL-ASUS-G16-4070-01)
  const bySku = products.find((p) => p.sku && p.sku.toLowerCase() === lower);
  if (bySku) return bySku;

  return null;
}

export function pushProductRoute(product: Product, allProducts?: Product[]): void {
  if (typeof window === 'undefined') return;
  const target = buildProductUrl(product, allProducts);
  if (window.location.protocol === 'file:') {
    if (window.location.hash !== target) {
      window.location.hash = target;
    }
  } else if (window.location.pathname !== target) {
    window.history.pushState({ productId: product.id }, '', target);
  }
  window.dispatchEvent(new Event('toplaptop:routechange'));
}

export function pushCategoryRoute(category: string): void {
  if (typeof window === 'undefined') return;
  const target = buildCategoryUrl(category);
  if (window.location.protocol === 'file:') {
    if (window.location.hash !== target) {
      window.location.hash = target === '#' ? '' : target;
    }
  } else if (window.location.pathname !== target) {
    window.history.pushState({ category }, '', target);
  }
  window.dispatchEvent(new Event('toplaptop:routechange'));
}

export function pushHomeRoute(): void {
  if (typeof window === 'undefined') return;
  if (window.location.protocol === 'file:') {
    if (window.location.hash) {
      window.location.hash = '';
    }
  } else if (window.location.pathname !== '/' || window.location.search) {
    window.history.pushState({}, '', '/');
  }
  window.dispatchEvent(new Event('toplaptop:routechange'));
}
