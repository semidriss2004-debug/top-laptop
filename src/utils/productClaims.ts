import type { Language, Product } from '../types';

/** "12 mois" / "12 شهرًا", or null when no warranty length is recorded. */
export function warrantyLabel(product: Pick<Product, 'warrantyMonths'>, language: Language): string | null {
  const months = Math.floor(Number(product.warrantyMonths) || 0);
  if (months <= 0) return null;
  if (language !== 'ar') return `${months} mois`;
  if (months === 1) return 'شهر واحد';
  if (months === 2) return 'شهران';
  const lastTwo = months % 100;
  if (lastTwo >= 3 && lastTwo <= 10) return `${months} أشهر`;
  return lastTwo >= 11 ? `${months} شهرًا` : `${months} شهر`;
}

/** The brand to show, or null for "Other": that word tells a customer nothing. */
export function brandLabel(product: Pick<Product, 'brand'>): string | null {
  const brand = String(product.brand ?? '').trim();
  return brand && brand.toLowerCase() !== 'other' ? brand : null;
}

function productText(product: Pick<Product, 'name' | 'description'>): string {
  return `${product.name} ${product.description?.fr ?? ''} ${product.description?.ar ?? ''}`;
}

/** A projector advertised as 4K or 8K: its page must say that this is the file, not the picture. */
export function needsResolutionNote(product: Pick<Product, 'name' | 'description'>): boolean {
  const text = productText(product);
  return /projecteur|projector|datashow|data show|جهاز عرض|بروجكتور/i.test(text) && /\b[48]K\b/i.test(text);
}

/** True when the text already gives a picture size such as 1920 × 1080. */
export function statesResolution(product: Pick<Product, 'name' | 'description'>): boolean {
  return /\b\d{3,4}\s*[x×]\s*\d{3,4}\b/i.test(productText(product));
}
