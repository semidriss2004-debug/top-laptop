// ============================================================================
// SERVER-SIDE ORDER CREATION (Stage 2)
// ----------------------------------------------------------------------------
// The server is the only source of truth for an order's number, prices, fees,
// totals, costs, profit and status. Client-supplied values for those fields are
// ignored; client prices are only used to detect a price change the customer
// has not yet seen (in which case the order is refused with the new prices).
// ============================================================================

import { officialWilayaCode } from "../../src/data/wilayas.ts";
import { randomInt } from "node:crypto";
import { normalizeAlgerianPhone } from "./phone.mts";

export const ORDER_CODE_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
export const ORDER_CODE_RE = /^TL-[A-Z0-9]{6}$/;
const MAX_LINE_QUANTITY = 9999;
const MAX_LINES = 100;

export type DeliveryMethod = "home" | "stopdesk";

export interface ProductRecord {
  id: string;
  sku?: string;
  barcode?: string;
  name?: string;
  priceDZD?: number;
  purchasePriceDZD?: number;
  images?: string[];
  isDigital?: boolean;
  stock?: number;
  status?: string;
  [key: string]: unknown;
}

export interface DeliveryCompanyRecord {
  id: string;
  name?: string;
  isActive?: boolean;
  wilayaPricing?: Record<string, { homePriceDZD?: number; stopDeskPriceDZD?: number; isSupported?: boolean }>;
  [key: string]: unknown;
}

export interface WilayaRecord {
  code: number;
  nameFr?: string;
  nameAr?: string;
  isActive?: boolean;
  communes?: Array<{ nameFr?: string; nameAr?: string }>;
}

export interface PriceChange {
  productId: string;
  name: string;
  previousPriceDZD: number;
  currentPriceDZD: number;
}

export interface OrderQuote {
  items: Array<{ productId: string; name: string; quantity: number; priceDZD: number; lineTotalDZD: number }>;
  subtotalDZD: number;
  deliveryFeeDZD: number;
  totalDZD: number;
}

export type BuildOrderResult =
  | { ok: true; order: Record<string, unknown>; quote: OrderQuote }
  | {
      ok: false;
      status: number;
      code: "INVALID_ORDER" | "PRODUCT_UNAVAILABLE" | "PRICE_CHANGED";
      error: string;
      priceChanges?: PriceChange[];
      quote?: OrderQuote;
    };

/** "TL-" + 6 uppercase alphanumerics from a CSPRNG, unique among `existing`. */
export function generateOrderCode(existing: Set<string>): string {
  for (let attempt = 0; attempt < 64; attempt++) {
    let code = "TL-";
    for (let i = 0; i < 6; i++) code += ORDER_CODE_ALPHABET[randomInt(ORDER_CODE_ALPHABET.length)];
    if (!existing.has(code)) return code;
  }
  throw new Error("Could not allocate a unique order number");
}

function str(v: unknown, max = 500): string {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

function money(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : 0;
}

/**
 * Mirrors the checkout's fee rule: the chosen active company's price for the
 * wilaya and method; 800 DZD (home) / 500 DZD (stop desk) when no price exists.
 */
export function computeDeliveryFee(
  companies: DeliveryCompanyRecord[],
  companyId: string,
  wilayaCode: number,
  method: DeliveryMethod
): { fee: number; company: DeliveryCompanyRecord | null } {
  const active = companies.filter((c) => c && c.isActive !== false);
  const supported = active.filter((c) => {
    const pricing = c.wilayaPricing?.[String(wilayaCode)];
    return pricing ? pricing.isSupported !== false : true;
  });
  const pool = supported.length > 0 ? supported : active;
  const company = pool.find((c) => c.id === companyId) || pool[0] || companies[0] || null;
  if (!company) return { fee: method === "home" ? 800 : 500, company: null };
  const pricing = company.wilayaPricing?.[String(wilayaCode)];
  if (!pricing) return { fee: method === "home" ? 800 : 500, company };
  return {
    fee: money(method === "home" ? pricing.homePriceDZD : pricing.stopDeskPriceDZD),
    company,
  };
}

export function isProductOrderable(p: ProductRecord): boolean {
  // Discontinued products cannot be ordered (Stage 7 adds the flag), and neither
  // can one staff marked manually unavailable (Phase 2). Zero stock never blocks
  // an order by itself.
  return p.discontinued !== true && p.unavailable !== true;
}

/**
 * Builds the stored order from untrusted client input and trusted server data.
 * `existingIds` is only used to allocate a unique number.
 */
export function buildServerOrder(args: {
  input: Record<string, unknown>;
  products: ProductRecord[];
  companies: DeliveryCompanyRecord[];
  wilayas: WilayaRecord[];
  existingIds: Set<string>;
  now: number;
  createdBy: string;
  idempotencyKey?: string;
}): BuildOrderResult {
  const { input, products, companies, wilayas, now } = args;

  const customerName = str(input.customerName, 120);
  const customerPhone = str(input.customerPhone, 40);
  const address = str(input.address, 500);
  if (!customerName || !customerPhone || !address) {
    return { ok: false, status: 400, code: "INVALID_ORDER", error: "Name, phone and address are required" };
  }
  if (!normalizeAlgerianPhone(customerPhone)) {
    return { ok: false, status: 400, code: "INVALID_ORDER", error: "Invalid phone number" };
  }

  const rawItems = Array.isArray(input.items) ? (input.items as Record<string, unknown>[]) : [];
  if (rawItems.length === 0 || rawItems.length > MAX_LINES) {
    return { ok: false, status: 400, code: "INVALID_ORDER", error: "The order has no valid items" };
  }

  // Merge duplicate lines of the same product.
  const lines = new Map<string, { quantity: number; clientPrice: number | null }>();
  for (const it of rawItems) {
    const productId = str(it?.productId, 120);
    const quantity = Number(it?.quantity);
    if (!productId || !Number.isInteger(quantity) || quantity < 1 || quantity > MAX_LINE_QUANTITY) {
      return { ok: false, status: 400, code: "INVALID_ORDER", error: "Invalid item or quantity" };
    }
    const clientPrice =
      typeof it.priceDZD === "number" && Number.isFinite(it.priceDZD) ? Math.round(it.priceDZD) : null;
    const prev = lines.get(productId);
    lines.set(productId, {
      quantity: (prev?.quantity || 0) + quantity,
      clientPrice: prev?.clientPrice ?? clientPrice,
    });
  }

  const byId = new Map(products.filter((p) => p && typeof p.id === "string").map((p) => [p.id, p]));
  const items: Record<string, unknown>[] = [];
  const quoteItems: OrderQuote["items"] = [];
  const priceChanges: PriceChange[] = [];
  let subtotal = 0;
  let purchaseCost = 0;

  for (const [productId, line] of lines) {
    const p = byId.get(productId);
    if (!p || !isProductOrderable(p)) {
      return {
        ok: false,
        status: 409,
        code: "PRODUCT_UNAVAILABLE",
        error: `Product is no longer available: ${p?.name || productId}`,
      };
    }
    const price = money(p.priceDZD);
    const name = typeof p.name === "string" ? p.name : productId;
    if (line.clientPrice !== null && line.clientPrice !== price) {
      priceChanges.push({ productId, name, previousPriceDZD: line.clientPrice, currentPriceDZD: price });
    }
    const unitCost = money(p.purchasePriceDZD);
    subtotal += price * line.quantity;
    purchaseCost += unitCost * line.quantity;
    const firstImage = Array.isArray(p.images) && typeof p.images[0] === "string" ? p.images[0] : "";
    items.push({
      productId,
      sku: typeof p.sku === "string" ? p.sku : "N/A",
      barcode: typeof p.barcode === "string" ? p.barcode : "",
      name,
      priceDZD: price,
      purchasePriceDZD: unitCost,
      quantity: line.quantity,
      image: firstImage.startsWith("data:") ? "" : firstImage,
      isDigital: p.isDigital === true,
    });
    quoteItems.push({ productId, name, quantity: line.quantity, priceDZD: price, lineTotalDZD: price * line.quantity });
  }

  const wilayaIn = (input.wilaya as Record<string, unknown> | undefined) || {};
  const wilayaCode = officialWilayaCode(Number(wilayaIn.code), wilayaIn.nameFr);
  const wilaya = wilayas.find((w) => w && Number(w.code) === wilayaCode);
  if (!Number.isInteger(wilayaCode) || wilayaCode < 1 || (wilayas.length > 0 && !wilaya)) {
    return { ok: false, status: 400, code: "INVALID_ORDER", error: "Unknown wilaya" };
  }
  const communeIn = (input.commune as Record<string, unknown> | undefined) || {};
  const commune = {
    nameFr: str(communeIn.nameFr, 120) || "Centre",
    nameAr: str(communeIn.nameAr, 120) || str(communeIn.nameFr, 120) || "المركز",
  };

  const deliveryMethod: DeliveryMethod = input.deliveryMethod === "stopdesk" ? "stopdesk" : "home";
  const { fee, company } = computeDeliveryFee(companies, str(input.deliveryCompanyId, 80), wilayaCode, deliveryMethod);
  const total = subtotal + fee;

  const quote: OrderQuote = { items: quoteItems, subtotalDZD: subtotal, deliveryFeeDZD: fee, totalDZD: total };

  const clientFee = typeof input.deliveryFeeDZD === "number" ? Math.round(input.deliveryFeeDZD) : null;
  const clientTotal = typeof input.totalDZD === "number" ? Math.round(input.totalDZD) : null;
  const feeChanged = clientFee !== null && clientFee !== fee;
  const totalChanged = clientTotal !== null && clientTotal !== total;
  if (priceChanges.length > 0 || feeChanged || totalChanged) {
    return {
      ok: false,
      status: 409,
      code: "PRICE_CHANGED",
      error: "Prices changed since checkout started. Please review and confirm the updated total.",
      priceChanges,
      quote,
    };
  }

  const id = generateOrderCode(args.existingIds);
  const iso = new Date(now).toISOString();
  const order: Record<string, unknown> = {
    id,
    bonDeLivraisonRef: `BL-${id.slice(3)}`,
    customerName,
    customerPhone,
    wilaya: {
      code: wilayaCode,
      nameFr: wilaya?.nameFr || str((input.wilaya as Record<string, unknown>)?.nameFr, 120) || String(wilayaCode),
      nameAr: wilaya?.nameAr || str((input.wilaya as Record<string, unknown>)?.nameAr, 120) || String(wilayaCode),
    },
    commune,
    address,
    deliveryCompanyId: company?.id || "",
    deliveryCompanyName: typeof company?.name === "string" ? company.name : "",
    deliveryMethod,
    items,
    subtotalDZD: subtotal,
    deliveryFeeDZD: fee,
    discountDZD: 0,
    totalDZD: total,
    totalPurchaseCostDZD: purchaseCost,
    // Same formula the checkout used before: total - purchase cost - discount.
    netProfitDZD: total - purchaseCost,
    paymentMethod: input.paymentMethod === "whatsapp" ? "whatsapp" : "cod",
    paymentStatus: "pending",
    status: "new",
    statusHistory: [{ status: "new", changedAt: iso, changedBy: args.createdBy }],
    notes: str(input.notes, 1000),
    createdAt: iso,
    updatedAt: iso,
  };
  if (args.idempotencyKey) order.idempotencyKey = args.idempotencyKey;
  return { ok: true, order, quote };
}

/** Public view of an order: no costs, profit, license keys or internal keys. */
export function publicOrderView(order: Record<string, unknown>): Record<string, unknown> {
  const clone: Record<string, unknown> = { ...order };
  delete clone.totalPurchaseCostDZD;
  delete clone.netProfitDZD;
  delete clone.idempotencyKey;
  delete clone.stockDeduction;
  if (Array.isArray(clone.items)) {
    clone.items = (clone.items as Record<string, unknown>[]).map((it) => {
      const c = { ...it };
      delete c.purchasePriceDZD;
      delete c.assignedLicenseKey;
      return c;
    });
  }
  return clone;
}

export function normalizeIdempotencyKey(v: unknown): string {
  const s = typeof v === "string" ? v.trim() : "";
  return /^[A-Za-z0-9_-]{16,128}$/.test(s) ? s : "";
}
