// ============================================================================
// WHAT A VISITOR MAY READ
// ----------------------------------------------------------------------------
// Each public key lists the fields that leave the server without a staff
// session. A field that is not listed stays private, including any field added
// later. Document settings (bank, RIB, RC, NIF, numbering) are not a public key.
// ============================================================================

import type { Rec } from "./records.mts";

const PRODUCT_FIELDS = [
  "id", "sku", "barcode", "name", "brand", "category", "subcategory", "priceDZD", "originalPriceDZD", "stock", "minStockAlert",
  "warrantyMonths", "condition", "status", "isFeatured", "images", "description", "processor", "ram", "storage", "gpu",
  "screenSize", "discontinued", "unavailable", "isDigital", "digitalDetails", "bagDetails", "recommendedAccessoryIds", "createdAt", "updatedAt",
] as const;
const DIGITAL_FIELDS = ["subcategory", "licenseType", "duration", "devicesCount", "activationInstructions", "isAutoDelivery"] as const;
const BAG_FIELDS = ["subcategory", "compatibleSizes", "material", "color", "isWaterResistant"] as const;
const SETTINGS_FIELDS = [
  "storeName", "flatDeliveryFeeDZD", "whatsappNumber", "contactPhone", "contactEmail", "storeAddress", "socialLinks", "themeSettings",
] as const;
const SOCIAL_FIELDS = ["facebook", "instagram", "tiktok", "youtube", "linkedin", "whatsapp"] as const;
const THEME_FIELDS = ["activeThemeId", "autoRotateWeekly", "rotationOrder", "lastRotatedDate"] as const;
const COMPANY_FIELDS = [
  "id", "name", "logoUrl", "phone", "website", "isActive", "priority", "trackingUrlTemplate", "supportsHomeDelivery", "supportsStopDesk",
] as const;
const PRICE_FIELDS = ["homePriceDZD", "stopDeskPriceDZD", "isSupported"] as const;
const WILAYA_FIELDS = ["code", "nameFr", "nameAr", "communes", "isActive"] as const;
const CATEGORY_FIELDS = [
  "id", "nameFr", "nameAr", "menuNameFr", "menuNameAr", "icon", "accent", "active", "showInMenu", "featured", "taglineFr", "taglineAr",
  "order", "subcategories",
] as const;

const isRec = (v: unknown): v is Rec => Boolean(v) && typeof v === "object" && !Array.isArray(v);

function pick(source: unknown, fields: readonly string[]): Rec {
  const out: Rec = {};
  if (isRec(source)) for (const f of fields) if (source[f] !== undefined) out[f] = source[f];
  return out;
}
const pickList = (v: unknown, one: (r: Rec) => Rec): Rec[] => (Array.isArray(v) ? v.filter(isRec).map(one) : []);

export function publicProduct(p: Rec): Rec {
  const out = pick(p, PRODUCT_FIELDS);
  if (isRec(out.digitalDetails)) out.digitalDetails = pick(out.digitalDetails, DIGITAL_FIELDS);
  if (isRec(out.bagDetails)) out.bagDetails = pick(out.bagDetails, BAG_FIELDS);
  return out;
}

const VIEWS: Record<string, (value: unknown) => unknown> = {
  products: (v) => pickList(v, publicProduct),
  settings: (v) => {
    const out = pick(v, SETTINGS_FIELDS);
    if (out.socialLinks) out.socialLinks = pick(out.socialLinks, SOCIAL_FIELDS);
    if (out.themeSettings) out.themeSettings = pick(out.themeSettings, THEME_FIELDS);
    return out;
  },
  themeSettings: (v) => pick(v, THEME_FIELDS),
  deliveryCompanies: (v) =>
    pickList(v, (c) => ({
      ...pick(c, COMPANY_FIELDS),
      wilayaPricing: Object.fromEntries(
        Object.entries(isRec(c.wilayaPricing) ? c.wilayaPricing : {}).map(([code, price]) => [code, pick(price, PRICE_FIELDS)])
      ),
    })),
  wilayas: (v) => pickList(v, (w) => pick(w, WILAYA_FIELDS)),
  categories: (v) =>
    pickList(v, (c) => ({ ...pick(c, CATEGORY_FIELDS), subcategories: pickList(c.subcategories, (s) => pick(s, ["id", "nameFr", "nameAr"])) })),
};

export const PUBLIC_READ_KEYS: ReadonlySet<string> = new Set(Object.keys(VIEWS));

/** The value of a public key as a visitor may see it. Throws for a private key. */
export function publicView(key: string, value: unknown): unknown {
  const view = VIEWS[key];
  if (!view) throw new Error(`"${key}" is not public`);
  return view(value);
}
