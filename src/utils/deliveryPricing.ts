// ============================================================================
// DELIVERY PRICE: the one calculation used by the cart, the checkout and the
// server. Prices come only from the delivery companies in the admin panel; a
// price that was never entered is "to confirm" (null), never a made-up amount
// and never free.
// ============================================================================

export type DeliveryMethodId = 'home' | 'stopdesk';

export interface PricedCompany {
  id: string;
  name?: string;
  isActive?: boolean;
  supportsHomeDelivery?: boolean;
  supportsStopDesk?: boolean;
  wilayaPricing?: Record<
    string | number,
    { homePriceDZD?: number | null; stopDeskPriceDZD?: number | null; isSupported?: boolean }
  >;
}

/** A price typed by the shop, or null when the field is empty. 0 means free. */
export function enteredPrice(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
}

/** Active companies that deliver to this wilaya (all active ones when none does). */
export function companiesForWilaya<T extends PricedCompany>(companies: T[] | null | undefined, wilayaCode: number): T[] {
  const active = (companies || []).filter((c) => c && c.isActive !== false);
  const supported = active.filter((c) => c.wilayaPricing?.[wilayaCode]?.isSupported !== false);
  return supported.length > 0 ? supported : active;
}

function allowedMethod(company: PricedCompany | null, wanted: DeliveryMethodId): DeliveryMethodId {
  if (!company) return wanted;
  if (wanted === 'stopdesk' && company.supportsStopDesk === false) return 'home';
  if (wanted === 'home' && company.supportsHomeDelivery === false && company.supportsStopDesk !== false) return 'stopdesk';
  return wanted;
}

export interface DeliveryQuote<T extends PricedCompany> {
  company: T | null;
  method: DeliveryMethodId;
  /** null = not entered yet: the shop confirms it with the customer. */
  fee: number | null;
  homePrice: number | null;
  stopDeskPrice: number | null;
}

export function quoteDelivery<T extends PricedCompany>(
  companies: T[] | null | undefined,
  choice: { companyId?: string; wilayaCode: number; method: DeliveryMethodId }
): DeliveryQuote<T> {
  const pool = companiesForWilaya(companies, choice.wilayaCode);
  const company = pool.find((c) => c.id === choice.companyId) || pool[0] || null;
  const method = allowedMethod(company, choice.method);
  const pricing = company?.wilayaPricing?.[choice.wilayaCode];
  const homePrice = enteredPrice(pricing?.homePriceDZD);
  const stopDeskPrice = enteredPrice(pricing?.stopDeskPriceDZD);
  return { company, method, fee: method === 'home' ? homePrice : stopDeskPrice, homePrice, stopDeskPrice };
}

export function deliveryToConfirmLabel(language: string): string {
  return language === 'ar' ? 'يؤكَّد معك هاتفيًا' : 'À confirmer avec vous';
}
