import { casUpdate, envelopeValue, type CasCapableStore } from "./cas.mts";
import type { AuthenticatedPrincipal } from "./security.mts";

/** Appends one entry, written by the server, to the audit trail. */
export async function appendActivityLog(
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
