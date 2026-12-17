/**
 * Fields that only the Super Admin may change.
 *
 * Legal and bank identifiers printed on invoices (RC, NIF, NIS, AI, bank, RIB)
 * and the RC / NIF shown in the store footer. Any other employee who saves
 * these settings keeps the values already stored on the server: whatever the
 * client sends for these fields is replaced by the stored copy, so a cashier,
 * delivery manager, sales agent, accountant or manager can never redirect
 * payments or change the tax identity of the shop.
 */

export const SUPER_ADMIN_ONLY_DOCUMENT_FIELDS = [
  "rc",
  "nif",
  "nis",
  "ai",
  "bankName",
  "rib",
] as const;

export const SUPER_ADMIN_ONLY_STORE_SETTINGS_FIELDS = [
  "tradeRegisterRC",
  "taxNumberNIF",
] as const;

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/**
 * Returns the value to store. For the Super Admin the incoming value is kept
 * as is. For anyone else, each protected field is set to the stored value
 * (or to an empty string when nothing is stored yet), whatever was sent.
 */
export function keepSuperAdminOnlyFields(
  existing: unknown,
  incoming: unknown,
  fields: readonly string[],
  isSuperAdmin: boolean
): unknown {
  if (isSuperAdmin || !isPlainObject(incoming)) return incoming;
  const stored = isPlainObject(existing) ? existing : {};
  const result: Record<string, unknown> = { ...incoming };
  for (const field of fields) {
    const storedValue = stored[field];
    result[field] = typeof storedValue === "string" ? storedValue : "";
  }
  return result;
}
