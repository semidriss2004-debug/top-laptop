// ============================================================================
// PRODUCTS, DELIVERY COMPANIES AND WILAYAS: ONE RECORD AT A TIME
// ----------------------------------------------------------------------------
// Each action checks the permission, validates the fields, compares the revision
// the employee started from (records.mts) and changes a single record with a
// conditional write. Stock, the discontinued state, ids, creation dates and
// revisions always belong to the server.
// ============================================================================

import { appendActivityLog } from "./activityLog.mts";
import { casUpdate, envelopeValue, type CasCapableStore } from "./cas.mts";
import { reserveDeletion } from "./deletionLimits.mts";
import { normalizeProductStatus } from "./products.mts";
import {
  asRecords,
  bumpRecord,
  expectedRevOf,
  refuse,
  revOf,
  sameContent,
  staleRecord,
  type Rec,
  type Refusal,
} from "./records.mts";
import type { AuthenticatedPrincipal } from "./security.mts";
import { INITIAL_DELIVERY_COMPANIES } from "../../src/data/initialDeliveryCompanies.ts";
import { withOfficialWilayas } from "../../src/data/wilayas.ts";

type Result = { ok: true; data: Rec } | Refusal;

const isObject = (v: unknown): v is Rec => Boolean(v) && typeof v === "object" && !Array.isArray(v);

/** Changed only by stock operations and by productSetDiscontinued. */
export const SERVER_OWNED_PRODUCT_FIELDS = [
  "discontinued", "discontinuedAt", "discontinuedBy", "reactivatedAt",
  "unavailable", "availabilityChangedAt", "availabilityChangedBy",
] as const;

const PRODUCT_TEXT = ["sku", "barcode", "name", "brand", "category", "subcategory", "condition", "status", "processor", "ram", "storage", "gpu", "screenSize"];
const PRODUCT_NUMBERS = ["purchasePriceDZD", "priceDZD", "originalPriceDZD", "stock", "minStockAlert", "warrantyMonths"];
const PRODUCT_FLAGS = ["isFeatured", "isDigital"];
const PRODUCT_OBJECTS = ["description", "digitalDetails", "bagDetails"];
const PRODUCT_LISTS = ["images", "recommendedAccessoryIds"];
const PRODUCT_FIELDS = new Set([...PRODUCT_TEXT, ...PRODUCT_NUMBERS, ...PRODUCT_FLAGS, ...PRODUCT_OBJECTS, ...PRODUCT_LISTS]);
const ID_RE = /^[A-Za-z0-9_-]{2,80}$/;

/** Returns what is wrong with a product's fields, or null. Only the fields present are checked. */
export function productProblem(p: Rec): string | null {
  for (const f of PRODUCT_TEXT) {
    if (p[f] !== undefined && p[f] !== null && (typeof p[f] !== "string" || (p[f] as string).length > 300)) return `Invalid ${f}`;
  }
  for (const f of PRODUCT_NUMBERS) {
    const v = p[f];
    if (v !== undefined && v !== null && (typeof v !== "number" || !Number.isFinite(v) || v < 0)) return `Invalid ${f}`;
  }
  for (const f of PRODUCT_FLAGS) if (p[f] !== undefined && p[f] !== null && typeof p[f] !== "boolean") return `Invalid ${f}`;
  for (const f of PRODUCT_OBJECTS) if (p[f] !== undefined && p[f] !== null && !isObject(p[f])) return `Invalid ${f}`;
  for (const f of PRODUCT_LISTS) {
    const v = p[f];
    if (v !== undefined && v !== null && (!Array.isArray(v) || v.some((x) => typeof x !== "string"))) return `Invalid ${f}`;
  }
  if ("name" in p && !String(p.name ?? "").trim()) return "A product name is required";
  return null;
}

export function canEditProducts(p: AuthenticatedPrincipal): boolean {
  return p.isSuperAdmin || (p.employee.role !== "ACCOUNTANT" && p.permissions.has("manage_products"));
}
export function canEditDelivery(p: AuthenticatedPrincipal): boolean {
  return p.isSuperAdmin || p.permissions.has("manage_delivery") || p.permissions.has("manage_settings");
}

/** Recomputes the profit, and keeps the stored cost when the sender may not see costs. */
export function withProfit(prev: Rec | null, next: Rec, canViewCosts: boolean): Rec {
  const purchase = !canViewCosts && prev ? Number(prev.purchasePriceDZD) || 0 : Number(next.purchasePriceDZD) || 0;
  const sale = Number(next.priceDZD) || 0;
  const profit = sale - purchase;
  return {
    ...next,
    purchasePriceDZD: purchase,
    profitDZD: profit,
    profitMarginPercent: sale > 0 ? Number(((profit / sale) * 100).toFixed(2)) : 0,
  };
}

function pickProduct(input: unknown): Rec {
  const out: Rec = {};
  if (isObject(input)) for (const [k, v] of Object.entries(input)) if (PRODUCT_FIELDS.has(k)) out[k] = v;
  return out;
}

/** Changes the list of one key, keeping whatever else its envelope holds (the stock ledger). */
function changeList(
  store: CasCapableStore,
  key: string,
  now: number,
  fallback: () => Rec[],
  change: (list: Rec[], iso: string) => { list: Rec[]; record?: Rec } | Refusal | { unchanged: Rec }
): Promise<{ ok: true; list: Rec[]; record?: Rec; changed: boolean } | Refusal> {
  const iso = new Date(now).toISOString();
  return casUpdate<{ ok: true; list: Rec[]; record?: Rec; changed: boolean } | Refusal>(store, key, (current) => {
    const raw = envelopeValue(current);
    const list = Array.isArray(raw) ? asRecords(raw) : fallback();
    const res = change(list, iso);
    if ("ok" in res) return { write: false, result: res };
    if ("unchanged" in res) return { write: false, result: { ok: true, list, record: res.unchanged, changed: false } };
    const envelope = isObject(current) && "value" in current ? current : {};
    return {
      write: true,
      value: { ...envelope, updatedAt: now, value: res.list },
      result: { ok: true, list: res.list, record: res.record, changed: true },
    };
  });
}

const notFound = (what: string) => refuse(404, `${what} not found`, "NOT_FOUND");

async function productAction(store: CasCapableStore, p: AuthenticatedPrincipal, body: Rec, now: number): Promise<Result> {
  if (!canEditProducts(p)) return refuse(403, "Forbidden: manage_products permission required");
  const canViewCosts = p.isSuperAdmin || p.permissions.has("view_costs_profits");
  const id = typeof body.id === "string" ? body.id : "";

  if (body.action === "productCreate") {
    const input = pickProduct(body.product);
    const problem = productProblem({ name: "", ...input });
    if (problem) return refuse(400, problem, "INVALID_RECORD");
    if (typeof input.priceDZD !== "number") return refuse(400, "Invalid priceDZD", "INVALID_RECORD");
    const newId = isObject(body.product) ? String(body.product.id ?? "") : "";
    if (!ID_RE.test(newId)) return refuse(400, "Invalid product id", "INVALID_RECORD");
    const res = await changeList(store, "products", now, () => [], (list, iso) => {
      if (list.some((x) => x.id === newId)) return refuse(409, "This product already exists", "ALREADY_EXISTS", [newId]);
      const stock = Math.floor(Number(input.stock) || 0);
      const record = bumpRecord(null, normalizeProductStatus({ ...withProfit(null, { ...input, stock }, true), id: newId, createdAt: iso }, iso), iso);
      return { list: [record, ...list], record };
    });
    if (!res.ok) return res;
    const stock = Number(res.record?.stock) || 0;
    if (stock > 0) {
      await changeList(store, "inventoryMovements", now, () => [], (list, iso) => {
        const moveId = `mov-create:${newId}`;
        if (list.some((m) => m.id === moveId)) return { unchanged: {} };
        const move: Rec = {
          id: moveId, productId: newId, productName: input.name, sku: input.sku, type: "in_restock", quantityChange: stock, previousStock: 0,
          newStock: stock, reason: "Création initiale du produit", performedBy: p.sanitizedEmployee.name, createdAt: iso,
        };
        return { list: [move, ...list].slice(0, 5000) };
      });
    }
    await appendActivityLog(store, now, { action: "PRODUCT_CREATE", details: `Création du produit ${input.name} (SKU: ${input.sku ?? ""})`, targetRecord: newId, principal: p });
    return { ok: true, data: { products: res.list, record: res.record } };
  }

  if (body.action === "productUpdate") {
    // null clears an optional field (JSON cannot carry undefined).
    const { stock: _stock, ...changes } = pickProduct(body.changes);
    const problem = productProblem(changes);
    if (problem) return refuse(400, problem, "INVALID_RECORD");
    if ("priceDZD" in changes && typeof changes.priceDZD !== "number") return refuse(400, "Invalid priceDZD", "INVALID_RECORD");
    let priceNote = "";
    const res = await changeList(store, "products", now, () => [], (list, iso) => {
      const idx = list.findIndex((x) => x.id === id);
      if (idx < 0) return notFound("Product");
      const prev = list[idx];
      if (revOf(prev) !== expectedRevOf(body)) return staleRecord(id);
      const merged: Rec = { ...prev, ...changes };
      for (const [k, v] of Object.entries(changes)) if (v === null) delete merged[k];
      const next = normalizeProductStatus(withProfit(prev, merged, canViewCosts), iso);
      if (sameContent(prev, next)) return { unchanged: prev };
      priceNote = prev.priceDZD !== next.priceDZD ? ` (prix : ${prev.priceDZD} -> ${next.priceDZD} DZD)` : "";
      const record = bumpRecord(prev, next, iso);
      const out = list.slice();
      out[idx] = record;
      return { list: out, record };
    });
    if (!res.ok) return res;
    if (res.changed) {
      await appendActivityLog(store, now, {
        action: priceNote ? "PRICE_CHANGE" : "PRODUCT_UPDATE", details: `Mise à jour du produit ${res.record?.name}${priceNote}`, targetRecord: id, principal: p,
      });
    }
    return { ok: true, data: { products: res.list, record: res.record } };
  }

  // productDelete
  const check = (list: Rec[]): Rec | Refusal => {
    const prev = list.find((x) => x.id === id);
    if (!prev) return notFound("Product");
    if (revOf(prev) !== expectedRevOf(body)) return staleRecord(id);
    if (list.length === 1) return refuse(409, "The last product of the catalogue cannot be deleted", "LAST_RECORD");
    return prev;
  };
  const before = check(asRecords(envelopeValue(await store.get("products", { type: "json", consistency: "strong" }))));
  if ("ok" in before && before.ok === false) return before as Refusal;
  const slot = await reserveDeletion(store, p, "product", now);
  if (!slot.ok) return slot;
  const res = await changeList(store, "products", now, () => [], (list) => {
    const prev = check(list);
    if ("ok" in prev && prev.ok === false) return prev as Refusal;
    return { list: list.filter((x) => x.id !== id), record: prev as Rec };
  });
  if (!res.ok) return res;
  await appendActivityLog(store, now, { action: "PRODUCT_DELETE", details: `Suppression du produit ${res.record?.name || id}`, targetRecord: id, principal: p });
  return { ok: true, data: { products: res.list } };
}

const COMPANY_TEXT = ["name", "logoUrl", "phone", "website", "trackingUrlTemplate"];
const COMPANY_FLAGS = ["isActive", "supportsHomeDelivery", "supportsStopDesk"];
const PRICE_KEYS = ["homePriceDZD", "stopDeskPriceDZD"];

function priceProblem(v: unknown): boolean {
  return (
    !isObject(v) ||
    typeof v.isSupported !== "boolean" ||
    PRICE_KEYS.some((k) => typeof v[k] !== "number" || !Number.isFinite(v[k]) || (v[k] as number) < 0)
  );
}
const cleanPrice = (v: Rec): Rec => ({
  homePriceDZD: Math.round(v.homePriceDZD as number),
  stopDeskPriceDZD: Math.round(v.stopDeskPriceDZD as number),
  isSupported: v.isSupported,
});

export function companyProblem(c: Rec): string | null {
  for (const f of COMPANY_TEXT) if (c[f] !== undefined && c[f] !== null && (typeof c[f] !== "string" || (c[f] as string).length > 2000)) return `Invalid ${f}`;
  for (const f of COMPANY_FLAGS) if (c[f] !== undefined && typeof c[f] !== "boolean") return `Invalid ${f}`;
  if (c.priority !== undefined && (typeof c.priority !== "number" || !Number.isFinite(c.priority))) return "Invalid priority";
  if ("name" in c && !String(c.name ?? "").trim()) return "A company name is required";
  if (c.wilayaPricing !== undefined) {
    if (!isObject(c.wilayaPricing)) return "Invalid wilayaPricing";
    for (const [code, price] of Object.entries(c.wilayaPricing)) {
      if (!/^\d{1,2}$/.test(code) || priceProblem(price)) return `Invalid delivery price for wilaya ${code}`;
    }
  }
  return null;
}

function pickCompany(input: unknown): Rec {
  const out: Rec = {};
  const allowed = new Set([...COMPANY_TEXT, ...COMPANY_FLAGS, "priority", "wilayaPricing"]);
  if (isObject(input)) for (const [k, v] of Object.entries(input)) if (allowed.has(k)) out[k] = v;
  return out;
}

async function deliveryAction(store: CasCapableStore, p: AuthenticatedPrincipal, body: Rec, now: number): Promise<Result> {
  if (!canEditDelivery(p)) return refuse(403, "Forbidden: manage_delivery permission required");
  const id = typeof body.id === "string" ? body.id : "";
  const defaults = () => INITIAL_DELIVERY_COMPANIES as unknown as Rec[];
  const log = (details: string, target: string) =>
    appendActivityLog(store, now, { action: "DELIVERY_COMPANY_UPDATE", details, targetRecord: target, principal: p });

  if (body.action === "wilayaSetActive") {
    const code = Number(body.code);
    if (typeof body.isActive !== "boolean") return refuse(400, "isActive must be true or false", "INVALID_RECORD");
    const res = await changeList(store, "wilayas", now, () => [], (stored, iso) => {
      const list = withOfficialWilayas(stored.length > 0 ? stored : null) as unknown as Rec[];
      const idx = list.findIndex((w) => Number(w.code) === code);
      if (idx < 0) return notFound("Wilaya");
      if (revOf(list[idx]) !== expectedRevOf(body)) return staleRecord(String(code));
      if (list[idx].isActive === body.isActive) return { unchanged: list[idx] };
      const out = list.slice();
      out[idx] = bumpRecord(list[idx], { ...list[idx], isActive: body.isActive }, iso);
      return { list: out, record: out[idx] };
    });
    if (!res.ok) return res;
    if (res.changed) await log(`Wilaya ${res.record?.nameFr} ${body.isActive ? "activée" : "désactivée"}`, String(code));
    return { ok: true, data: { record: res.record, wilayas: withOfficialWilayas(res.list) } };
  }

  if (body.action === "deliveryCompanyCreate") {
    const input = pickCompany(body.company);
    const problem = companyProblem({ name: "", ...input });
    if (problem) return refuse(400, problem, "INVALID_RECORD");
    const newId = isObject(body.company) ? String(body.company.id ?? "") : "";
    if (!ID_RE.test(newId)) return refuse(400, "Invalid company id", "INVALID_RECORD");
    const res = await changeList(store, "deliveryCompanies", now, defaults, (list, iso) => {
      if (list.some((x) => x.id === newId)) return refuse(409, "This company already exists", "ALREADY_EXISTS", [newId]);
      const record = bumpRecord(null, { wilayaPricing: {}, ...input, id: newId }, iso);
      return { list: [...list, record], record };
    });
    if (!res.ok) return res;
    await log(`Ajout de la société de livraison ${input.name}`, newId);
    return { ok: true, data: { deliveryCompanies: res.list, record: res.record } };
  }

  if (body.action === "deliveryCompanyUpdate") {
    const changes = pickCompany(body.changes);
    const problem = companyProblem(changes);
    if (problem) return refuse(400, problem, "INVALID_RECORD");
    const res = await changeList(store, "deliveryCompanies", now, defaults, (list, iso) => {
      const idx = list.findIndex((x) => x.id === id);
      if (idx < 0) return notFound("Delivery company");
      if (revOf(list[idx]) !== expectedRevOf(body)) return staleRecord(id);
      const next = { ...list[idx], ...changes };
      if (sameContent(list[idx], next)) return { unchanged: list[idx] };
      const out = list.slice();
      out[idx] = bumpRecord(list[idx], next, iso);
      return { list: out, record: out[idx] };
    });
    if (!res.ok) return res;
    if (res.changed) await log(`Mise à jour de la société de livraison ${res.record?.name}`, id);
    return { ok: true, data: { deliveryCompanies: res.list, record: res.record } };
  }

  if (body.action === "deliveryPriceSet") {
    // Two employees may price different wilayas of one company at the same time, so
    // the conflict check is on the price itself rather than on the whole company.
    const code = String(body.wilayaCode ?? "");
    if (!/^\d{1,2}$/.test(code) || priceProblem(body.price)) return refuse(400, "Invalid delivery price", "INVALID_RECORD");
    const expected = isObject(body.expected) ? body.expected : null;
    const res = await changeList(store, "deliveryCompanies", now, defaults, (list, iso) => {
      const idx = list.findIndex((x) => x.id === id);
      if (idx < 0) return notFound("Delivery company");
      const pricing = isObject(list[idx].wilayaPricing) ? list[idx].wilayaPricing : {};
      const stored = isObject(pricing[code]) ? (pricing[code] as Rec) : null;
      const same = stored && expected ? [...PRICE_KEYS, "isSupported"].every((k) => stored[k] === expected[k]) : stored === expected;
      if (!same) return staleRecord(`${id}:${code}`);
      const out = list.slice();
      out[idx] = bumpRecord(list[idx], { ...list[idx], wilayaPricing: { ...pricing, [code]: cleanPrice(body.price as Rec) } }, iso);
      return { list: out, record: out[idx] };
    });
    if (!res.ok) return res;
    await log(`Tarif de livraison ${res.record?.name}, wilaya ${code}`, id);
    return { ok: true, data: { deliveryCompanies: res.list, record: res.record } };
  }

  // deliveryCompanyDelete
  const slot = await reserveDeletion(store, p, "deliveryCompany", now);
  if (!slot.ok) return slot;
  const res = await changeList(store, "deliveryCompanies", now, defaults, (list) => {
    const prev = list.find((x) => x.id === id);
    if (!prev) return notFound("Delivery company");
    if (revOf(prev) !== expectedRevOf(body)) return staleRecord(id);
    if (list.length === 1) return refuse(409, "The last delivery company cannot be deleted", "LAST_RECORD");
    return { list: list.filter((x) => x.id !== id), record: prev };
  });
  if (!res.ok) return res;
  await log(`Suppression de la société de livraison ${res.record?.name}`, id);
  return { ok: true, data: { deliveryCompanies: res.list } };
}

const PRODUCT_ACTIONS = new Set(["productCreate", "productUpdate", "productDelete"]);
const DELIVERY_ACTIONS = new Set(["deliveryCompanyCreate", "deliveryCompanyUpdate", "deliveryCompanyDelete", "deliveryPriceSet", "wilayaSetActive"]);

/** Returns null when the action belongs to another module. */
export async function handleCatalogAction(
  store: CasCapableStore,
  principal: AuthenticatedPrincipal,
  body: Rec,
  now: number
): Promise<Result | null> {
  const action = String(body.action);
  if (PRODUCT_ACTIONS.has(action)) return productAction(store, principal, body, now);
  if (DELIVERY_ACTIONS.has(action)) return deliveryAction(store, principal, body, now);
  return null;
}
