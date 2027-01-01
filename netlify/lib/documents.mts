// ============================================================================
// COMMERCIAL DOCUMENTS (BL, PROFORMA, FACTURE, REÇU)
// ----------------------------------------------------------------------------
// The server decides who may do what, assigns the number, computes the totals
// and keeps issued documents fixed. Nothing here deletes a document: an issued
// one can only be cancelled, and it keeps its number and its content.
//   - create / edit a draft / issue: the issue_* permission of that type;
//   - cancel: cancel_documents for an issued facture or receipt (money), the
//     issue_* permission is enough for a draft, a BL or a proforma;
//   - numbering and settings: manage_document_settings; bank and tax fields
//     stay with the Super Admin (protectedFields.mts).
// Numbers are taken from the documents themselves inside the conditional write,
// so two simultaneous creations can never share one. The counter in
// documentSettings only raises the starting point.
// ============================================================================

import { appendActivityLog } from "./activityLog.mts";
import { casUpdate, envelopeValue, type CasCapableStore } from "./cas.mts";
import { keepSuperAdminOnlyFields, SUPER_ADMIN_ONLY_DOCUMENT_FIELDS } from "./protectedFields.mts";
import { asRecords, bumpRecord, canonical, expectedRevOf, reconcileList, refuse, revOf, sameContent, staleRecord, type Rec, type Refusal } from "./records.mts";
import type { AuthenticatedPrincipal } from "./security.mts";
import type { CommercialDocType, CommercialDocument, DocumentCompanySettings } from "../../src/types/index.ts";
import {
  generateNextDocumentNumber,
  getCounterKey,
  normalizeDocumentSettings,
  recalculateDocumentTotals,
  reconcileFacturesWithReceipts,
  validateCommercialDocumentInput,
} from "../../src/utils/commercialDocuments.ts";

type Doc = CommercialDocument;
type Result = { ok: true; data: Rec } | Refusal;

const DOC_TYPES: readonly string[] = ["bl", "proforma", "facture", "receipt"];
const BL_STATUSES: readonly string[] = ["prepared", "delivered", "returned"];
const DOC_ID_RE = /^doc-[A-Za-z0-9-]{4,60}$/;
const ISSUED_STATUS: Record<CommercialDocType, Doc["status"]> = { bl: "prepared", proforma: "issued", facture: "issued", receipt: "paid" };

/** What a draft may contain. Numbers, totals, payment state and audit fields are the server's. */
const DRAFT_FIELDS = [
  "date", "orderId", "sourceDocumentId", "sourceDocumentNumber", "linkedFactureId", "linkedFactureNumber", "customer", "lines", "tvaRate",
  "applyTimbre", "timbreRatePercent", "deliveryFeeDZD", "notes", "blShowPrices", "deliveryCompanyId", "deliveryCompanyName", "deliveryMethod",
  "trackingNumber", "validityDate", "paymentTerms", "paymentMethod", "paymentMethodDetails", "paymentAmountDZD",
] as const;

const SETTINGS_FIELDS = new Set([
  "companyName", "logoDataUrl", "address", "phone", "email", "rc", "nif", "nis", "ai", "bankName", "rib", "defaultTvaRate", "enableTimbre",
  "timbreRatePercent", "timbreMinDZD", "timbreMaxDZD", "customFooterText", "bankDetailsText", "generalTerms", "prefixes",
]);

const isObject = (v: unknown): v is Rec => Boolean(v) && typeof v === "object" && !Array.isArray(v);
const has = (p: AuthenticatedPrincipal, perm: string) => p.isSuperAdmin || p.permissions.has(perm);
const canIssue = (p: AuthenticatedPrincipal, type: string) => DOC_TYPES.includes(type) && has(p, `issue_${type}`);

export function canCancel(p: AuthenticatedPrincipal, doc: Rec): boolean {
  if (has(p, "cancel_documents")) return true;
  const isMoney = doc.type === "facture" || doc.type === "receipt";
  return canIssue(p, String(doc.type)) && (doc.status === "draft" || !isMoney);
}

/** Staff who print or issue documents see the letterhead; bank details only where they are printed. */
export function documentSettingsView(value: unknown, p: AuthenticatedPrincipal): unknown {
  if (!isObject(value)) return value;
  const seesBank = ["view_documents", "issue_facture", "issue_proforma", "manage_document_settings"].some((x) => has(p, x));
  if (seesBank) return value;
  const { bankName: _b, rib: _r, bankDetailsText: _d, ...rest } = value;
  return rest;
}

function pickDraft(input: unknown): Partial<Doc> {
  const out: Rec = {};
  if (isObject(input)) for (const f of DRAFT_FIELDS) if (input[f] !== undefined) out[f] = input[f] ?? undefined; // null clears a field
  return out as Partial<Doc>;
}

function shapeProblem(d: Partial<Doc>): string | null {
  if (!isObject(d.customer)) return "Client requis.";
  if (!Array.isArray(d.lines) || d.lines.some((l) => !isObject(l))) return "Lignes invalides.";
  if (typeof d.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(d.date)) return "Date invalide.";
  return null;
}

function withTotals(doc: Doc, settings: DocumentCompanySettings): Doc {
  const { lines, ...t } = recalculateDocumentTotals({
    lines: doc.lines,
    tvaRate: doc.tvaRate,
    deliveryFeeDZD: doc.deliveryFeeDZD,
    applyTimbre: Boolean(doc.applyTimbre),
    settings,
    type: doc.type,
    paymentAmountDZD: doc.type === "receipt" ? Number(doc.paymentAmountDZD) || 0 : undefined,
  });
  return {
    ...doc,
    ...t,
    lines,
    ...(doc.type === "facture" ? { amountPaidDZD: 0, remainingAmountDZD: t.totalDZD } : {}),
    ...(doc.type === "receipt" ? { paymentAmountDZD: t.totalDZD } : {}),
  };
}

/** Updates what each facture has been paid, bumping the revision of those that changed. */
function settle(prevList: Doc[], nextList: Doc[], iso: string): { list: Doc[]; newlyPaid: Doc[] } {
  const before = new Map(prevList.map((d) => [d.id, d]));
  const reconciled = reconcileFacturesWithReceipts(nextList);
  const list = reconciled.map((d, i) =>
    d === nextList[i] ? d : (bumpRecord(nextList[i] as unknown as Rec, d as unknown as Rec, iso) as unknown as Doc)
  );
  return { list, newlyPaid: list.filter((d) => d.type === "facture" && d.status === "paid" && before.get(d.id)?.status !== "paid") };
}

async function readSettings(store: CasCapableStore): Promise<DocumentCompanySettings> {
  const raw = envelopeValue(await store.get("documentSettings", { type: "json", consistency: "strong" }));
  const shop = envelopeValue(await store.get("settings", { type: "json", consistency: "strong" }));
  return normalizeDocumentSettings(isObject(raw) ? raw : null, isObject(shop) ? shop : undefined);
}

/** The order of a facture that has just been fully paid becomes paid. */
async function markOrdersPaid(store: CasCapableStore, docs: Doc[], now: number): Promise<void> {
  const ids = new Set(docs.map((d) => d.orderId).filter(Boolean));
  if (ids.size === 0) return;
  await casUpdate<null>(store, "orders", (current) => {
    const orders = asRecords(envelopeValue(current));
    if (!orders.some((o) => ids.has(String(o.id)) && o.paymentStatus === "pending")) return { write: false, result: null };
    const iso = new Date(now).toISOString();
    const value = orders.map((o) => (ids.has(String(o.id)) && o.paymentStatus === "pending" ? { ...o, paymentStatus: "paid", updatedAt: iso } : o));
    return { write: true, value: { updatedAt: now, value }, result: null };
  });
}

type Change = { list: Doc[]; id: string } | Refusal | { unchanged: Doc };

async function changeDocuments(
  store: CasCapableStore,
  now: number,
  change: (list: Doc[], iso: string) => Change
): Promise<{ ok: true; list: Doc[]; document: Doc; changed: boolean } | Refusal> {
  const iso = new Date(now).toISOString();
  type Out = { ok: true; list: Doc[]; document: Doc; changed: boolean; newlyPaid: Doc[] } | Refusal;
  const res = await casUpdate<Out>(store, "commercialDocuments", (current) => {
    const list = asRecords(envelopeValue(current)) as unknown as Doc[];
    const out = change(list, iso);
    if ("ok" in out) return { write: false, result: out };
    if ("unchanged" in out) return { write: false, result: { ok: true, list, document: out.unchanged, changed: false, newlyPaid: [] } };
    const settled = settle(list, out.list, iso);
    return {
      write: true,
      value: { updatedAt: now, value: settled.list },
      result: { ok: true, list: settled.list, document: settled.list.find((d) => d.id === out.id)!, changed: true, newlyPaid: settled.newlyPaid },
    };
  });
  if (!res.ok) return res;
  await markOrdersPaid(store, res.newlyPaid, now);
  return { ok: true, list: res.list, document: res.document, changed: res.changed };
}

const invalid = (errors: string[]): Refusal & { errors: string[] } => ({ ...refuse(400, errors[0], "INVALID_RECORD"), errors });
const forbidden = refuse(403, "Permission refusée pour ce type de document.");

async function raiseCounter(store: CasCapableStore, doc: Doc, now: number): Promise<void> {
  await casUpdate<null>(store, "documentSettings", (current) => {
    const value = envelopeValue(current);
    if (!isObject(value)) return { write: false, result: null };
    const key = getCounterKey(doc.type, doc.year);
    const counters = isObject(value.counters) ? value.counters : {};
    if (Number(counters[key] || 0) >= doc.sequenceNumber) return { write: false, result: null };
    return { write: true, value: { updatedAt: now, value: { ...value, counters: { ...counters, [key]: doc.sequenceNumber } } }, result: null };
  });
}

async function createDocument(store: CasCapableStore, p: AuthenticatedPrincipal, body: Rec, now: number): Promise<Result> {
  const input = isObject(body.document) ? body.document : {};
  const type = String(input.type) as CommercialDocType;
  if (!canIssue(p, type)) return forbidden;
  const id = String(input.id ?? "");
  if (!DOC_ID_RE.test(id)) return refuse(400, "Identifiant de document invalide.", "INVALID_RECORD");
  const draft = { date: new Date(now).toISOString().slice(0, 10), tvaRate: 0, deliveryFeeDZD: 0, ...pickDraft(input) };
  const problem = shapeProblem(draft);
  if (problem) return invalid([problem]);
  const settings = await readSettings(store);
  const year = Number(draft.date.slice(0, 4));

  const res = await changeDocuments(store, now, (list, iso) => {
    const already = list.find((d) => d.id === id);
    if (already) {
      // The same request sent twice (a lost answer) must not take a second number.
      return already.createdByEmployeeId === p.employee.id ? { unchanged: already } : refuse(409, "Ce document existe déjà.", "ALREADY_EXISTS", [id]);
    }
    const { number, sequenceNumber } = generateNextDocumentNumber(type, year, settings, list);
    const doc = withTotals(
      {
        ...draft, id, type, number, year, sequenceNumber,
        status: body.issue === true ? ISSUED_STATUS[type] : "draft",
        createdBy: p.sanitizedEmployee.name, createdByEmployeeId: p.employee.id, createdAt: iso,
        ...(body.issue === true ? { issuedAt: iso } : {}),
      } as Doc,
      settings
    );
    const errors = validateCommercialDocumentInput(doc, list);
    if (errors.length > 0) return invalid(errors);
    return { list: [bumpRecord(null, doc as unknown as Rec, iso) as unknown as Doc, ...list], id };
  });
  if (!res.ok) return res;
  if (res.changed) {
    await raiseCounter(store, res.document, now);
    await appendActivityLog(store, now, {
      action: body.issue === true ? "DOCUMENT_ISSUE" : "DOCUMENT_CREATE",
      details: `${body.issue === true ? "Émission" : "Création brouillon"} ${res.document.number} (${res.document.customer.name})`,
      targetRecord: id, principal: p,
    });
  }
  return { ok: true, data: { document: res.document, commercialDocuments: res.list } };
}

async function changeDocument(store: CasCapableStore, p: AuthenticatedPrincipal, body: Rec, now: number): Promise<Result> {
  const id = String(body.id ?? "");
  const action = String(body.action);
  const settings = await readSettings(store);

  const res = await changeDocuments(store, now, (list, iso) => {
    const idx = list.findIndex((d) => d.id === id);
    const prev = list[idx];
    if (!prev) {
      const anyDocPerm = has(p, "cancel_documents") || DOC_TYPES.some((t) => canIssue(p, t));
      return anyDocPerm ? refuse(404, "Document introuvable.", "NOT_FOUND") : forbidden;
    }
    if (action === "documentCancel" ? !canCancel(p, prev as unknown as Rec) : !canIssue(p, prev.type)) return forbidden;
    if (revOf(prev) !== expectedRevOf(body)) return staleRecord(id);

    let next: Doc;
    let errors: string[] = [];
    if (action === "documentUpdate") {
      if (prev.status !== "draft") return refuse(409, `Le document ${prev.number} est déjà émis et verrouillé. Annulez-le et réémettez un nouveau document.`, "DOCUMENT_LOCKED");
      const merged = { ...prev, ...pickDraft(body.changes) } as Doc;
      const problem = shapeProblem(merged);
      if (problem) return invalid([problem]);
      next = withTotals(merged, settings);
      errors = validateCommercialDocumentInput(next, list, { isEdit: true });
    } else if (action === "documentIssue") {
      if (prev.status !== "draft") return refuse(409, `Le document ${prev.number} est déjà émis.`, "DOCUMENT_LOCKED");
      next = { ...prev, status: ISSUED_STATUS[prev.type], issuedAt: iso };
      errors = validateCommercialDocumentInput(next, list);
    } else if (action === "documentStatus") {
      const status = String(body.status);
      if (prev.type !== "bl" || !BL_STATUSES.includes(status)) return refuse(400, "Statut invalide.", "INVALID_RECORD");
      if (prev.status === "draft" || prev.status === "cancelled") return refuse(409, "Émettez d’abord le BL avant de changer son statut de livraison.", "DOCUMENT_LOCKED");
      next = { ...prev, status: status as Doc["status"] };
    } else {
      if (prev.status === "cancelled") return refuse(409, "Ce document est déjà annulé.", "DOCUMENT_LOCKED");
      const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 500) : "";
      next = { ...prev, status: "cancelled", cancelledAt: iso, cancelReason: reason || "Annulé par opérateur" };
    }
    if (errors.length > 0) return invalid(errors);
    if (sameContent(prev as unknown as Rec, next as unknown as Rec)) return { unchanged: prev };
    const out = list.slice();
    out[idx] = bumpRecord(prev as unknown as Rec, next as unknown as Rec, iso) as unknown as Doc;
    return { list: out, id };
  });
  if (!res.ok) return res;
  if (res.changed) {
    const d = res.document;
    const [logAction, details] = (
      {
        documentUpdate: ["DOCUMENT_UPDATE", `Mise à jour brouillon ${d.number}`],
        documentIssue: ["DOCUMENT_ISSUE", `Émission officielle du document ${d.number}`],
        documentStatus: ["DOCUMENT_UPDATE", `Statut BL ${d.number} -> ${d.status}`],
        documentCancel: ["DOCUMENT_CANCEL", `Annulation du document ${d.number} (${d.cancelReason})`],
      } as Record<string, [string, string]>
    )[action];
    await appendActivityLog(store, now, { action: logAction, details, targetRecord: id, principal: p });
  }
  return { ok: true, data: { document: res.document, commercialDocuments: res.list } };
}

async function changeSettings(store: CasCapableStore, p: AuthenticatedPrincipal, body: Rec, now: number): Promise<Result> {
  if (!has(p, "manage_document_settings")) return refuse(403, "Forbidden: manage_document_settings permission required");
  const base = await readSettings(store);
  const docs = asRecords(envelopeValue(await store.get("commercialDocuments", { type: "json", consistency: "strong" }))) as unknown as Doc[];
  let details = "Mise à jour des paramètres Documents & Fiscalité";

  const res = await casUpdate<{ ok: true; value: Rec } | Refusal>(store, "documentSettings", (current) => {
    const raw = envelopeValue(current);
    const prev = (isObject(raw) ? raw : base) as Rec;
    if (body.expectedRev !== undefined && revOf(prev) !== expectedRevOf(body)) return { write: false, result: staleRecord("documentSettings") };
    let next: Rec;
    if (body.action === "documentCounterSet") {
      const type = String(body.type) as CommercialDocType;
      const year = Number(body.year);
      const value = Number(body.value);
      if (!DOC_TYPES.includes(type) || !Number.isInteger(year) || year < 2000 || year > 2100 || !Number.isInteger(value) || value < 0 || value > 999999) {
        return { write: false, result: refuse(400, "Compteur invalide.", "INVALID_RECORD") };
      }
      const lastUsed = docs.filter((d) => d.type === type && d.year === year).reduce((m, d) => Math.max(m, Number(d.sequenceNumber) || 0), 0);
      if (value < lastUsed) {
        return { write: false, result: refuse(409, `Le numéro ${lastUsed} est déjà utilisé : le compteur ne peut pas descendre en dessous.`, "COUNTER_IN_USE") };
      }
      next = { ...prev, counters: { ...(isObject(prev.counters) ? prev.counters : {}), [getCounterKey(type, year)]: value } };
      details = `Compteur de numérotation ${type.toUpperCase()} (${year}) réglé à ${value}`;
    } else {
      const changes: Rec = {};
      if (isObject(body.changes)) for (const [k, v] of Object.entries(body.changes)) if (SETTINGS_FIELDS.has(k)) changes[k] = v;
      if (isObject(changes.prefixes)) changes.prefixes = { ...(isObject(prev.prefixes) ? prev.prefixes : {}), ...changes.prefixes };
      const touched = Object.keys(changes);
      next = { ...prev, ...changes };
      if (!p.isSuperAdmin) {
        const kept = keepSuperAdminOnlyFields(prev, next, SUPER_ADMIN_ONLY_DOCUMENT_FIELDS.filter((f) => touched.includes(f)), false);
        next = kept as Rec;
      }
    }
    if (canonical(prev) === canonical(next) && isObject(raw)) return { write: false, result: { ok: true, value: prev } };
    const value: Rec = { ...next, rev: revOf(prev) + 1 };
    return { write: true, value: { updatedAt: now, value }, result: { ok: true, value } };
  });
  if (!res.ok) return res;
  await appendActivityLog(store, now, { action: "DOCUMENT_SETTINGS_UPDATE", details, principal: p });
  return { ok: true, data: { documentSettings: res.value } };
}

/** Returns null when the action belongs to another module. */
export async function handleDocumentAction(store: CasCapableStore, p: AuthenticatedPrincipal, body: Rec, now: number): Promise<Result | null> {
  switch (body.action) {
    case "documentCreate":
      return createDocument(store, p, body, now);
    case "documentUpdate":
    case "documentIssue":
    case "documentStatus":
    case "documentCancel":
      return changeDocument(store, p, body, now);
    case "documentCounterSet":
    case "documentSettingsSave":
      return changeSettings(store, p, body, now);
    default:
      return null;
  }
}

/**
 * A whole document list, as older copies of the admin page still send it. Each
 * difference from the stored list is held to the same rules as the actions.
 */
export function reconcileDocumentList(
  existing: unknown,
  incoming: unknown,
  p: AuthenticatedPrincipal,
  iso: string
): { ok: true; value: Rec[] } | Refusal {
  const stored = asRecords(existing) as unknown as Doc[];
  const res = reconcileList({
    existing,
    incoming,
    iso,
    accept: (prev, inc) => {
      const doc = inc as unknown as Doc;
      if (!prev) {
        if (!canIssue(p, String(inc.type))) return forbidden;
        const problem = shapeProblem(doc);
        if (problem) return invalid([problem]);
        const errors = validateCommercialDocumentInput(doc, stored);
        if (typeof doc.totalDZD !== "number" || !Number.isFinite(doc.totalDZD) || doc.totalDZD < 0) errors.push("Total invalide.");
        return errors.length > 0 ? invalid(errors) : { ok: true, value: inc };
      }
      if (sameContent(prev, inc)) return { ok: true, value: prev };
      // What a facture has been paid follows from its receipts, never from the list.
      if (prev.type === "facture" && prev.status !== "draft" && inc.status !== "cancelled" && inc.status !== "draft") {
        const paid = { ...prev, amountPaidDZD: inc.amountPaidDZD, remainingAmountDZD: inc.remainingAmountDZD, status: inc.status };
        if (sameContent(paid, inc)) return { ok: true, value: prev };
      }
      if (prev.status === "draft") {
        if (!canIssue(p, String(prev.type))) return forbidden;
        if (inc.type !== prev.type || inc.number !== prev.number) return refuse(409, "Le type et le numéro d'un document ne changent pas.", "DOCUMENT_LOCKED");
        if (inc.status === "cancelled") return { ok: true, value: { ...prev, status: "cancelled", cancelledAt: iso, cancelReason: inc.cancelReason } };
        const errors = validateCommercialDocumentInput(doc, stored);
        return errors.length > 0 ? invalid(errors) : { ok: true, value: inc };
      }
      if (prev.status !== "cancelled" && inc.status === "cancelled") {
        if (!canCancel(p, prev)) return forbidden;
        return { ok: true, value: { ...prev, status: "cancelled", cancelledAt: iso, cancelReason: inc.cancelReason || "Annulé par opérateur" } };
      }
      if (prev.type === "bl" && BL_STATUSES.includes(String(inc.status)) && prev.status !== "cancelled" && sameContent({ ...prev, status: inc.status }, inc)) {
        return canIssue(p, "bl") ? { ok: true, value: { ...prev, status: inc.status } } : forbidden;
      }
      return refuse(409, `Issued document ${prev.number} cannot be edited. Cancel and re-issue instead.`, "DOCUMENT_LOCKED");
    },
  });
  if (!res.ok) return res;
  const numbers = res.value.map((d) => String(d.number).trim().toUpperCase());
  if (new Set(numbers).size !== numbers.length) return refuse(409, "Duplicate document number rejected", "DUPLICATE_NUMBER");
  return { ok: true, value: settle(stored, res.value as unknown as Doc[], iso).list as unknown as Rec[] };
}
