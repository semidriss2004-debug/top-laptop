// ============================================================================
// PRODUCT STATUS NORMALIZATION (Stage 3 — zero stock is orderable)
// ----------------------------------------------------------------------------
// "out_of_stock" no longer blocks anything: a product with no stock stays
// orderable. Stored products still carrying the legacy status are converted to
// "available" (stock unchanged) and marked with `statusMigratedFrom`, so the
// conversion is visible and reversible.
// ============================================================================

export const LEGACY_OUT_OF_STOCK = "out_of_stock";

export function normalizeProductStatus<T extends Record<string, unknown>>(p: T, nowIso?: string): T {
  if (!p || typeof p !== "object" || p.status !== LEGACY_OUT_OF_STOCK) return p;
  return {
    ...p,
    status: "available",
    statusMigratedFrom: LEGACY_OUT_OF_STOCK,
    ...(nowIso ? { statusMigratedAt: nowIso } : {}),
  };
}

export function normalizeProductList(list: unknown, nowIso?: string): unknown {
  if (!Array.isArray(list)) return list;
  return list.map((p) => normalizeProductStatus(p as Record<string, unknown>, nowIso));
}

/** Products converted from the legacy out_of_stock status (for reporting). */
export function migratedProducts(list: unknown): Array<{ id: string; sku: string; name: string; stock: number }> {
  if (!Array.isArray(list)) return [];
  return (list as Record<string, unknown>[])
    .filter((p) => p && (p.status === LEGACY_OUT_OF_STOCK || p.statusMigratedFrom === LEGACY_OUT_OF_STOCK))
    .map((p) => ({ id: String(p.id), sku: String(p.sku || ""), name: String(p.name || ""), stock: Number(p.stock) || 0 }));
}
