import assert from "node:assert/strict";
import test from "node:test";
import {
  keepSuperAdminOnlyFields,
  SUPER_ADMIN_ONLY_DOCUMENT_FIELDS,
  SUPER_ADMIN_ONLY_STORE_SETTINGS_FIELDS,
} from "../netlify/lib/protectedFields.mts";

const stored = {
  companyName: "TOP LAPTOP",
  rc: "RC-REAL",
  nif: "NIF-REAL",
  nis: "NIS-REAL",
  ai: "AI-REAL",
  bankName: "BANK-REAL",
  rib: "RIB-REAL",
  defaultTvaRate: 19,
  counters: { "facture-2026": 3 },
};

test("Super Admin can change RC, NIF, NIS, AI, bank and RIB", () => {
  const incoming = { ...stored, nif: "NIF-NEW", rib: "RIB-NEW" };
  const out = keepSuperAdminOnlyFields(stored, incoming, SUPER_ADMIN_ONLY_DOCUMENT_FIELDS, true);
  assert.deepEqual(out, incoming);
});

test("other employees keep the stored legal and bank values", () => {
  const incoming = {
    ...stored,
    rc: "X",
    nif: "X",
    nis: "X",
    ai: "X",
    bankName: "X",
    rib: "ATTACKER-RIB",
    defaultTvaRate: 9,
    counters: { "facture-2026": 4 },
  };
  const out = keepSuperAdminOnlyFields(stored, incoming, SUPER_ADMIN_ONLY_DOCUMENT_FIELDS, false) as Record<string, unknown>;
  for (const f of SUPER_ADMIN_ONLY_DOCUMENT_FIELDS) assert.equal(out[f], (stored as Record<string, unknown>)[f]);
  // Other settings still save normally (e.g. counters after issuing a document).
  assert.equal(out.defaultTvaRate, 9);
  assert.deepEqual(out.counters, { "facture-2026": 4 });
});

test("a field left out by an employee keeps the stored value", () => {
  const { rib: _omit, ...incoming } = stored;
  const out = keepSuperAdminOnlyFields(stored, incoming, SUPER_ADMIN_ONLY_DOCUMENT_FIELDS, false) as Record<string, unknown>;
  assert.equal(out.rib, "RIB-REAL");
});

test("nothing stored yet: employees cannot set the values (they stay empty)", () => {
  const incoming = { ...stored, rib: "ATTACKER-RIB" };
  const out = keepSuperAdminOnlyFields(null, incoming, SUPER_ADMIN_ONLY_DOCUMENT_FIELDS, false) as Record<string, unknown>;
  for (const f of SUPER_ADMIN_ONLY_DOCUMENT_FIELDS) assert.equal(out[f], "");
});

test("store settings: footer RC and NIF are Super Admin only", () => {
  const storedSettings = { storeName: "TOP LAPTOP", tradeRegisterRC: "RC-REAL", taxNumberNIF: "NIF-REAL" };
  const incoming = { storeName: "New name", tradeRegisterRC: "X", taxNumberNIF: "Y" };
  const out = keepSuperAdminOnlyFields(storedSettings, incoming, SUPER_ADMIN_ONLY_STORE_SETTINGS_FIELDS, false) as Record<string, unknown>;
  assert.equal(out.storeName, "New name");
  assert.equal(out.tradeRegisterRC, "RC-REAL");
  assert.equal(out.taxNumberNIF, "NIF-REAL");
  const outAdmin = keepSuperAdminOnlyFields(storedSettings, incoming, SUPER_ADMIN_ONLY_STORE_SETTINGS_FIELDS, true);
  assert.deepEqual(outAdmin, incoming);
});

test("non-object values pass through unchanged", () => {
  assert.equal(keepSuperAdminOnlyFields(stored, null, SUPER_ADMIN_ONLY_DOCUMENT_FIELDS, false), null);
  assert.deepEqual(keepSuperAdminOnlyFields(stored, [1], SUPER_ADMIN_ONLY_DOCUMENT_FIELDS, false), [1]);
});
