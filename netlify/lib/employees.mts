// ============================================================================
// EMPLOYEE MANAGEMENT ACTIONS (Stage 5)
// ----------------------------------------------------------------------------
// - Only a Super Admin can create, edit (name, email, role, permissions,
//   passcode) or delete employees.
// - Holders of manage_employees may only view the staff list and deactivate /
//   reactivate accounts that are not Super Admin (and not their own).
// - Every action reads and writes a single record with a conditional write, so
//   a stale client list can never undo someone else's change.
// ============================================================================

import { randomBytes } from "node:crypto";
import { casUpdate, envelopeValue, type CasCapableStore } from "./cas.mts";
import {
  hashPasscode,
  newPasscodeProblem,
  sanitizeEmployeesForRole,
  type AuthenticatedPrincipal,
  type ServerEmployeeRecord,
} from "./security.mts";
import { expectedRevOf, revOf, staleRecord, type Refusal } from "./records.mts";

export const EMPLOYEE_ROLES = new Set([
  "SUPER_ADMIN",
  "MANAGER",
  "PRODUCT_MANAGER",
  "SALES_AGENT",
  "ACCOUNTANT",
  "DELIVERY_MANAGER",
  "CASHIER",
]);

export const EMPLOYEE_PERMISSIONS = new Set([
  "manage_products",
  "view_costs_profits",
  "manage_orders",
  "manage_delivery",
  "manage_employees",
  "view_analytics",
  "manage_inventory",
  "manage_backups",
  "manage_settings",
  "view_documents",
  "issue_bl",
  "issue_proforma",
  "issue_facture",
  "issue_receipt",
  "cancel_documents",
  "manage_document_settings",
  "manage_customers",
  "view_finance",
  "record_expenses",
  "record_salaries",
]);

export type EmployeeActionResult =
  | { ok: true; employees: ReturnType<typeof sanitizeEmployeesForRole>; employeeId: string }
  | Refusal;

type Rec = Record<string, unknown>;

const fail = (status: number, error: string): EmployeeActionResult => ({ ok: false, status, error });

function cleanText(v: unknown, max: number): string {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

function cleanPermissions(v: unknown): string[] | null {
  if (!Array.isArray(v)) return null;
  const out: string[] = [];
  for (const p of v) {
    if (typeof p !== "string" || !EMPLOYEE_PERMISSIONS.has(p)) return null;
    if (!out.includes(p)) out.push(p);
  }
  return out;
}

function activeSuperAdmins(list: ServerEmployeeRecord[]): number {
  return list.filter((e) => e.role === "SUPER_ADMIN" && e.isActive !== false).length;
}

async function mutateEmployees(
  store: CasCapableStore,
  principal: AuthenticatedPrincipal,
  now: number,
  mutate: (list: ServerEmployeeRecord[]) => { list: ServerEmployeeRecord[]; employeeId: string } | { error: EmployeeActionResult }
): Promise<EmployeeActionResult> {
  return casUpdate<EmployeeActionResult>(store, "employees", (current) => {
    const raw = envelopeValue(current);
    const list = (Array.isArray(raw) ? raw : []).filter(
      (e): e is ServerEmployeeRecord => Boolean(e && typeof e === "object" && typeof (e as Rec).id === "string")
    );
    const res = mutate(list);
    if ("error" in res) return { write: false, result: res.error };
    if (activeSuperAdmins(res.list) === 0) {
      return { write: false, result: fail(400, "At least one active SUPER_ADMIN account must remain enabled") };
    }
    return {
      write: true,
      value: { updatedAt: now, value: res.list },
      result: { ok: true, employees: sanitizeEmployeesForRole(res.list, principal), employeeId: res.employeeId },
    };
  });
}

export async function handleEmployeeAction(
  store: CasCapableStore,
  principal: AuthenticatedPrincipal,
  body: Rec,
  now: number
): Promise<EmployeeActionResult | null> {
  const action = body.action;
  const iso = new Date(now).toISOString();
  const selfId = principal.employee.id;

  if (action === "employeeCreate") {
    if (!principal.isSuperAdmin) return fail(403, "Forbidden: only a Super Admin can create employees");
    const input = (body.employee && typeof body.employee === "object" ? body.employee : {}) as Rec;
    const name = cleanText(input.name, 120);
    const email = cleanText(input.email, 160);
    const role = cleanText(input.role, 40);
    const passcode = typeof input.passcode === "string" ? input.passcode.trim() : "";
    const perms = cleanPermissions(input.customPermissions ?? []);
    if (!name || !email || !EMPLOYEE_ROLES.has(role)) return fail(400, "Name, email and a valid role are required");
    if (!perms) return fail(400, "Unknown permission");
    if (!passcode) return fail(400, "Passcode is required when creating a new employee");
    const id = "emp-" + randomBytes(6).toString("hex");
    const record: ServerEmployeeRecord = {
      id,
      name,
      email,
      role,
      isActive: true,
      customPermissions: perms,
      passcodeHash: hashPasscode(passcode),
      createdAt: iso,
    };
    return mutateEmployees(store, principal, now, (list) => {
      if (list.some((e) => e.email.toLowerCase() === email.toLowerCase())) {
        return { error: fail(409, "An employee with this email already exists") };
      }
      const problem = newPasscodeProblem(passcode, list);
      if (problem) return { error: fail(400, problem) };
      return { list: [...list, record], employeeId: id };
    });
  }

  if (action === "employeeUpdate") {
    if (!principal.isSuperAdmin) {
      return fail(403, "Forbidden: only a Super Admin can change roles, permissions or passcodes");
    }
    const id = cleanText(body.id, 80);
    const changes = (body.changes && typeof body.changes === "object" ? body.changes : {}) as Rec;
    return mutateEmployees(store, principal, now, (list) => {
      const idx = list.findIndex((e) => e.id === id);
      if (idx < 0) return { error: fail(404, "Employee not found") };
      if (body.expectedRev !== undefined && expectedRevOf(body) !== revOf(list[idx])) return { error: staleRecord(id) };
      const next: ServerEmployeeRecord = { ...list[idx], rev: revOf(list[idx]) + 1 };
      if ("name" in changes) {
        const v = cleanText(changes.name, 120);
        if (!v) return { error: fail(400, "Name is required") };
        next.name = v;
      }
      if ("email" in changes) {
        const v = cleanText(changes.email, 160);
        if (!v) return { error: fail(400, "Email is required") };
        if (list.some((e, i) => i !== idx && e.email.toLowerCase() === v.toLowerCase())) {
          return { error: fail(409, "An employee with this email already exists") };
        }
        next.email = v;
      }
      if ("role" in changes) {
        const v = cleanText(changes.role, 40);
        if (!EMPLOYEE_ROLES.has(v)) return { error: fail(400, "Invalid role") };
        next.role = v;
      }
      if ("customPermissions" in changes) {
        const v = cleanPermissions(changes.customPermissions);
        if (!v) return { error: fail(400, "Unknown permission") };
        next.customPermissions = v;
      }
      if (typeof changes.passcode === "string" && changes.passcode.trim()) {
        const pc = changes.passcode.trim();
        const problem = newPasscodeProblem(pc, list.filter((_e, i) => i !== idx));
        if (problem) return { error: fail(400, problem) };
        next.passcodeHash = hashPasscode(pc);
        delete next.passcode; // drop any legacy plaintext credential
      }
      const out = list.slice();
      out[idx] = next;
      return { list: out, employeeId: id };
    });
  }

  if (action === "employeeSetActive") {
    const id = cleanText(body.id, 80);
    const isActive = body.isActive === true;
    const canManage = principal.isSuperAdmin || principal.permissions.has("manage_employees");
    if (!canManage) return fail(403, "Forbidden: manage_employees permission required");
    return mutateEmployees(store, principal, now, (list) => {
      const idx = list.findIndex((e) => e.id === id);
      if (idx < 0) return { error: fail(404, "Employee not found") };
      const target = list[idx];
      if (!principal.isSuperAdmin) {
        if (target.role === "SUPER_ADMIN") {
          return { error: fail(403, "Forbidden: only a Super Admin can change a Super Admin account") };
        }
        if (target.id === selfId) return { error: fail(403, "Forbidden: you cannot change your own account") };
      }
      const out = list.slice();
      out[idx] = { ...target, isActive, rev: revOf(target) + 1 };
      return { list: out, employeeId: id };
    });
  }

  if (action === "employeeDelete") {
    if (!principal.isSuperAdmin) return fail(403, "Forbidden: only a Super Admin can delete employees");
    const id = cleanText(body.id, 80);
    if (id === selfId) return fail(400, "You cannot delete your own account");
    return mutateEmployees(store, principal, now, (list) => {
      if (!list.some((e) => e.id === id)) return { error: fail(404, "Employee not found") };
      return { list: list.filter((e) => e.id !== id), employeeId: id };
    });
  }

  return null;
}
