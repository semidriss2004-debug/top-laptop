import { randomBytes } from "node:crypto";
import { getStore } from "@netlify/blobs";
import type { Context } from "@netlify/functions";
import {
  authenticateRequest,
  evaluateCors,
  type BlobStoreLike,
} from "../lib/security.mts";
import { appendActivityLog } from "../lib/activityLog.mts";
import { casUpdate, CasConflictError, envelopeValue, type CasCapableStore } from "../lib/cas.mts";
import { customersView, validateCustomer } from "../lib/customers.mts";
import { reserveDeletion } from "../lib/deletionLimits.mts";
import { asRecords, bumpRecord, expectedRevOf, refuse, revOf, staleRecord, type Rec, type Refusal } from "../lib/records.mts";
import { resolveStoreEnvironment, scopedStoreName } from "../lib/environment.mts";

const STORE_NAME = "top-laptop-store";
const CUSTOMERS_KEY = "customers";

interface CustomerLike {
  id: string;
  companyName: string;
  contactPerson: string;
  clientType: "shop" | "company" | "institution";
  phone: string;
  email?: string;
  wilayaCode: number;
  wilayaNameFr: string;
  wilayaNameAr: string;
  address: string;
  nif?: string;
  rc?: string;
  notes?: string;
  createdAt: string;
  updatedAt?: string;
  rev?: number;
}

function jsonResponse(
  status: number,
  body: unknown,
  corsHeaders: Record<string, string>
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

async function readCustomers(store: BlobStoreLike): Promise<CustomerLike[]> {
  const raw = await store.get(CUSTOMERS_KEY, { type: "json", consistency: "strong" });
  if (Array.isArray(raw)) return raw as CustomerLike[];
  if (raw && typeof raw === "object" && Array.isArray((raw as { value?: unknown }).value)) {
    return (raw as { value: CustomerLike[] }).value;
  }
  return [];
}

type Changed = { ok: true; customer: CustomerLike; customers: CustomerLike[] } | Refusal;

/** Changes the directory with a conditional write; `change` sees the latest list each time. */
function changeCustomers(
  store: BlobStoreLike,
  now: number,
  change: (list: CustomerLike[], iso: string) => { list: CustomerLike[]; customer: CustomerLike } | Refusal
): Promise<Changed> {
  const iso = new Date(now).toISOString();
  return casUpdate<Changed>(store as unknown as CasCapableStore, CUSTOMERS_KEY, (current) => {
    const res = change(asRecords(envelopeValue(current)) as unknown as CustomerLike[], iso);
    if ("ok" in res) return { write: false, result: res };
    return { write: true, value: { updatedAt: now, value: res.list }, result: { ok: true, customer: res.customer, customers: res.list } };
  });
}

/** Finds the customer and refuses a change made from an old copy. */
function findFresh(list: CustomerLike[], id: string, body: Rec): { idx: number } | Refusal {
  const idx = list.findIndex((c) => c.id === id);
  if (idx < 0) return refuse(404, "Customer not found", "NOT_FOUND");
  return revOf(list[idx]) === expectedRevOf(body) ? { idx } : staleRecord(id);
}

function customerFields(body: Record<string, unknown>, prev?: CustomerLike): Omit<CustomerLike, "id" | "createdAt"> {
  const text = (v: unknown, max = 300) => (v ? String(v).trim().slice(0, max) : "");
  return {
    companyName: text(body.companyName),
    contactPerson: text(body.contactPerson),
    clientType: body.clientType as CustomerLike["clientType"],
    phone: text(body.phone, 60),
    email: text(body.email),
    wilayaCode: Number(body.wilayaCode) || prev?.wilayaCode || 16,
    wilayaNameFr: text(body.wilayaNameFr || prev?.wilayaNameFr || "16 - Alger"),
    wilayaNameAr: text(body.wilayaNameAr || prev?.wilayaNameAr || "16 - الجزائر"),
    address: text(body.address, 1000),
    nif: text(body.nif),
    rc: text(body.rc),
    notes: text(body.notes, 4000),
  };
}

export interface CustomersHandlerDeps {
  store?: BlobStoreLike;
  now?: () => number;
}

export function createCustomersHandler(deps?: CustomersHandlerDeps) {
  return async (req: Request, context?: Context): Promise<Response> => {
    // Stage 0 isolation: non-production deploys use the "-preview" store (fail closed).
    const env = resolveStoreEnvironment(context);
    const cors = evaluateCors(req, "GET, POST, PUT, DELETE, OPTIONS", env);
    if (!cors.allowed) {
      return jsonResponse(403, { ok: false, error: "Forbidden origin" }, cors.headers);
    }

    if (req.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: cors.headers });
    }

    const getNow = deps?.now ?? Date.now;

    try {
      const store: BlobStoreLike =
        deps?.store ?? getStore({ name: scopedStoreName(STORE_NAME, env), consistency: "strong" });

      const authResult = await authenticateRequest(req, store, { now: getNow(), env });
      if (!authResult.authenticated) {
        return jsonResponse(
          401,
          {
            ok: false,
            code: authResult.reason,
            error:
              authResult.reason === "SESSION_EXPIRED"
                ? "Session expired. Please sign in again."
                : "Unauthorized: valid session token required",
          },
          cors.headers
        );
      }

      const principal = authResult.principal;
      const perms = principal.permissions;
      const canReadCustomers =
        principal.isSuperAdmin ||
        perms.has("manage_customers") ||
        perms.has("view_documents") ||
        perms.has("issue_bl") ||
        perms.has("issue_proforma") ||
        perms.has("issue_facture") ||
        perms.has("issue_receipt");
      const canWriteCustomers = principal.isSuperAdmin || perms.has("manage_customers");

      if (!canReadCustomers) {
        return jsonResponse(
          403,
          { ok: false, error: "Forbidden: customer directory permission required" },
          cors.headers
        );
      }

      const url = new URL(req.url);
      const parts = url.pathname.split("/").filter(Boolean);
      const lastSeg = parts[parts.length - 1];
      const targetId = lastSeg && lastSeg !== "customers" ? decodeURIComponent(lastSeg) : null;

      if (req.method === "GET") {
        const customers = customersView(await readCustomers(store), principal);
        if (targetId) {
          const found = customers.find((c) => c.id === targetId);
          if (!found) return jsonResponse(404, { ok: false, error: "Customer not found" }, cors.headers);
          return jsonResponse(200, { ok: true, source: "netlify-blobs", customer: found }, cors.headers);
        }
        return jsonResponse(200, { ok: true, source: "netlify-blobs", customers }, cors.headers);
      }

      if (!canWriteCustomers) {
        return jsonResponse(
          403,
          { ok: false, error: "Forbidden: manage_customers permission required" },
          cors.headers
        );
      }

      const answer = async (res: Changed | Refusal, status: number, action: string, label: string): Promise<Response> => {
        if (!res.ok) return jsonResponse(res.status, res, cors.headers);
        await appendActivityLog(store as unknown as CasCapableStore, getNow(), {
          action, details: `${label} ${res.customer.companyName}`, targetRecord: res.customer.id, principal,
        });
        return jsonResponse(
          status,
          { ok: true, source: "netlify-blobs", id: res.customer.id, customer: res.customer, customers: res.customers },
          cors.headers
        );
      };

      if (req.method === "POST") {
        const body = (await req.json()) as Record<string, unknown>;
        const errors = validateCustomer(body);
        if (errors.length > 0) {
          return jsonResponse(400, { ok: false, error: errors[0], errors }, cors.headers);
        }

        const newCustomer = {
          id: "cust-" + getNow().toString(36) + "-" + randomBytes(4).toString("hex"),
          ...customerFields(body),
          createdAt: new Date(getNow()).toISOString(),
        } as CustomerLike;
        const res = await changeCustomers(store, getNow(), (list, iso) => {
          const customer = bumpRecord(null, newCustomer as unknown as Rec, iso) as unknown as CustomerLike;
          return { list: [customer, ...list], customer };
        });
        return answer(res, 201, "CUSTOMER_CREATE", "Ajout du client");
      }

      if (req.method === "PUT" && targetId) {
        const body = (await req.json()) as Record<string, unknown>;
        const errors = validateCustomer(body);
        if (errors.length > 0) {
          return jsonResponse(400, { ok: false, error: errors[0], errors }, cors.headers);
        }
        const res = await changeCustomers(store, getNow(), (list, iso) => {
          const found = findFresh(list, targetId, body);
          if ("ok" in found) return found;
          const prev = list[found.idx];
          const customer = bumpRecord(prev as unknown as Rec, { ...prev, ...customerFields(body, prev) }, iso) as unknown as CustomerLike;
          const next = [...list];
          next[found.idx] = customer;
          return { list: next, customer };
        });
        return answer(res, 200, "CUSTOMER_UPDATE", "Mise à jour du client");
      }

      if (req.method === "DELETE" && targetId) {
        // One customer per request; the revision comes in the query because DELETE has no body.
        const body: Rec = { expectedRev: Number(url.searchParams.get("expectedRev") || 0) };
        const before = findFresh(await readCustomers(store), targetId, body);
        if ("ok" in before) return answer(before, 200, "", "");
        const slot = await reserveDeletion(store as unknown as CasCapableStore, principal, "customer", getNow());
        if (!slot.ok) return answer(slot, 200, "", "");
        const res = await changeCustomers(store, getNow(), (list) => {
          const found = findFresh(list, targetId, body);
          if ("ok" in found) return found;
          return { list: list.filter((c) => c.id !== targetId), customer: list[found.idx] };
        });
        return answer(res, 200, "CUSTOMER_DELETE", "Suppression du client");
      }

      return jsonResponse(405, { ok: false, error: "Method not allowed" }, cors.headers);
    } catch (error) {
      if (error instanceof CasConflictError) {
        return jsonResponse(409, { ok: false, code: "CONFLICT", error: error.message }, cors.headers);
      }
      console.error("customers API error:", error);
      return jsonResponse(
        500,
        {
          ok: false,
          error: "Database error",
        },
        cors.headers
      );
    }
  };
}

export default createCustomersHandler();
