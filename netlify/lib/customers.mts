// Customer directory rules shared by the /customers API and the generic store API.
import { asRecords, type Rec } from "./records.mts";
import type { AuthenticatedPrincipal } from "./security.mts";

const ALLOWED_TYPES = new Set(["shop", "company", "institution"]);

export function validateCustomer(body: Record<string, unknown>): string[] {
  const errors: string[] = [];
  if (!body.companyName || typeof body.companyName !== "string" || !body.companyName.trim()) {
    errors.push("Company / Store Name is required.");
  }
  if (!body.contactPerson || typeof body.contactPerson !== "string" || !body.contactPerson.trim()) {
    errors.push("Contact Person is required.");
  }
  if (typeof body.clientType !== "string" || !ALLOWED_TYPES.has(body.clientType)) {
    errors.push("Invalid clientType.");
  }
  if (!body.phone || typeof body.phone !== "string" || !body.phone.trim()) {
    errors.push("Phone number is required.");
  }
  if (body.email && typeof body.email === "string" && body.email.trim()) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email.trim())) {
      errors.push("Invalid email address format.");
    }
  }
  return errors;
}

/** Tax numbers and notes go only to staff who manage customers or write invoices. */
export function customersView(value: unknown, p: AuthenticatedPrincipal): Rec[] {
  const full = p.isSuperAdmin || ["manage_customers", "issue_facture", "issue_proforma", "issue_bl"].some((x) => p.permissions.has(x));
  const list = asRecords(value);
  return full ? list : list.map(({ nif: _n, rc: _r, notes: _o, ...rest }) => rest);
}
