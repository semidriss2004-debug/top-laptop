// ============================================================================
// SERVER-SIDE BACKUPS
// ----------------------------------------------------------------------------
// What:    a copy of every business key of the shop, taken on the server.
// When:    daily (netlify/functions/daily-backup.mts), on request, and always
//          just before a restore.
// Where:   a separate Netlify Blobs store ("top-laptop-backups"), which no public
//          or generic API reads.
// Checked: SHA-256 of the payload and of each key, compared before any restore.
// Secret?  Employee credentials (hashes) are inside, so a backup never leaves the
//          server whole: a download has no employee credentials.
// Encrypted? Only when BACKUP_ENCRYPTION_KEY is set (AES-256-GCM). Otherwise it is
//          plain JSON, and every listing says so.
//
// RESTORE POLICY
//   "missing"   adds back the records that exist in the backup and no longer exist
//               now, including orders deleted or sitting in the Recycle Bin.
//               Nothing present today is changed or removed.
//   "overwrite" also returns changed products, customers, delivery companies,
//               wilayas, categories and settings to their backup version. Records
//               created after the backup stay.
//   Always kept as they are today: orders, documents, payments and movements that
//   still exist, stock quantities and the stock ledger, document counters (never
//   lowered), and employee accounts. A deleted employee comes back deactivated.
// ============================================================================

import { createCipheriv, createDecipheriv, createHash, randomBytes, scryptSync } from "node:crypto";
import { casUpdate, envelopeValue, type CasCapableStore } from "./cas.mts";
import { RECYCLE_BIN_KEY, type BinEntry } from "./recycleBin.mts";
import { deductionOf } from "./stockOps.mts";
import { asRecords, bumpRecord, refuse, revOf, sameContent, type Rec, type Refusal } from "./records.mts";

export const BACKUP_STORE_NAME = "top-laptop-backups";
export const BACKUP_KEYS = [
  "products", "orders", "customers", "commercialDocuments", "documentSettings", "settings", "themeSettings", "categories",
  "deliveryCompanies", "wilayas", "employees", "inventoryMovements", "activityLogs", RECYCLE_BIN_KEY,
  "financeAdExpenses", "financeOtherExpenses", "financeSalaryConfig", "financeSalaryPayments",
] as const;
export type BackupKind = "auto" | "manual" | "pre-restore";

/** How many of each kind are kept; the oldest beyond that are removed after a new one is stored. */
export const RETENTION: Record<BackupKind, number> = { auto: 30, manual: 20, "pre-restore": 10 };

export interface BackupStore extends CasCapableStore {
  list(options?: { prefix?: string }): Promise<{ blobs: Array<{ key: string }> }>;
  delete(key: string): Promise<unknown>;
}

export interface BackupManifest {
  format: 1;
  id: string;
  kind: BackupKind;
  createdAt: string;
  createdBy: string;
  environment: string;
  encrypted: boolean;
  /** False when a key kept changing while it was being copied. */
  consistent: boolean;
  bytes: number;
  sha256: string;
  keys: Record<string, { count: number; sha256: string }>;
}
interface Snapshot {
  manifest: BackupManifest;
  payload: string;
  cipher?: { salt: string; iv: string; tag: string };
}

const sha256 = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");
const snapshotKey = (id: string) => `snapshots/${id}`;
const manifestKey = (id: string) => `manifests/${id}`;
const ID_RE = /^(auto|manual|pre-restore)-[0-9TZ]+-[a-f0-9]{6}$/;
const isObject = (v: unknown): v is Rec => Boolean(v) && typeof v === "object" && !Array.isArray(v);
const countOf = (raw: unknown) => {
  const v = envelopeValue(raw);
  return Array.isArray(v) ? v.length : v ? 1 : 0;
};

function encryptionSecret(): string {
  const netlify = (globalThis as { Netlify?: { env?: { get?: (k: string) => string | undefined } } }).Netlify?.env?.get?.("BACKUP_ENCRYPTION_KEY");
  return (netlify || process.env.BACKUP_ENCRYPTION_KEY || "").trim();
}

/** "off": no key set. "invalid": a key is set but too short to be used. */
export function encryptionStatus(): "on" | "off" | "invalid" {
  const secret = encryptionSecret();
  return !secret ? "off" : secret.length < 32 ? "invalid" : "on";
}

function encrypt(text: string): { payload: string; cipher: NonNullable<Snapshot["cipher"]> } {
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", scryptSync(encryptionSecret(), salt, 32), iv);
  const payload = Buffer.concat([c.update(text, "utf8"), c.final()]).toString("base64");
  return { payload, cipher: { salt: salt.toString("base64"), iv: iv.toString("base64"), tag: c.getAuthTag().toString("base64") } };
}
function decrypt(s: Snapshot): string {
  const { salt, iv, tag } = s.cipher!;
  const d = createDecipheriv("aes-256-gcm", scryptSync(encryptionSecret(), Buffer.from(salt, "base64"), 32), Buffer.from(iv, "base64"));
  d.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([d.update(Buffer.from(s.payload, "base64")), d.final()]).toString("utf8");
}

async function readAll(store: CasCapableStore): Promise<{ data: Rec; etags: Record<string, string | undefined> }> {
  const data: Rec = {};
  const etags: Record<string, string | undefined> = {};
  await Promise.all(
    BACKUP_KEYS.map(async (key) => {
      const hit = store.getWithMetadata
        ? await store.getWithMetadata(key, { type: "json", consistency: "strong" })
        : { data: await store.get(key, { type: "json", consistency: "strong" }), etag: undefined };
      etags[key] = hit?.etag;
      if (hit && hit.data !== null && hit.data !== undefined) data[key] = hit.data;
    })
  );
  return { data, etags };
}

/** Reads twice: the copy is consistent when no key changed between the two reads. */
async function readConsistent(store: CasCapableStore): Promise<{ data: Rec; consistent: boolean }> {
  let last = await readAll(store);
  for (let i = 0; i < 3; i++) {
    const again = await readAll(store);
    if (BACKUP_KEYS.every((k) => again.etags[k] === last.etags[k])) return { data: again.data, consistent: true };
    last = again;
  }
  return { data: last.data, consistent: false };
}

export async function createBackup(
  store: CasCapableStore,
  backups: BackupStore,
  args: { kind: BackupKind; createdBy: string; environment: string; now: number }
): Promise<{ ok: true; manifest: BackupManifest } | Refusal> {
  if (encryptionStatus() === "invalid") {
    return refuse(503, "BACKUP_ENCRYPTION_KEY is set but shorter than 32 characters. No backup was made.", "BACKUP_KEY_INVALID");
  }
  const { data, consistent } = await readConsistent(store);
  if (Object.keys(data).length === 0) return refuse(409, "There is no data to back up.", "NOTHING_TO_BACK_UP");
  const text = JSON.stringify(data);
  const encrypted = encryptionStatus() === "on";
  const stamp = new Date(args.now).toISOString();
  const id = `${args.kind}-${stamp.replace(/[-:.]/g, "")}-${randomBytes(3).toString("hex")}`;
  const manifest: BackupManifest = {
    format: 1, id, kind: args.kind, createdAt: stamp, createdBy: args.createdBy, environment: args.environment, encrypted, consistent,
    bytes: Buffer.byteLength(text), sha256: sha256(text),
    keys: Object.fromEntries(Object.entries(data).map(([k, raw]) => [k, { count: countOf(raw), sha256: sha256(JSON.stringify(raw)) }])),
  };
  const snapshot: Snapshot = encrypted ? { manifest, ...encrypt(text) } : { manifest, payload: text };
  await backups.setJSON(snapshotKey(id), snapshot, { onlyIfNew: true });
  // Read it back: a backup counts only once the stored copy has been checked.
  const check = await openBackup(backups, id);
  if (!check.ok) return check;
  await backups.setJSON(manifestKey(id), manifest, { onlyIfNew: true });
  await applyRetention(backups);
  return { ok: true, manifest };
}

export async function listBackups(backups: BackupStore): Promise<BackupManifest[]> {
  const { blobs } = await backups.list({ prefix: "manifests/" });
  const all = await Promise.all(blobs.map((b) => backups.get(b.key, { type: "json", consistency: "strong" })));
  return (all.filter((m) => isObject(m) && typeof m.createdAt === "string") as unknown as BackupManifest[]).sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt)
  );
}

async function applyRetention(backups: BackupStore): Promise<void> {
  const all = await listBackups(backups);
  for (const kind of Object.keys(RETENTION) as BackupKind[]) {
    for (const old of all.filter((m) => m.kind === kind).slice(RETENTION[kind])) {
      await backups.delete(snapshotKey(old.id));
      await backups.delete(manifestKey(old.id));
    }
  }
}

/** Reads a backup and checks every hash. Refuses a damaged one. */
export async function openBackup(
  backups: BackupStore,
  id: string
): Promise<{ ok: true; manifest: BackupManifest; data: Rec } | Refusal> {
  if (!ID_RE.test(id)) return refuse(400, "Invalid backup id", "INVALID_RECORD");
  const raw = (await backups.get(snapshotKey(id), { type: "json", consistency: "strong" })) as Snapshot | null;
  if (!raw) return refuse(404, "Backup not found", "NOT_FOUND");
  const corrupt = refuse(409, "This backup is damaged and cannot be used.", "BACKUP_CORRUPT");
  try {
    if (raw.manifest?.encrypted && encryptionStatus() !== "on") {
      return refuse(503, "This backup is encrypted and its key is not configured.", "BACKUP_KEY_MISSING");
    }
    const text = raw.manifest.encrypted ? decrypt(raw) : raw.payload;
    if (raw.manifest.id !== id || sha256(text) !== raw.manifest.sha256) return corrupt;
    const listed = (await backups.get(manifestKey(id), { type: "json", consistency: "strong" })) as BackupManifest | null;
    if (listed && listed.sha256 !== raw.manifest.sha256) return corrupt;
    const data = JSON.parse(text) as Rec;
    for (const [k, info] of Object.entries(raw.manifest.keys)) {
      if (sha256(JSON.stringify(data[k])) !== info.sha256) return corrupt;
    }
    return { ok: true, manifest: raw.manifest, data };
  } catch {
    return corrupt;
  }
}

/** A copy that may leave the server: no employee credentials. */
export function downloadable(data: Rec): Rec {
  const { employees, ...rest } = data;
  const staff = asRecords(envelopeValue(employees)).map(({ passcode: _p, passcodeHash: _h, ...e }) => e);
  return { ...rest, employees: { updatedAt: 0, value: staff } };
}

/** Accepts a downloaded backup, or a file exported by the earlier admin page. */
export function dataFromFile(file: unknown): { ok: true; data: Rec } | Refusal {
  const bad = refuse(400, "This file is not a TOP LAPTOP backup.", "INVALID_BACKUP_FILE");
  if (!isObject(file)) return bad;
  const source = isObject(file.data) ? file.data : file;
  const data: Rec = {};
  for (const key of BACKUP_KEYS) {
    // Accounts are never created from a file.
    if (key === "employees" || source[key] === undefined || source[key] === null) continue;
    const value = envelopeValue(source[key]);
    if (LIST_KEYS.has(key) ? !Array.isArray(value) || value.some((r) => !isObject(r)) : !isObject(value)) return bad;
    data[key] = { updatedAt: 0, value };
  }
  return data.products && data.orders ? { ok: true, data } : bad;
}

export type RestoreMode = "missing" | "overwrite";
export interface KeyReport {
  added: number;
  overwritten: number;
  unchanged: number;
}

const LIST_KEYS = new Set<string>([
  "products", "orders", "customers", "commercialDocuments", "categories", "deliveryCompanies", "wilayas", "employees", "inventoryMovements",
  "activityLogs", RECYCLE_BIN_KEY, "financeAdExpenses", "financeOtherExpenses", "financeSalaryPayments",
]);
const OVERWRITABLE = new Set<string>(["products", "customers", "deliveryCompanies", "wilayas", "categories", "settings", "themeSettings", "documentSettings"]);
/** History lists are capped; old entries beyond the cap are not brought back. */
const CAPS: Record<string, number> = { inventoryMovements: 5000, activityLogs: 500 };
/** Entries leave the bin on purpose, so a backup never refills it. */
const RESTORABLE = BACKUP_KEYS.filter((k) => k !== RECYCLE_BIN_KEY);

const idOf = (key: string, r: Rec) => String((key === "wilayas" ? r.code : r.id) ?? "");

/** Makes an order that comes back agree with the stock operations already done for it. */
function orderForRestore(order: Rec, ledger: string[], iso: string): Rec {
  const cycles = (op: string) =>
    ledger.filter((x) => x.startsWith(`${op}:${order.id}:`)).map((x) => Number(x.slice(`${op}:${order.id}:`.length))).filter(Number.isFinite);
  const lastOut = Math.max(-1, ...cycles("deduct"));
  const lastBack = Math.max(-1, ...cycles("restore"));
  const sd = deductionOf(order);
  const isOut = sd.status === "deducted" || sd.status === "deducting" || sd.status === "restoring";
  if (isOut && lastBack >= sd.cycle) {
    // Its stock went back before it was deleted: it returns as the cancelled order it was.
    const status = order.status === "returned" ? "returned" : "cancelled";
    const history = Array.isArray(order.statusHistory) ? order.statusHistory : [];
    return {
      ...order, status, stockDeduction: { status: "restored", cycle: lastBack, updatedAt: iso },
      statusHistory: [...history, { status, changedAt: iso, changedBy: "Restauration", note: "Stock déjà remis avant la suppression" }],
    };
  }
  if (!isOut && lastOut >= sd.cycle) {
    // Later cycles were used after the backup; the next acceptance needs a fresh one.
    return { ...order, stockDeduction: { ...sd, cycle: sd.status === "restored" ? Math.max(lastOut, lastBack) : Math.max(lastOut, lastBack) + 1 } };
  }
  return order;
}

interface Plan {
  value: unknown;
  report: KeyReport;
  /** Ids written by this restore, checked again afterwards. */
  written: Map<string, Rec>;
}

function planList(key: string, live: Rec[], saved: Rec[], mode: RestoreMode, iso: string, prepare: (r: Rec) => Rec | null): Plan {
  const savedById = new Map(saved.filter((r) => idOf(key, r)).map((r) => [idOf(key, r), r]));
  const report: KeyReport = { added: 0, overwritten: 0, unchanged: 0 };
  const written = new Map<string, Rec>();
  const list = live.map((cur) => {
    const old = savedById.get(idOf(key, cur));
    if (!old || mode !== "overwrite" || !OVERWRITABLE.has(key)) {
      report.unchanged++;
      return cur;
    }
    // Stock follows orders and the ledger, so it stays at today's value.
    const target = key === "products" ? { ...old, stock: cur.stock } : old;
    if (sameContent(cur, target)) {
      report.unchanged++;
      return cur;
    }
    report.overwritten++;
    const next = bumpRecord(cur, target, iso);
    written.set(idOf(key, cur), next);
    return next;
  });
  const have = new Set(live.map((r) => idOf(key, r)));
  const cap = CAPS[key] ?? Infinity;
  for (const [id, old] of savedById) {
    if (have.has(id) || list.length >= cap) continue;
    const next = prepare(old);
    if (!next) continue;
    // A revision above the deleted one, so an old tab cannot save over it.
    const record = key in CAPS || key.startsWith("finance") || key === "employees" || key === "orders" ? next : { ...next, rev: revOf(old) + 1 };
    list.push(record);
    written.set(id, record);
    report.added++;
  }
  return { value: list, report, written };
}

function planObject(key: string, live: unknown, saved: Rec, mode: RestoreMode): Plan {
  const report: KeyReport = { added: 0, overwritten: 0, unchanged: 0 };
  if (isObject(live) && (mode !== "overwrite" || !OVERWRITABLE.has(key))) {
    report.unchanged = 1;
    return { value: live, report, written: new Map() };
  }
  const next: Rec = { ...saved };
  if (key === "documentSettings" && isObject(live)) {
    const counters: Record<string, number> = {};
    for (const src of [saved.counters, live.counters]) {
      for (const [k, v] of Object.entries(isObject(src) ? src : {})) counters[k] = Math.max(counters[k] ?? 0, Number(v) || 0);
    }
    next.counters = counters;
    next.rev = revOf(live) + 1;
  }
  if (isObject(live) && sameContent(live, next)) report.unchanged = 1;
  else if (isObject(live)) report.overwritten = 1;
  else report.added = 1;
  return { value: next, report, written: new Map([["*", next]]) };
}

export interface RestoreArgs {
  data: Rec;
  mode: RestoreMode;
  /** Limits the restore to these keys; all of them when absent. */
  keys?: string[];
  dryRun?: boolean;
  now: number;
}
export type RestoreResult =
  | { ok: true; mode: RestoreMode; dryRun: boolean; report: Record<string, KeyReport> }
  | (Refusal & { report?: Record<string, KeyReport>; failedKeys?: string[] });

export async function restoreBackup(store: CasCapableStore, args: RestoreArgs): Promise<RestoreResult> {
  const { data, mode, now } = args;
  const iso = new Date(now).toISOString();
  const keys = RESTORABLE.filter((k) => data[k] !== undefined && (!args.keys || args.keys.includes(k)));
  if (keys.length === 0) return refuse(400, "Nothing to restore was selected.", "INVALID_RECORD");
  const read = (key: string) => store.get(key, { type: "json", consistency: "strong" });

  const bin = asRecords(envelopeValue(await read(RECYCLE_BIN_KEY))) as unknown as BinEntry[];
  const binOrders = new Map(bin.filter((e) => e?.order?.id).map((e) => [String(e.order.id), e.order]));
  const productsNow = await read("products");
  const ledger = isObject(productsNow) && Array.isArray(productsNow.stockOps) ? (productsNow.stockOps as string[]) : [];

  const plan = (key: string, current: unknown): Plan => {
    const live = envelopeValue(current);
    const saved = envelopeValue(data[key]);
    if (!LIST_KEYS.has(key)) return planObject(key, live, isObject(saved) ? saved : {}, mode);
    const liveList = asRecords(live);
    return planList(key, liveList, asRecords(saved), mode, iso, (old) => {
      // The Recycle Bin holds a later version of a deleted order than the backup does.
      if (key === "orders") return binOrders.get(String(old.id)) ?? orderForRestore(old, ledger, iso);
      if (key === "employees") {
        const email = String(old.email ?? "").toLowerCase();
        return liveList.some((e) => String(e.email ?? "").toLowerCase() === email) ? null : { ...old, isActive: false };
      }
      if (key === "commercialDocuments") {
        const number = String(old.number ?? "").toUpperCase();
        return liveList.some((d) => String(d.number ?? "").toUpperCase() === number) ? null : old;
      }
      return old;
    });
  };

  const report: Record<string, KeyReport> = {};
  if (args.dryRun) {
    for (const key of keys) report[key] = plan(key, await read(key)).report;
    return { ok: true, mode, dryRun: true, report };
  }

  const failedKeys: string[] = [];
  for (const key of keys) {
    try {
      const done = await casUpdate<Plan>(store, key, (current) => {
        const p = plan(key, current);
        if (p.report.added + p.report.overwritten === 0) return { write: false, result: p };
        const envelope = isObject(current) && "value" in current ? current : {};
        return { write: true, value: { ...envelope, updatedAt: now, value: p.value }, result: p };
      });
      // Confirm from a fresh read that what was written is really there.
      const after = envelopeValue(await read(key));
      const byId = new Map(asRecords(after).map((r) => [idOf(key, r), r]));
      const confirmed = LIST_KEYS.has(key)
        ? key in CAPS || [...done.written].every(([id, r]) => byId.has(id) && revOf(byId.get(id)) >= revOf(r))
        : isObject(after);
      if (!confirmed) throw new Error("not confirmed");
      report[key] = done.report;
      if (key === "orders" && done.written.size > 0) {
        await casUpdate<null>(store, RECYCLE_BIN_KEY, (current) => {
          const entries = asRecords(envelopeValue(current)) as unknown as BinEntry[];
          const keep = entries.filter((e) => !done.written.has(String(e?.order?.id)));
          if (keep.length === entries.length) return { write: false, result: null };
          return { write: true, value: { updatedAt: now, value: keep }, result: null };
        });
      }
    } catch (error) {
      console.error(`Restore of "${key}" failed:`, error);
      failedKeys.push(key);
    }
  }
  if (failedKeys.length > 0) {
    return { ...refuse(500, `The restore is incomplete: ${failedKeys.join(", ")}. It can be run again safely.`, "RESTORE_INCOMPLETE"), report, failedKeys };
  }
  return { ok: true, mode, dryRun: false, report };
}
