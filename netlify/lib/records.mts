// ============================================================================
// RECORD REVISIONS
// ----------------------------------------------------------------------------
// Products, customers, delivery companies, wilayas and commercial documents are
// each stored as one list per key. The conditional write in cas.mts stops two
// requests from overwriting each other's *list*, but it cannot know that the
// person was looking at an old copy of a *record*. Each record therefore carries
// `rev`, a counter that the server alone increases on every change:
//   - a change must name the revision it was made from (absent = 0);
//   - if the stored revision moved on, the change is refused (409), never merged
//     silently;
//   - a list can add or change records, never remove one. Removing has its own
//     action, one record at a time.
// ============================================================================

export type Rec = Record<string, unknown>;

export interface Refusal {
  ok: false;
  status: number;
  code?: string;
  error: string;
  conflictIds?: string[];
}

export const refuse = (status: number, error: string, code?: string, conflictIds?: string[]): Refusal => ({
  ok: false,
  status,
  error,
  ...(code ? { code } : {}),
  ...(conflictIds ? { conflictIds } : {}),
});

export const staleRecord = (id: string): Refusal =>
  refuse(409, "This record was changed by someone else. Reload it before saving again.", "STALE_RECORD", [id]);

export function revOf(record: unknown): number {
  const rev = (record as Rec | null | undefined)?.rev;
  return typeof rev === "number" && Number.isInteger(rev) && rev > 0 ? rev : 0;
}

/** The revision a request says it started from; a missing one only matches a never-changed record. */
export function expectedRevOf(body: Rec): number {
  return revOf({ rev: body.expectedRev });
}

/** JSON with sorted keys and without undefined, so equal content compares equal. */
export function canonical(value: unknown): string {
  return JSON.stringify(value, (_k, v) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v as Rec).filter(([, x]) => x !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)))
      : v
  );
}

function content(record: Rec): string {
  const { rev: _r, updatedAt: _u, ...rest } = record;
  return canonical(rest);
}

export function sameContent(a: Rec, b: Rec): boolean {
  return content(a) === content(b);
}

/** Stamps a changed record with the next revision. */
export function bumpRecord(prev: Rec | null, next: Rec, iso: string): Rec {
  return { ...next, rev: revOf(prev) + 1, updatedAt: iso };
}

export function asRecords(v: unknown): Rec[] {
  return Array.isArray(v) ? (v as Rec[]).filter((r) => r && typeof r === "object") : [];
}

/**
 * Applies a whole list sent by a client to the stored list. Refused when it
 * leaves out a stored record or changes one from an old revision.
 */
export function reconcileList(args: {
  existing: unknown;
  incoming: unknown;
  idOf?: (r: Rec) => string;
  iso: string;
  /** Validates one added or changed record and restores what the sender may not change. */
  accept: (prev: Rec | null, incoming: Rec) => { ok: true; value: Rec } | Refusal;
}): { ok: true; value: Rec[] } | Refusal {
  const idOf = args.idOf ?? ((r: Rec) => String(r.id ?? ""));
  if (!Array.isArray(args.incoming)) return refuse(400, "A list is required", "INVALID_LIST");
  const existing = asRecords(args.existing);
  const byId = new Map(existing.map((r) => [idOf(r), r]));
  const seen = new Set<string>();
  const out: Rec[] = [];

  for (const inc of args.incoming as unknown[]) {
    if (!inc || typeof inc !== "object" || Array.isArray(inc) || !idOf(inc as Rec)) {
      return refuse(400, "Every record needs an id", "INVALID_RECORD");
    }
    const id = idOf(inc as Rec);
    if (seen.has(id)) return refuse(400, `Duplicate record: ${id}`, "INVALID_RECORD");
    seen.add(id);
    const prev = byId.get(id) ?? null;
    const accepted = args.accept(prev, inc as Rec);
    if (!accepted.ok) return accepted;
    if (prev && sameContent(prev, accepted.value)) {
      out.push(prev);
      continue;
    }
    if (prev && revOf(prev) !== revOf(inc)) return staleRecord(id);
    out.push(bumpRecord(prev, accepted.value, args.iso));
  }

  const missing = existing.map(idOf).filter((id) => !seen.has(id));
  if (missing.length > 0) {
    return refuse(
      409,
      "This list is out of date: it leaves out records that exist on the server. Nothing was saved.",
      "STALE_LIST",
      missing.slice(0, 20)
    );
  }
  return { ok: true, value: out };
}
