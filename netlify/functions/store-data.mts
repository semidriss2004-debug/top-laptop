import { seedPreviewCatalogue } from "../lib/previewSeed.mts";
import { getStore } from "@netlify/blobs";
import type { Context } from "@netlify/functions";
import {
  authenticateRequest,
  checkAuthRateLimit,
  clearAuthRateLimit,
  evaluateCors,
  extractClientIp,
  getSessionSecret,
  issueSessionToken,
  RATE_LIMIT_STORE_NAME,
  readServerEmployees,
  reconcileEmployeesWrite,
  recordAuthFailure,
  sanitizeEmployeeForClient,
  sanitizeEmployeesForRole,
  unwrapBlobEnvelope,
  verifyBootstrapPasscode,
  verifyEmployeePasscode,
  type AuthenticatedPrincipal,
  type BlobStoreLike,
  type ServerEmployeeRecord,
} from "../lib/security.mts";
import {
  resolveStoreEnvironment,
  scopedStoreName,
  type StoreEnvironment,
} from "../lib/environment.mts";
import { normalizeProductList } from "../lib/products.mts";
import { sanitizeProducts } from "../lib/publicProducts.mts";
import { adjustStock, transitionOrderStatus, type TransitionActor } from "../lib/stockOps.mts";
import { handleEmployeeAction } from "../lib/employees.mts";
import { handleFinanceAction } from "../lib/finance.mts";
import { validateCategories } from "../lib/categories.mts";
import {
  keepSuperAdminOnlyFields,
  SUPER_ADMIN_ONLY_DOCUMENT_FIELDS,
  SUPER_ADMIN_ONLY_STORE_SETTINGS_FIELDS,
} from "../lib/protectedFields.mts";
import {
  deleteOrderToBin,
  listRecycleBin,
  permanentlyDeleteFromBin,
  restoreOrderFromBin,
} from "../lib/recycleBin.mts";
import { checkOrderLimits, recordOrderPlaced, isHoneypotFilled, type LimitStoreLike } from "../lib/orderLimits.mts";
import { normalizeAlgerianPhone } from "../lib/phone.mts";
import { findTrackedOrder, publicTrackingView } from "../lib/tracking.mts";
import { casUpdate, CasConflictError, envelopeValue, type CasCapableStore } from "../lib/cas.mts";
import {
  buildServerOrder,
  normalizeIdempotencyKey,
  publicOrderView,
  type DeliveryCompanyRecord,
  type ProductRecord,
  type WilayaRecord,
} from "../lib/orders.mts";
import { INITIAL_PRODUCTS } from "../../src/data/initialProducts.ts";
import { INITIAL_DELIVERY_COMPANIES } from "../../src/data/initialDeliveryCompanies.ts";
import { withOfficialWilayas } from "../../src/data/wilayas.ts";

const STORE_NAME = "top-laptop-store";
const ALLOWED_KEYS = [
  "products",
  "settings",
  "wilayas",
  "deliveryCompanies",
  "employees",
  "orders",
  "inventoryMovements",
  "activityLogs",
  "themeSettings",
  "commercialDocuments",
  "documentSettings",
  "customers",
  "categories",
] as const;

const DOC_TYPES = ["bl", "proforma", "facture", "receipt"] as const;

// Keys that the public storefront may read without an employee session token.
const PUBLIC_READ_KEYS = new Set<string>([
  "products",
  "settings",
  "wilayas",
  "deliveryCompanies",
  "themeSettings",
  "documentSettings",
  "categories",
]);

type AllowedKey = (typeof ALLOWED_KEYS)[number];

function isAllowedKey(key: string): key is AllowedKey {
  return (ALLOWED_KEYS as readonly string[]).includes(key);
}

interface TimestampedEnvelope {
  updatedAt: number;
  value: unknown;
}

interface DocumentLike {
  id: string;
  type: string;
  number: string;
  date: string;
  status: string;
  customer?: { name?: string; phone?: string };
  lines?: Array<{
    productName?: string;
    quantity?: number;
    unitPriceDZD?: number;
    discountDZD?: number;
  }>;
  totalDZD?: number;
  paymentAmountDZD?: number;
  paymentMethod?: string;
  linkedFactureId?: string;
  createdAt?: string;
  updatedAt?: string;
  [key: string]: unknown;
}

interface OrderLike {
  id: string;
  createdAt?: string;
  updatedAt?: string;
  statusHistory?: unknown[];
  items?: Array<Record<string, unknown>>;
  [key: string]: unknown;
}

function validateCommercialDocumentsServer(
  incomingRaw: unknown,
  existingRaw?: unknown
): { ok: true; docs: DocumentLike[] } | { ok: false; error: string } {
  if (!Array.isArray(incomingRaw)) {
    return { ok: false, error: "commercialDocuments must be an array" };
  }

  const docs = incomingRaw as DocumentLike[];
  const existing = Array.isArray(existingRaw) ? (existingRaw as DocumentLike[]) : [];
  const existingMap = new Map(existing.map((d) => [d.id, d]));
  const seenNumbers = new Set<string>();

  for (const doc of docs) {
    if (!doc || typeof doc !== "object" || typeof doc.id !== "string" || !doc.id.trim()) {
      return { ok: false, error: "Invalid document ID" };
    }
    if (!DOC_TYPES.includes(doc.type as (typeof DOC_TYPES)[number])) {
      return { ok: false, error: `Invalid document type: ${String(doc.type)}` };
    }
    if (typeof doc.number !== "string" || !doc.number.trim()) {
      return { ok: false, error: "Document number is required" };
    }
    const upperNum = doc.number.trim().toUpperCase();
    if (seenNumbers.has(upperNum)) {
      return { ok: false, error: `Duplicate document number rejected: ${doc.number}` };
    }
    seenNumbers.add(upperNum);

    if (!doc.customer || typeof doc.customer.name !== "string" || !doc.customer.name.trim()) {
      return { ok: false, error: `Customer name missing on ${doc.number}` };
    }
    if (typeof doc.totalDZD !== "number" || !Number.isFinite(doc.totalDZD) || doc.totalDZD < 0) {
      return { ok: false, error: `Invalid totalDZD on ${doc.number}` };
    }

    const prev = existingMap.get(doc.id);
    if (prev && prev.status !== "draft") {
      if (doc.status === "draft") {
        return { ok: false, error: `Issued document ${prev.number} cannot revert to draft` };
      }
      if (doc.status !== "cancelled") {
        const linesChanged = JSON.stringify(prev.lines) !== JSON.stringify(doc.lines);
        const totalChanged = prev.totalDZD !== doc.totalDZD;
        const customerChanged = JSON.stringify(prev.customer) !== JSON.stringify(doc.customer);
        if (linesChanged || totalChanged || customerChanged) {
          return {
            ok: false,
            error: `Issued document ${prev.number} cannot be edited. Cancel and re-issue instead.`,
          };
        }
      }
    }
  }

  return { ok: true, docs };
}

function mergeOrdersLists(
  existingRaw: unknown,
  incomingRaw: unknown,
  preserveFinancials = false,
  allowNewOrders = true
): OrderLike[] {
  const existing = Array.isArray(existingRaw) ? (existingRaw as OrderLike[]) : [];
  const incoming = Array.isArray(incomingRaw) ? (incomingRaw as OrderLike[]) : [];

  const map = new Map<string, OrderLike>();

  for (const ord of existing) {
    if (ord && typeof ord === "object" && typeof ord.id === "string") {
      map.set(ord.id, ord);
    }
  }

  for (const ord of incoming) {
    if (ord && typeof ord === "object" && typeof ord.id === "string") {
      const prev = map.get(ord.id);
      if (!prev) {
        // New orders may only be created through the server-priced placeOrder action.
        if (allowNewOrders) map.set(ord.id, ord);
      } else {
        const prevHistLen = Array.isArray(prev.statusHistory) ? prev.statusHistory.length : 0;
        const nextHistLen = Array.isArray(ord.statusHistory) ? ord.statusHistory.length : 0;
        const prevUpdated = prev.updatedAt ? Date.parse(String(prev.updatedAt)) || 0 : 0;
        const nextUpdated = ord.updatedAt ? Date.parse(String(ord.updatedAt)) || 0 : 0;

        if (nextHistLen > prevHistLen || nextUpdated >= prevUpdated) {
          if (preserveFinancials) {
            const prevItemsById = new Map(
              (Array.isArray(prev.items) ? prev.items : []).map((it) => [it.productId, it])
            );
            const restoredItems = Array.isArray(ord.items)
              ? ord.items.map((it) => {
                  const prevIt = prevItemsById.get(it.productId);
                  if (!prevIt) return it;
                  return {
                    ...it,
                    purchasePriceDZD: prevIt.purchasePriceDZD ?? it.purchasePriceDZD,
                    assignedLicenseKey: prevIt.assignedLicenseKey ?? it.assignedLicenseKey,
                  };
                })
              : ord.items;
            map.set(ord.id, {
              ...ord,
              items: restoredItems,
              totalPurchaseCostDZD: prev.totalPurchaseCostDZD ?? ord.totalPurchaseCostDZD,
              netProfitDZD: prev.netProfitDZD ?? ord.netProfitDZD,
            });
          } else {
            map.set(ord.id, ord);
          }
        }
      }
    }
  }

  return Array.from(map.values()).sort((a, b) => {
    const tA = a.createdAt ? Date.parse(String(a.createdAt)) || 0 : 0;
    const tB = b.createdAt ? Date.parse(String(b.createdAt)) || 0 : 0;
    return tB - tA;
  });
}

function sanitizeOrdersForRole(
  orders: unknown,
  opts: { includeCosts: boolean; includeLicenseKeys: boolean }
): unknown {
  if (!Array.isArray(orders)) return orders;
  if (opts.includeCosts && opts.includeLicenseKeys) return orders;
  return orders.map((ord: Record<string, unknown>) => {
    if (!ord || typeof ord !== "object") return ord;
    const clone: Record<string, unknown> = { ...ord };
    if (!opts.includeCosts) {
      delete clone.totalPurchaseCostDZD;
      delete clone.netProfitDZD;
    }
    if (Array.isArray(clone.items)) {
      clone.items = (clone.items as Record<string, unknown>[]).map((it) => {
        if (!it || typeof it !== "object") return it;
        const itClone = { ...it };
        if (!opts.includeCosts) delete itClone.purchasePriceDZD;
        if (!opts.includeLicenseKeys) delete itClone.assignedLicenseKey;
        return itClone;
      });
    }
    return clone;
  });
}

function sanitizePublicAppendedOrder(order: Record<string, unknown>): Record<string, unknown> {
  const clone: Record<string, unknown> = { ...order };
  delete clone.totalPurchaseCostDZD;
  delete clone.netProfitDZD;
  if (Array.isArray(clone.items)) {
    clone.items = (clone.items as Record<string, unknown>[]).map((it) => {
      if (!it || typeof it !== "object") return it;
      const itClone = { ...it };
      delete itClone.purchasePriceDZD;
      delete itClone.assignedLicenseKey;
      return itClone;
    });
  }
  return clone;
}

function canPrincipalReadKey(key: AllowedKey, p: AuthenticatedPrincipal): boolean {
  if (PUBLIC_READ_KEYS.has(key)) return true;
  if (p.isSuperAdmin) return true;
  const perms = p.permissions;
  const hasDocAccess =
    perms.has("view_documents") ||
    perms.has("issue_bl") ||
    perms.has("issue_proforma") ||
    perms.has("issue_facture") ||
    perms.has("issue_receipt") ||
    perms.has("cancel_documents") ||
    perms.has("manage_document_settings");

  switch (key) {
    case "employees":
      // Every authenticated user receives at least their own sanitized profile (`[self]`);
      // full employee directory is restricted by `sanitizeEmployeesForRole`.
      return true;
    case "activityLogs":
      return perms.has("manage_employees");
    case "orders":
      return (
        perms.has("manage_orders") ||
        perms.has("manage_delivery") ||
        perms.has("view_analytics") ||
        hasDocAccess
      );
    case "commercialDocuments":
      return hasDocAccess;
    case "customers":
      return perms.has("manage_customers") || hasDocAccess;
    case "inventoryMovements":
      return perms.has("manage_inventory") || perms.has("manage_products");
    default:
      return false;
  }
}

async function authorizeAndReconcileWrite(
  key: AllowedKey,
  incomingValue: unknown,
  store: BlobStoreLike,
  p: AuthenticatedPrincipal
): Promise<{ ok: true; value: unknown } | { ok: false; status: number; error: string }> {
  const perms = p.permissions;
  const canViewCosts = p.isSuperAdmin || perms.has("view_costs_profits");
  const canManageProducts = p.isSuperAdmin || perms.has("manage_products");
  const hasDocIssueOrView =
    perms.has("view_documents") ||
    perms.has("issue_bl") ||
    perms.has("issue_proforma") ||
    perms.has("issue_facture") ||
    perms.has("issue_receipt") ||
    perms.has("cancel_documents");

  switch (key) {
    case "employees": {
      const existingEmployees = await readServerEmployees(store);
      const res = reconcileEmployeesWrite(incomingValue, existingEmployees, p);
      if (!res.ok) return res;
      return { ok: true, value: res.employees };
    }

    case "products": {
      if (!p.isSuperAdmin && p.employee.role === "ACCOUNTANT") {
        return { ok: false, status: 403, error: "Forbidden: accountants cannot modify prices or inventory" };
      }
      const canAdjustStockOnly =
        !canManageProducts &&
        (perms.has("manage_inventory") ||
          perms.has("manage_orders") ||
          perms.has("manage_delivery"));

      if (!canManageProducts && !canAdjustStockOnly) {
        return { ok: false, status: 403, error: "Forbidden: manage_products permission required" };
      }
      if (!Array.isArray(incomingValue)) {
        return { ok: false, status: 400, error: "products must be an array" };
      }

      const existingRaw = unwrapBlobEnvelope(
        await store.get("products", { type: "json", consistency: "strong" })
      );
      const existingList = Array.isArray(existingRaw)
        ? (existingRaw as Record<string, unknown>[])
        : [];
      const existingById = new Map(existingList.map((item) => [String(item.id), item]));

      if (canAdjustStockOnly) {
        if (incomingValue.length !== existingList.length) {
          return {
            ok: false,
            status: 403,
            error: "Forbidden: cannot add or delete products without manage_products permission",
          };
        }
        const stockUpdated: Record<string, unknown>[] = [];
        for (const inc of incomingValue as Record<string, unknown>[]) {
          const prev = inc && typeof inc === "object" ? existingById.get(String(inc.id)) : undefined;
          if (!prev) {
            return {
              ok: false,
              status: 403,
              error: "Forbidden: cannot create unknown product without manage_products permission",
            };
          }
          if (
            inc.priceDZD !== prev.priceDZD ||
            inc.name !== prev.name ||
            inc.sku !== prev.sku ||
            inc.category !== prev.category
          ) {
            return {
              ok: false,
              status: 403,
              error: "Forbidden: only stock adjustments are permitted for your role",
            };
          }
          const newStock = Math.max(0, Number(inc.stock ?? prev.stock) || 0);
          stockUpdated.push({
            ...prev,
            stock: newStock,
            status: (inc.status as string) || prev.status,
            updatedAt: new Date().toISOString(),
          });
        }
        return { ok: true, value: stockUpdated };
      }

      // Caller has `manage_products` (or `SUPER_ADMIN`). If caller lacks `view_costs_profits`,
      // preserve wholesale purchasePriceDZD from existing cloud records and recalculate profit server-side.
      if (!canViewCosts) {
        const reconciled = (incomingValue as Record<string, unknown>[]).map((inc) => {
          if (!inc || typeof inc !== "object") return inc;
          const prev = existingById.get(String(inc.id));
          const preservedPurchase =
            prev && typeof prev.purchasePriceDZD === "number"
              ? prev.purchasePriceDZD
              : Number(inc.purchasePriceDZD) || 0;
          const salePrice = Number(inc.priceDZD) || 0;
          const profitDZD = salePrice - preservedPurchase;
          const profitMarginPercent =
            salePrice > 0 ? Number(((profitDZD / salePrice) * 100).toFixed(2)) : 0;
          return {
            ...inc,
            purchasePriceDZD: preservedPurchase,
            profitDZD,
            profitMarginPercent,
          };
        });
        return { ok: true, value: reconciled };
      }

      return { ok: true, value: incomingValue };
    }

    case "orders": {
      const allowed =
        p.isSuperAdmin ||
        perms.has("manage_orders") ||
        perms.has("manage_delivery") ||
        perms.has("issue_facture") ||
        perms.has("issue_receipt");
      if (!allowed) {
        return { ok: false, status: 403, error: "Forbidden: manage_orders permission required" };
      }
      const existingOrders = unwrapBlobEnvelope(
        await store.get("orders", { type: "json", consistency: "strong" })
      );
      return {
        ok: true,
        value: protectServerOrderFields(
          existingOrders,
          mergeOrdersLists(existingOrders, incomingValue, !canViewCosts, false)
        ),
      };
    }

    case "commercialDocuments": {
      if (!p.isSuperAdmin && !hasDocIssueOrView) {
        return { ok: false, status: 403, error: "Forbidden: document permission required" };
      }
      const existingDocs = unwrapBlobEnvelope(
        await store.get("commercialDocuments", { type: "json", consistency: "strong" })
      );
      const validation = validateCommercialDocumentsServer(incomingValue, existingDocs);
      if (!validation.ok) {
        return { ok: false, status: 400, error: validation.error };
      }
      return { ok: true, value: validation.docs };
    }

    case "documentSettings": {
      const allowed =
        p.isSuperAdmin ||
        perms.has("manage_document_settings") ||
        perms.has("manage_settings") ||
        hasDocIssueOrView;
      if (!allowed) {
        return {
          ok: false,
          status: 403,
          error: "Forbidden: document settings permission required",
        };
      }
      // RC, NIF, NIS, AI, bank and RIB: Super Admin only (others keep the stored copy).
      const existingDocSettings = unwrapBlobEnvelope(
        await store.get("documentSettings", { type: "json", consistency: "strong" })
      );
      return {
        ok: true,
        value: keepSuperAdminOnlyFields(
          existingDocSettings,
          incomingValue,
          SUPER_ADMIN_ONLY_DOCUMENT_FIELDS,
          p.isSuperAdmin
        ),
      };
    }

    case "customers": {
      if (!p.isSuperAdmin && !perms.has("manage_customers")) {
        return { ok: false, status: 403, error: "Forbidden: manage_customers permission required" };
      }
      return { ok: true, value: incomingValue };
    }

    case "categories": {
      if (!p.isSuperAdmin && (p.employee.role === "ACCOUNTANT" || !perms.has("manage_products"))) {
        return { ok: false, status: 403, error: "Forbidden: manage_products permission required" };
      }
      const productsRaw = unwrapBlobEnvelope(
        await store.get("products", { type: "json", consistency: "strong" })
      );
      const result = validateCategories(
        incomingValue,
        Array.isArray(productsRaw) ? (productsRaw as Record<string, unknown>[]) : []
      );
      if (!result.ok) return result;
      return { ok: true, value: result.value };
    }

    case "settings":
    case "themeSettings": {
      if (!p.isSuperAdmin && !perms.has("manage_settings")) {
        return { ok: false, status: 403, error: "Forbidden: manage_settings permission required" };
      }
      if (key === "settings") {
        // Footer RC and NIF: Super Admin only (others keep the stored copy).
        const existingSettings = unwrapBlobEnvelope(
          await store.get("settings", { type: "json", consistency: "strong" })
        );
        return {
          ok: true,
          value: keepSuperAdminOnlyFields(
            existingSettings,
            incomingValue,
            SUPER_ADMIN_ONLY_STORE_SETTINGS_FIELDS,
            p.isSuperAdmin
          ),
        };
      }
      return { ok: true, value: incomingValue };
    }

    case "wilayas":
    case "deliveryCompanies": {
      if (!p.isSuperAdmin && !perms.has("manage_delivery") && !perms.has("manage_settings")) {
        return { ok: false, status: 403, error: "Forbidden: manage_delivery permission required" };
      }
      return { ok: true, value: incomingValue };
    }

    case "inventoryMovements": {
      if (!p.isSuperAdmin && p.employee.role === "ACCOUNTANT") {
        return { ok: false, status: 403, error: "Forbidden: accountants cannot modify inventory" };
      }
      const allowed =
        p.isSuperAdmin ||
        perms.has("manage_inventory") ||
        perms.has("manage_products") ||
        perms.has("manage_orders") ||
        perms.has("manage_delivery");
      if (!allowed) {
        return {
          ok: false,
          status: 403,
          error: "Forbidden: inventory permission required",
        };
      }
      if (!Array.isArray(incomingValue)) {
        return { ok: false, status: 400, error: "inventoryMovements must be an array" };
      }
      // Append-only merge: the server records movements itself, so a client list can
      // add entries but never erase or rewrite existing ones.
      const existingMovesRaw = unwrapBlobEnvelope(
        await store.get("inventoryMovements", { type: "json", consistency: "strong" })
      );
      const existingMoves = Array.isArray(existingMovesRaw)
        ? (existingMovesRaw as Record<string, unknown>[])
        : [];
      const seenMoveIds = new Set(existingMoves.map((m) => String(m.id)));
      const added = (incomingValue as Record<string, unknown>[]).filter(
        (m) => m && typeof m === "object" && typeof m.id === "string" && !seenMoveIds.has(m.id)
      );
      return { ok: true, value: [...added, ...existingMoves].slice(0, 5000) };
    }

    case "activityLogs": {
      if (!Array.isArray(incomingValue)) {
        return { ok: false, status: 400, error: "activityLogs must be an array" };
      }
      // The audit trail is append-only for everyone (the server also writes entries):
      // a client list can add entries but never erase or rewrite existing ones.
      const existingLogsRaw = unwrapBlobEnvelope(
        await store.get("activityLogs", { type: "json", consistency: "strong" })
      );
      const existingLogs = Array.isArray(existingLogsRaw)
        ? (existingLogsRaw as Record<string, unknown>[])
        : [];
      const seenIds = new Set(existingLogs.map((l) => String(l.id)));
      const newEntries = (incomingValue as Record<string, unknown>[])
        .filter((l) => l && typeof l === "object" && typeof l.id === "string" && !seenIds.has(l.id))
        .map((l) => ({
          ...l,
          employeeName: p.sanitizedEmployee.name,
          employeeRole: p.sanitizedEmployee.role,
        }))
        .slice(0, 100);
      return { ok: true, value: [...newEntries, ...existingLogs].slice(0, 500) };
    }
  }
}


/**
 * Fields the server owns on an existing order. A generic orders write from a
 * staff client can never change them (they are restored from the stored copy).
 */
// Status changes go through the orderStatus action (stock is tied to them).
const SERVER_OWNED_ORDER_FIELDS = [
  "createdAt",
  "idempotencyKey",
  "stockDeduction",
  "status",
  "statusHistory",
] as const;

function protectServerOrderFields(existingRaw: unknown, merged: OrderLike[]): OrderLike[] {
  const existing = Array.isArray(existingRaw) ? (existingRaw as OrderLike[]) : [];
  const byId = new Map(existing.filter((o) => o && typeof o.id === "string").map((o) => [o.id, o]));
  return merged.map((o) => {
    const prev = byId.get(o.id);
    if (!prev) return o;
    const next: OrderLike = { ...o };
    for (const f of SERVER_OWNED_ORDER_FIELDS) {
      if (f in prev) (next as Record<string, unknown>)[f] = (prev as Record<string, unknown>)[f];
      else delete (next as Record<string, unknown>)[f];
    }
    return next;
  });
}

/** Changed only through their own actions, never by a generic product save. */
const SERVER_OWNED_PRODUCT_FIELDS = [
  "discontinued",
  "discontinuedAt",
  "discontinuedBy",
  "reactivatedAt",
  "unavailable",
  "availabilityChangedAt",
  "availabilityChangedBy",
];

/**
 * Stock of existing products is owned by the server (order acceptance, cancellation
 * and the adjustStock action). A generic products save keeps the stored stock; only
 * a newly created product takes the stock it was created with.
 */
function preserveServerStock(existingRaw: unknown, incoming: unknown): unknown {
  if (!Array.isArray(incoming)) return incoming;
  const existing = Array.isArray(existingRaw) ? (existingRaw as Record<string, unknown>[]) : [];
  const byId = new Map(existing.map((p) => [String(p?.id), p]));
  return (incoming as Record<string, unknown>[]).map((p) => {
    if (!p || typeof p !== "object") return p;
    const prev = byId.get(String(p.id));
    if (!prev) {
      // New products start on sale; discontinuing goes through productSetDiscontinued.
      const { discontinued: _d, discontinuedAt: _a, discontinuedBy: _b, limitedStock: _l, ...rest } = p;
      return rest;
    }
    // Stock, availability and the discontinued state are server-owned for existing products.
    const next: Record<string, unknown> = { ...p, stock: prev.stock };
    delete next.limitedStock; // computed for visitors, never stored
    for (const f of SERVER_OWNED_PRODUCT_FIELDS) {
      if (f in prev) next[f] = prev[f];
      else delete next[f];
    }
    return next;
  });
}

/** Authorizes, reconciles and writes one key with a conditional (CAS) write. */
async function reconcileAndWriteKey(
  store: BlobStoreLike,
  key: AllowedKey,
  incomingValue: unknown,
  updatedAt: number,
  principal: AuthenticatedPrincipal
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  return casUpdate<{ ok: true } | { ok: false; status: number; error: string }>(
    store as unknown as CasCapableStore,
    key,
    async (current) => {
      // Reconcile against exactly the snapshot that the conditional write checks.
      const view: BlobStoreLike = {
        get: async (k: string, o?: { type?: "json"; consistency?: "strong" }) =>
          k === key ? current : store.get(k, o),
        setJSON: async () => {
          throw new Error("read-only view");
        },
      };
      const check = await authorizeAndReconcileWrite(key, incomingValue, view, principal);
      if (!check.ok) return { write: false, result: check };
      if (key === "products") {
        const envelope: Record<string, unknown> =
          current && typeof current === "object" ? { ...(current as Record<string, unknown>) } : {};
        const value = normalizeProductList(
          preserveServerStock(envelopeValue(current), check.value),
          new Date(updatedAt).toISOString()
        );
        // Keep the stock-operation ledger stored alongside the products.
        return { write: true, value: { ...envelope, updatedAt, value }, result: { ok: true } };
      }
      return { write: true, value: { updatedAt, value: check.value }, result: { ok: true } };
    }
  );
}

function listValue<T>(raw: unknown): T[] | null {
  const v = envelopeValue(raw);
  return Array.isArray(v) ? (v as T[]) : null;
}

async function appendActivityLog(
  store: CasCapableStore,
  now: number,
  entry: { action: string; details: string; targetRecord?: string; principal: AuthenticatedPrincipal }
): Promise<void> {
  const record = {
    id: `log-${now.toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    employeeName: entry.principal.sanitizedEmployee.name,
    employeeRole: entry.principal.sanitizedEmployee.role,
    action: entry.action,
    targetRecord: entry.targetRecord,
    details: entry.details,
    timestamp: new Date(now).toISOString(),
  };
  await casUpdate<null>(store, "activityLogs", (current) => {
    const list = envelopeValue(current);
    const logs = Array.isArray(list) ? (list as Record<string, unknown>[]) : [];
    return { write: true, value: { updatedAt: now, value: [record, ...logs].slice(0, 500) }, result: null };
  });
}

/** The ACCOUNTANT role views finance but never changes prices, stock or inventory. */
function isAccountant(p: AuthenticatedPrincipal): boolean {
  return !p.isSuperAdmin && p.employee.role === "ACCOUNTANT";
}

function actorFor(p: AuthenticatedPrincipal): TransitionActor {
  return {
    name: p.sanitizedEmployee.name,
    // Accepting / cancelling moves stock, so accountants cannot do it.
    canAccept: !isAccountant(p) && (p.isSuperAdmin || p.permissions.has("manage_orders")),
    canDeliver: p.permissions.has("manage_delivery"),
  };
}

const STOCK_MOVEMENT_TYPES = new Set(["in_restock", "out_sale", "return_customer", "adjustment", "damaged"]);

async function handleAuthenticatedAction(
  body: Record<string, unknown>,
  store: BlobStoreLike,
  principal: AuthenticatedPrincipal,
  headers: Record<string, string>,
  now: number
): Promise<Response | null> {
  const json = (status: number, payload: unknown) => new Response(JSON.stringify(payload), { status, headers });
  const cas = store as unknown as CasCapableStore;
  const includeCosts = principal.isSuperAdmin || principal.permissions.has("view_costs_profits");
  const includeLicenseKeys = principal.isSuperAdmin || principal.permissions.has("manage_products");

  const financeResult = await handleFinanceAction(cas, principal, body, now);
  if (financeResult) {
    return financeResult.ok ? json(200, { ok: true, ...financeResult.data }) : json(financeResult.status, financeResult);
  }

  if (
    isAccountant(principal) &&
    (body.action === "adjustStock" ||
      body.action === "productSetDiscontinued" ||
      body.action === "productSetAvailability")
  ) {
    return json(403, { ok: false, error: "Forbidden: accountants cannot modify prices or inventory" });
  }

  const employeeResult = await handleEmployeeAction(cas, principal, body, now);
  if (employeeResult) {
    return employeeResult.ok ? json(200, employeeResult) : json(employeeResult.status, employeeResult);
  }

  if (
    body.action === "orderDelete" ||
    body.action === "recycleBinList" ||
    body.action === "recycleBinRestore" ||
    body.action === "recycleBinPurge"
  ) {
    // Deleting orders and everything about the Recycle Bin is Super Admin only,
    // whatever other order permissions an employee holds.
    if (!principal.isSuperAdmin) {
      return json(403, { ok: false, error: "Forbidden: only a Super Admin can delete orders or manage the Recycle Bin" });
    }
    const orderId = typeof body.orderId === "string" ? body.orderId : "";
    const r =
      body.action === "orderDelete"
        ? await deleteOrderToBin(cas, { orderId, actor: principal.sanitizedEmployee.name, now })
        : body.action === "recycleBinRestore"
        ? await restoreOrderFromBin(cas, { orderId, now })
        : body.action === "recycleBinPurge"
        ? await permanentlyDeleteFromBin(cas, { orderId, now })
        : await listRecycleBin(cas, now);
    if (!r.ok) return json(r.status, r);
    return json(200, {
      ok: true,
      entries: r.entries,
      ...(r.orders ? { orders: sanitizeOrdersForRole(r.orders, { includeCosts, includeLicenseKeys }) } : {}),
      ...(typeof r.purged === "number" ? { purged: r.purged } : {}),
    });
  }

  if (body.action === "categoriesSave") {
    const r = await reconcileAndWriteKey(store, "categories", body.categories, now, principal);
    if (!r.ok) return json(r.status, r);
    const saved = envelopeValue(await store.get("categories", { type: "json", consistency: "strong" }));
    return json(200, { ok: true, categories: saved });
  }

  if (body.action === "productSetDiscontinued") {
    if (!principal.isSuperAdmin && !principal.permissions.has("manage_products")) {
      return json(403, { ok: false, error: "Forbidden: manage_products permission required" });
    }
    const productId = typeof body.productId === "string" ? body.productId : "";
    const discontinued = body.discontinued === true;
    const iso = new Date(now).toISOString();
    const r = await casUpdate<{ ok: true; products: Record<string, unknown>[]; name: string; changed: boolean } | { ok: false }>(
      cas,
      "products",
      (current) => {
        const envelope: Record<string, unknown> =
          current && typeof current === "object" ? { ...(current as Record<string, unknown>) } : {};
        const list = envelopeValue(current);
        const products = Array.isArray(list) ? (list as Record<string, unknown>[]) : [];
        const idx = products.findIndex((p) => p && p.id === productId);
        if (idx < 0) return { write: false, result: { ok: false } };
        const prev = products[idx];
        const name = String(prev.name || productId);
        if ((prev.discontinued === true) === discontinued) {
          return { write: false, result: { ok: true, products, name, changed: false } };
        }
        const next = products.slice();
        next[idx] = discontinued
          ? { ...prev, discontinued: true, discontinuedAt: iso, discontinuedBy: principal.sanitizedEmployee.name, updatedAt: iso }
          : { ...prev, discontinued: false, discontinuedAt: undefined, discontinuedBy: undefined, reactivatedAt: iso, updatedAt: iso };
        return { write: true, value: { ...envelope, updatedAt: now, value: next }, result: { ok: true, products: next, name, changed: true } };
      }
    );
    if (!r.ok) return json(404, { ok: false, error: "Product not found" });
    if (r.changed) {
      await appendActivityLog(cas, now, {
        action: discontinued ? "PRODUCT_DISCONTINUE" : "PRODUCT_REACTIVATE",
        details: `${discontinued ? "Arrêt de commercialisation" : "Réactivation"} du produit ${r.name}`,
        targetRecord: productId,
        principal,
      });
    }
    return json(200, { ok: true, changed: r.changed, products: sanitizeProducts(r.products, { includeCosts, includeLicenseKeys }) });
  }

  // Manual availability: the only thing that makes a product "unavailable" to customers.
  if (body.action === "productSetAvailability") {
    const perms = principal.permissions;
    if (!principal.isSuperAdmin && !perms.has("manage_products") && !perms.has("manage_inventory")) {
      return json(403, { ok: false, error: "Forbidden: manage_products or manage_inventory permission required" });
    }
    if (typeof body.unavailable !== "boolean") return json(400, { ok: false, error: "unavailable must be true or false" });
    const productId = typeof body.productId === "string" ? body.productId : "";
    const unavailable = body.unavailable;
    const iso = new Date(now).toISOString();
    const r = await casUpdate<{ ok: true; products: Record<string, unknown>[]; name: string; changed: boolean } | { ok: false }>(
      cas,
      "products",
      (current) => {
        const envelope: Record<string, unknown> =
          current && typeof current === "object" ? { ...(current as Record<string, unknown>) } : {};
        const list = envelopeValue(current);
        const products = Array.isArray(list) ? (list as Record<string, unknown>[]) : [];
        const idx = products.findIndex((p) => p && p.id === productId);
        if (idx < 0) return { write: false, result: { ok: false } };
        const prev = products[idx];
        const name = String(prev.name || productId);
        if ((prev.unavailable === true) === unavailable) {
          return { write: false, result: { ok: true, products, name, changed: false } };
        }
        const next = products.slice();
        next[idx] = {
          ...prev,
          unavailable,
          availabilityChangedAt: iso,
          availabilityChangedBy: principal.sanitizedEmployee.name,
          updatedAt: iso,
        };
        return { write: true, value: { ...envelope, updatedAt: now, value: next }, result: { ok: true, products: next, name, changed: true } };
      }
    );
    if (!r.ok) return json(404, { ok: false, error: "Product not found" });
    if (r.changed) {
      await appendActivityLog(cas, now, {
        action: "PRODUCT_UPDATE",
        details: `Produit ${r.name} marqué ${unavailable ? "indisponible" : "disponible"}`,
        targetRecord: productId,
        principal,
      });
    }
    return json(200, { ok: true, changed: r.changed, products: sanitizeProducts(r.products, { includeCosts, includeLicenseKeys }) });
  }

  if (body.action === "orderStatus") {
    const r = await transitionOrderStatus(cas, {
      orderId: typeof body.orderId === "string" ? body.orderId : "",
      target: typeof body.status === "string" ? body.status : "",
      note: typeof body.note === "string" ? body.note : undefined,
      actor: actorFor(principal),
      allowShortage: body.allowShortage === true,
      now,
    });
    if (!r.ok) return json(r.status, r);
    return json(200, {
      ok: true,
      order: (sanitizeOrdersForRole([r.order], { includeCosts, includeLicenseKeys }) as unknown[])[0],
      orders: sanitizeOrdersForRole(r.orders, { includeCosts, includeLicenseKeys }),
      ...(r.products ? { products: sanitizeProducts(r.products, { includeCosts, includeLicenseKeys }) } : {}),
    });
  }

  if (body.action === "adjustStock") {
    const perms = principal.permissions;
    if (!principal.isSuperAdmin && !perms.has("manage_inventory") && !perms.has("manage_products")) {
      return json(403, { ok: false, error: "Forbidden: inventory permission required" });
    }
    const productId = typeof body.productId === "string" ? body.productId : "";
    const change = Number(body.quantityChange);
    const type = typeof body.type === "string" && STOCK_MOVEMENT_TYPES.has(body.type) ? body.type : "adjustment";
    const opId = typeof body.opId === "string" && /^[A-Za-z0-9_-]{8,128}$/.test(body.opId) ? body.opId : "";
    if (!productId || !Number.isInteger(change) || change === 0 || Math.abs(change) > 100000 || !opId) {
      return json(400, { ok: false, error: "Invalid stock adjustment" });
    }
    const r = await adjustStock(cas, {
      opId,
      productId,
      quantityChange: change,
      type,
      reason: typeof body.reason === "string" ? body.reason.slice(0, 300) : "Ajustement manuel",
      performedBy: principal.sanitizedEmployee.name,
      now,
    });
    if (!r.ok) return json(409, { ok: false, error: "Stock adjustment refused" });
    return json(200, {
      ok: true,
      applied: r.applied,
      products: sanitizeProducts(r.products, { includeCosts, includeLicenseKeys }),
    });
  }
  return null;
}

type PlaceOrderOutcome =
  | { kind: "created"; order: Record<string, unknown>; orders: Record<string, unknown>[] }
  | { kind: "duplicate"; order: Record<string, unknown>; orders: Record<string, unknown>[] }
  | { kind: "rejected"; status: number; payload: Record<string, unknown> };

async function handlePlaceOrder(
  req: Request,
  body: Record<string, unknown>,
  store: BlobStoreLike,
  headers: Record<string, string>,
  now: number,
  env: StoreEnvironment,
  limiter: { ip: string; store: BlobStoreLike | null; disabled?: boolean }
): Promise<Response> {
  const input =
    body.order && typeof body.order === "object" ? (body.order as Record<string, unknown>) : null;
  if (!input) {
    return new Response(JSON.stringify({ ok: false, code: "INVALID_ORDER", error: "Missing order" }), {
      status: 400,
      headers,
    });
  }
  const idempotencyKey = normalizeIdempotencyKey(body.idempotencyKey);

  const auth = await authenticateRequest(req, store, { now, env });
  const principal = auth.authenticated ? auth.principal : null;
  const createdBy = principal ? principal.sanitizedEmployee.name : "Client Web (Checkout)";

  // Public checkout only: block automated and repeated fake orders.
  const limitPhone = normalizeAlgerianPhone(input.customerPhone);
  const limitStore = limiter.store as unknown as LimitStoreLike | null;
  if (!principal && !limiter.disabled) {
    if (isHoneypotFilled(body) || isHoneypotFilled(input)) {
      return new Response(JSON.stringify({ ok: false, code: "INVALID_ORDER", error: "Invalid order" }), {
        status: 400,
        headers,
      });
    }
    const limit = await checkOrderLimits(limitStore, limiter.ip, limitPhone, now);
    if (!limit.allowed) {
      // A retry of an order that already went through is still answered normally.
      let isRetryOfExisting = false;
      if (idempotencyKey) {
        const existing = listValue<Record<string, unknown>>(
          await store.get("orders", { type: "json", consistency: "strong" })
        );
        isRetryOfExisting = Boolean(existing?.some((o) => o && o.idempotencyKey === idempotencyKey));
      }
      if (!isRetryOfExisting) {
        return new Response(
          JSON.stringify({
            ok: false,
            code: "ORDER_RATE_LIMITED",
            retryAfterSeconds: limit.retryAfterSeconds,
            error: "Too many orders. Please try again later or contact the shop.",
          }),
          { status: 429, headers: { ...headers, "Retry-After": String(limit.retryAfterSeconds) } }
        );
      }
    }
  }

  // Trusted catalogue data. A store that has never saved a key falls back to the
  // same built-in defaults the storefront shows (only ever true on empty previews).
  const [productsRaw, companiesRaw, wilayasRaw] = await Promise.all([
    store.get("products", { type: "json", consistency: "strong" }),
    store.get("deliveryCompanies", { type: "json", consistency: "strong" }),
    store.get("wilayas", { type: "json", consistency: "strong" }),
  ]);
  const products =
    listValue<ProductRecord>(productsRaw) ?? (INITIAL_PRODUCTS as unknown as ProductRecord[]);
  const companies =
    listValue<DeliveryCompanyRecord>(companiesRaw) ??
    (INITIAL_DELIVERY_COMPANIES as unknown as DeliveryCompanyRecord[]);
  const wilayas = withOfficialWilayas(listValue<WilayaRecord>(wilayasRaw)) as unknown as WilayaRecord[];

  const outcome = await casUpdate<PlaceOrderOutcome>(
    store as unknown as CasCapableStore,
    "orders",
    (current) => {
      const list = listValue<Record<string, unknown>>(current) || [];
      if (idempotencyKey) {
        const dup = list.find((o) => o && o.idempotencyKey === idempotencyKey);
        if (dup) return { write: false, result: { kind: "duplicate", order: dup, orders: list } };
      }
      const built = buildServerOrder({
        input,
        products,
        companies,
        wilayas,
        existingIds: new Set(list.map((o) => String(o?.id || "").toUpperCase())),
        now,
        createdBy,
        idempotencyKey: idempotencyKey || undefined,
      });
      if (!built.ok) {
        return {
          write: false,
          result: {
            kind: "rejected",
            status: built.status,
            payload: {
              ok: false,
              code: built.code,
              error: built.error,
              ...(built.priceChanges ? { priceChanges: built.priceChanges } : {}),
              ...(built.quote ? { quote: built.quote } : {}),
            },
          },
        };
      }
      // New orders wait for review: stock is deducted only on acceptance.
      built.order.stockDeduction = { status: "pending", cycle: 0 };
      // Insert only: the new order is prepended; existing orders are untouched.
      const next = [built.order, ...list];
      return {
        write: true,
        value: { updatedAt: now, value: next },
        result: { kind: "created", order: built.order, orders: next },
      };
    }
  );

  if (outcome.kind === "rejected") {
    return new Response(JSON.stringify(outcome.payload), { status: outcome.status, headers });
  }
  if (outcome.kind === "created" && !principal && !limiter.disabled) {
    await recordOrderPlaced(limitStore, limiter.ip, limitPhone, now);
  }

  // Stock is never deducted at submission: the order waits for review. Staff with
  // manage_orders may ask to accept it immediately ("Create and Accept").
  let acceptance: Record<string, unknown> | null = null;
  let finalOrder = outcome.order;
  let finalOrders = outcome.orders;
  if (outcome.kind === "created" && body.acceptNow === true && principal && actorFor(principal).canAccept) {
    const accepted = await transitionOrderStatus(store as unknown as CasCapableStore, {
      orderId: String(outcome.order.id),
      target: "confirmed",
      actor: actorFor(principal),
      now,
    });
    if (accepted.ok) {
      finalOrder = accepted.order;
      finalOrders = accepted.orders;
      acceptance = { accepted: true };
    } else {
      acceptance = { accepted: false, code: accepted.code, error: accepted.error, shortages: accepted.shortages || [] };
    }
  }

  const canReadAllOrders = Boolean(
    principal && (principal.isSuperAdmin || principal.permissions.has("manage_orders"))
  );
  const includeCosts = Boolean(
    principal && (principal.isSuperAdmin || principal.permissions.has("view_costs_profits"))
  );
  const includeLicenseKeys = Boolean(
    principal && (principal.isSuperAdmin || principal.permissions.has("manage_products"))
  );
  const orderForCaller = canReadAllOrders
    ? (sanitizeOrdersForRole([finalOrder], { includeCosts, includeLicenseKeys }) as unknown[])[0]
    : publicOrderView(finalOrder);

  return new Response(
    JSON.stringify({
      ok: true,
      key: "orders",
      duplicate: outcome.kind === "duplicate",
      updatedAt: now,
      order: orderForCaller,
      orders: canReadAllOrders
        ? sanitizeOrdersForRole(finalOrders, { includeCosts, includeLicenseKeys })
        : [orderForCaller],
      ...(acceptance ? { acceptance } : {}),
    }),
    { status: outcome.kind === "created" ? 201 : 200, headers }
  );
}

export interface StoreDataHandlerDeps {
  store?: BlobStoreLike;
  rateLimitStore?: BlobStoreLike | null;
  now?: () => number;
  /** Tests that place many orders turn the public order limits off. */
  disableOrderLimits?: boolean;
}

function resolveScopedRateLimitStore(
  deps: StoreDataHandlerDeps | undefined,
  env: StoreEnvironment
): BlobStoreLike | null {
  if (deps?.rateLimitStore !== undefined) return deps.rateLimitStore;
  try {
    return getStore({ name: scopedStoreName(RATE_LIMIT_STORE_NAME, env), consistency: "strong" });
  } catch {
    return null;
  }
}

export function createStoreDataHandler(deps?: StoreDataHandlerDeps) {
  return async (req: Request, context?: Context): Promise<Response> => {
    // Stage 0 isolation: only the production deploy context may touch the
    // production stores; every other context uses "-preview" stores (fail closed).
    const env: StoreEnvironment = resolveStoreEnvironment(context);
    const cors = evaluateCors(req, "GET, POST, PUT, OPTIONS", env);
    if (!cors.allowed) {
      return new Response(JSON.stringify({ ok: false, error: "Forbidden origin" }), {
        status: 403,
        headers: { ...cors.headers, "Content-Type": "application/json" },
      });
    }

    if (req.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: cors.headers });
    }

    const headers: Record<string, string> = {
      ...cors.headers,
      "Content-Type": "application/json",
      "Cache-Control": "no-store, no-cache, must-revalidate",
    };

    const getNow = deps?.now ?? Date.now;

    try {
      const store: BlobStoreLike =
        deps?.store ?? getStore({ name: scopedStoreName(STORE_NAME, env), consistency: "strong" });
      const rateLimitStore = resolveScopedRateLimitStore(deps, env);

      if (req.method === "GET") {
        const reqUrl = new URL(req.url);
        const trackCode = (reqUrl.searchParams.get("trackOrder") || "").trim().toUpperCase();
        if (trackCode) {
          const phoneParam = reqUrl.searchParams.get("phone") || "";
          const allOrders = unwrapBlobEnvelope(
            await store.get("orders", { type: "json", consistency: "strong" })
          );
          const match = findTrackedOrder(allOrders, trackCode, phoneParam);
          const safeOrder = match ? publicTrackingView(match) : null;
          return new Response(JSON.stringify({ ok: true, order: safeOrder }), {
            status: 200,
            headers,
          });
        }

        const authResult = await authenticateRequest(req, store, { now: getNow(), env });
        const authorized = authResult.authenticated;
        const principal = authResult.authenticated ? authResult.principal : null;

        // Only for the real "-preview" store of a deploy preview, never in tests or production.
        if (!deps?.store) await seedPreviewCatalogue(store as never, env);

        const readableKeys = ALLOWED_KEYS.filter((k) =>
          principal ? canPrincipalReadKey(k, principal) : PUBLIC_READ_KEYS.has(k)
        );

        const entries = await Promise.all(
          readableKeys.map(async (k) => {
            const raw = await store.get(k, { type: "json", consistency: "strong" });
            return [k, raw] as const;
          })
        );

        const includeCosts = Boolean(
          principal && (principal.isSuperAdmin || principal.permissions.has("view_costs_profits"))
        );
        const includeLicenseKeys = Boolean(
          principal && (principal.isSuperAdmin || principal.permissions.has("manage_products"))
        );

        const data: Record<string, TimestampedEnvelope> = {};
        for (const [k, raw] of entries) {
          if (raw === null || raw === undefined) continue;
          const envelope: TimestampedEnvelope =
            typeof raw === "object" &&
            "updatedAt" in (raw as Record<string, unknown>) &&
            "value" in (raw as Record<string, unknown>)
              ? (raw as TimestampedEnvelope)
              : { updatedAt: 1, value: raw };

          if (k === "products") {
            data[k] = {
              updatedAt: envelope.updatedAt,
              value: sanitizeProducts(normalizeProductList(envelope.value), {
                includeCosts,
                includeLicenseKeys,
                includeStock: principal !== null,
              }),
            };
          } else if (k === "employees" && principal) {
            const rawEmps = Array.isArray(envelope.value)
              ? (envelope.value as ServerEmployeeRecord[])
              : [];
            data[k] = {
              updatedAt: envelope.updatedAt,
              value: sanitizeEmployeesForRole(rawEmps, principal),
            };
          } else if (k === "orders" && principal) {
            data[k] = {
              updatedAt: envelope.updatedAt,
              value: sanitizeOrdersForRole(envelope.value, { includeCosts, includeLicenseKeys }),
            };
          } else {
            data[k] = envelope;
          }
        }

        return new Response(
          JSON.stringify({
            ok: true,
            authorized,
            ...( !authorized && authResult.reason !== "NO_TOKEN"
              ? { authError: authResult.reason }
              : {} ),
            ...( principal
              ? {
                  employee: principal.sanitizedEmployee,
                  sessionExpiresAt: principal.tokenExpiresAt,
                }
              : {} ),
            data,
          }),
          { status: 200, headers }
        );
      }

      if (req.method === "POST" || req.method === "PUT") {
        const body = (await req.json()) as Record<string, unknown>;

        // Rate-limited Login / Session Token Issuance endpoint
        if (body && (body.action === "login" || body.action === "verifyKey")) {
          if (!getSessionSecret()) {
            return new Response(
              JSON.stringify({
                ok: false,
                code: "MISSING_SECRET",
                error: "Server authentication secret (ADMIN_SESSION_SECRET) is not configured",
              }),
              { status: 503, headers }
            );
          }

          const clientIp = extractClientIp(req, context);
          const now = getNow();
          const rlCheck = await checkAuthRateLimit(clientIp, {
            now,
            rateLimitStore,
          });
          if (!rlCheck.allowed) {
            return new Response(
              JSON.stringify({
                ok: false,
                code: "RATE_LIMITED",
                retryAfterSeconds: rlCheck.retryAfterSeconds,
                error: "Too many failed authentication attempts. Please try again later.",
              }),
              {
                status: 429,
                headers: { ...headers, "Retry-After": String(rlCheck.retryAfterSeconds) },
              }
            );
          }

          const submittedPasscode =
            typeof body.passcode === "string"
              ? body.passcode.trim()
              : (req.headers.get("x-store-key") || "").trim();

          if (!submittedPasscode) {
            const fail = await recordAuthFailure(clientIp, {
              now,
              rateLimitStore,
            });
            if (fail.locked && fail.retryAfterSeconds) {
              return new Response(
                JSON.stringify({
                  ok: false,
                  code: "RATE_LIMITED",
                  retryAfterSeconds: fail.retryAfterSeconds,
                  error: "Too many failed authentication attempts. Please try again later.",
                }),
                {
                  status: 429,
                  headers: { ...headers, "Retry-After": String(fail.retryAfterSeconds) },
                }
              );
            }
            return new Response(
              JSON.stringify({ ok: false, error: "Invalid passcode" }),
              { status: 401, headers }
            );
          }

          const employees = await readServerEmployees(store);
          let matchedEmp: ServerEmployeeRecord | null = null;
          let isBootstrap = false;

          if (employees.length === 0) {
            if (verifyBootstrapPasscode(submittedPasscode)) {
              isBootstrap = true;
              matchedEmp = {
                id: "emp-bootstrap-admin",
                name: "Bootstrap Super Admin",
                email: "admin@toplaptop-dz.com",
                role: "SUPER_ADMIN",
                isActive: true,
                customPermissions: [],
                createdAt: new Date(now).toISOString(),
              };
            }
          } else {
            matchedEmp =
              employees.find((emp) => verifyEmployeePasscode(submittedPasscode, emp)) || null;
          }

          if (!matchedEmp) {
            const fail = await recordAuthFailure(clientIp, {
              now,
              rateLimitStore,
            });
            if (fail.locked && fail.retryAfterSeconds) {
              return new Response(
                JSON.stringify({
                  ok: false,
                  code: "RATE_LIMITED",
                  retryAfterSeconds: fail.retryAfterSeconds,
                  error: "Too many failed authentication attempts. Please try again later.",
                }),
                {
                  status: 429,
                  headers: { ...headers, "Retry-After": String(fail.retryAfterSeconds) },
                }
              );
            }
            return new Response(
              JSON.stringify({ ok: false, error: "Invalid passcode or inactive employee account" }),
              { status: 401, headers }
            );
          }

          await clearAuthRateLimit(clientIp, { rateLimitStore });
          const { token, expiresAt } = issueSessionToken(matchedEmp, { now, isBootstrap, env });
          const sanitizedSelf = sanitizeEmployeeForClient(matchedEmp);
          const principal: AuthenticatedPrincipal = {
            employee: matchedEmp,
            sanitizedEmployee: sanitizedSelf,
            isSuperAdmin: matchedEmp.role === "SUPER_ADMIN",
            isBootstrap,
            permissions: new Set(sanitizedSelf.customPermissions),
            tokenExpiresAt: expiresAt,
          };

          return new Response(
            JSON.stringify({
              ok: true,
              token,
              expiresAt,
              employee: sanitizedSelf,
              employees: isBootstrap
                ? [sanitizedSelf]
                : sanitizeEmployeesForRole(employees, principal),
            }),
            { status: 200, headers }
          );
        }

        // Order creation (public checkout and staff). Insert-only, idempotent,
        // priced and numbered by the server. "appendOrder" is the legacy name
        // still sent by cached older clients; it gets the same treatment.
        if (body && (body.action === "placeOrder" || body.action === "appendOrder")) {
          return await handlePlaceOrder(req, body, store, headers, getNow(), env, {
            ip: extractClientIp(req, context),
            store: rateLimitStore,
            disabled: deps?.disableOrderLimits === true,
          });
        }

        // Every other write requires a valid, unexpired Bearer session token
        const authResult = await authenticateRequest(req, store, { now: getNow(), env });
        if (!authResult.authenticated) {
          return new Response(
            JSON.stringify({
              ok: false,
              code: authResult.reason,
              error:
                authResult.reason === "SESSION_EXPIRED"
                  ? "Session expired. Please sign in again."
                  : "Unauthorized: valid session token required",
            }),
            { status: 401, headers }
          );
        }
        const principal = authResult.principal;

        if (body && typeof body.action === "string") {
          const actionResponse = await handleAuthenticatedAction(body, store, principal, headers, getNow());
          if (actionResponse) return actionResponse;
        }

        if (body && typeof body.key === "string" && isAllowedKey(body.key)) {
          const updatedAt = typeof body.updatedAt === "number" ? body.updatedAt : getNow();
          const check = await reconcileAndWriteKey(store, body.key, body.value, updatedAt, principal);
          if (!check.ok) {
            return new Response(JSON.stringify({ ok: false, error: check.error }), {
              status: check.status,
              headers,
            });
          }
          return new Response(
            JSON.stringify({
              ok: true,
              key: body.key,
              updatedAt,
            }),
            { status: 200, headers }
          );
        }

        if (body && body.batch && typeof body.batch === "object") {
          const now = getNow();
          for (const [k, item] of Object.entries(body.batch as Record<string, unknown>)) {
            if (!isAllowedKey(k) || item === undefined || item === null) continue;
            const isEnvelope =
              typeof item === "object" &&
              "updatedAt" in (item as Record<string, unknown>) &&
              "value" in (item as Record<string, unknown>);
            const rawEnvelope: TimestampedEnvelope = isEnvelope
              ? (item as TimestampedEnvelope)
              : { updatedAt: now, value: item };
            const keyUpdatedAt =
              k === "orders" ? Math.max(rawEnvelope.updatedAt || now, now) : rawEnvelope.updatedAt || now;
            const check = await reconcileAndWriteKey(store, k, rawEnvelope.value, keyUpdatedAt, principal);
            if (!check.ok) {
              return new Response(JSON.stringify({ ok: false, error: check.error }), {
                status: check.status,
                headers,
              });
            }
          }

          return new Response(
            JSON.stringify({
              ok: true,
              updatedAt: now,
            }),
            { status: 200, headers }
          );
        }

        return new Response(
          JSON.stringify({ ok: false, error: "Invalid request payload" }),
          { status: 400, headers }
        );
      }

      return new Response(
        JSON.stringify({ ok: false, error: "Method not allowed" }),
        { status: 405, headers }
      );
    } catch (error) {
      if (error instanceof CasConflictError) {
        return new Response(JSON.stringify({ ok: false, code: "CONFLICT", error: error.message }), {
          status: 409,
          headers,
        });
      }
      console.error("Netlify Blobs store-data error:", error);
      return new Response(
        JSON.stringify({
          ok: false,
          error: error instanceof Error ? error.message : "Internal storage error",
        }),
        { status: 500, headers }
      );
    }
  };
}

export default createStoreDataHandler();
