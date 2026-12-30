// Removes private product fields (purchase cost, profit, licence keys, stock count)
// before product data leaves the server.

import { MAX_CART_QUANTITY, isLimitedStock } from "../../src/utils/stockAvailability.ts";

export function sanitizeProducts(
  products: unknown,
  opts: { includeCosts: boolean; includeLicenseKeys: boolean; includeStock?: boolean }
): unknown {
  if (!Array.isArray(products)) return products;
  return products.map((p: Record<string, unknown>) => {
    if (!p || typeof p !== "object") return p;
    const clone: Record<string, unknown> = { ...p };
    if (!opts.includeCosts) {
      delete clone.purchasePriceDZD;
      delete clone.profitDZD;
      delete clone.profitMarginPercent;
    }
    if (opts.includeStock === false) {
      // Visitors only learn whether the quantity is very limited, never the count.
      clone.limitedStock = isLimitedStock(p);
      clone.stock = MAX_CART_QUANTITY;
      delete clone.minStockAlert;
    }
    if (!opts.includeLicenseKeys) {
      const dd = clone.digitalDetails as Record<string, unknown> | undefined;
      if (dd && typeof dd === "object" && "licenseKeys" in dd) {
        const { licenseKeys: _lk, ...ddRest } = dd;
        clone.digitalDetails = ddRest;
      }
    }
    return clone;
  });
}
