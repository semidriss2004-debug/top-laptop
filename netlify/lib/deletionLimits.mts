// ============================================================================
// DAILY DELETION LIMIT
// ----------------------------------------------------------------------------
// Records are deleted one at a time. So that a loop of single deletions cannot
// empty the catalogue or the customer directory either, each employee other than
// a Super Admin may delete at most MAX_DELETIONS_PER_DAY records of a kind in 24
// hours. The slot is taken before the deletion, so parallel requests count too.
// ============================================================================

import { casUpdate, envelopeValue, type CasCapableStore } from "./cas.mts";
import { refuse, type Refusal } from "./records.mts";
import type { AuthenticatedPrincipal } from "./security.mts";

export const DELETION_LEDGER_KEY = "deletionLedger";
export const MAX_DELETIONS_PER_DAY = 10;
const DAY_MS = 24 * 60 * 60 * 1000;

export async function reserveDeletion(
  store: CasCapableStore,
  principal: AuthenticatedPrincipal,
  kind: "product" | "customer" | "deliveryCompany",
  now: number
): Promise<{ ok: true } | Refusal> {
  if (principal.isSuperAdmin) return { ok: true };
  const slot = `${kind}:${principal.employee.id}`;
  return casUpdate<{ ok: true } | Refusal>(store, DELETION_LEDGER_KEY, (current) => {
    const raw = envelopeValue(current);
    const ledger: Record<string, number[]> = {};
    for (const [k, times] of Object.entries(raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {})) {
      const recent = Array.isArray(times) ? times.filter((t) => typeof t === "number" && now - t < DAY_MS) : [];
      if (recent.length > 0) ledger[k] = recent;
    }
    const mine = ledger[slot] ?? [];
    if (mine.length >= MAX_DELETIONS_PER_DAY) {
      return {
        write: false,
        result: refuse(429, `Deletion limit reached (${MAX_DELETIONS_PER_DAY} per day). Ask a Super Admin.`, "DELETION_LIMIT"),
      };
    }
    ledger[slot] = [...mine, now];
    return { write: true, value: { updatedAt: now, value: ledger }, result: { ok: true } };
  });
}
