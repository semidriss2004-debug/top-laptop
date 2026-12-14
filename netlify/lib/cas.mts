// ============================================================================
// CONDITIONAL (COMPARE-AND-SWAP) UPDATES ON NETLIFY BLOBS
// ----------------------------------------------------------------------------
// Read a key with its ETag, compute the next value, then write it only if the
// key is still unchanged (onlyIfMatch) or still absent (onlyIfNew). On a lost
// race the update is retried against the fresh value, so concurrent writers can
// never silently overwrite each other.
// ============================================================================

export interface CasCapableStore {
  get(key: string, options?: { type?: "json"; consistency?: "strong" }): Promise<unknown>;
  setJSON(key: string, value: unknown, options?: { onlyIfMatch?: string; onlyIfNew?: boolean }): Promise<unknown>;
  getWithMetadata?(
    key: string,
    options?: { type?: "json"; consistency?: "strong" }
  ): Promise<{ data: unknown; etag?: string } | null>;
  delete?(key: string): Promise<unknown>;
}

export class CasConflictError extends Error {
  constructor(key: string) {
    super(`Concurrent update conflict on "${key}" — please retry`);
    this.name = "CasConflictError";
  }
}

export type CasDecision<R> =
  | { write: true; value: unknown; result: R }
  | { write: false; result: R };

export function supportsCas(store: unknown): store is CasCapableStore & {
  getWithMetadata: NonNullable<CasCapableStore["getWithMetadata"]>;
} {
  return Boolean(store && typeof (store as CasCapableStore).getWithMetadata === "function");
}

function backoff(attempt: number): Promise<void> {
  const ms = Math.min(400, 15 * 2 ** attempt) + Math.floor(Math.random() * 25);
  return new Promise((r) => setTimeout(r, ms));
}

/**
 * Runs `decide(current)` against the latest stored value of `key` and writes its
 * result conditionally. `decide` may be called several times (once per attempt),
 * so it must be pure apart from its return value.
 */
export async function casUpdate<R>(
  store: CasCapableStore,
  key: string,
  decide: (current: unknown) => CasDecision<R> | Promise<CasDecision<R>>,
  options?: { maxAttempts?: number }
): Promise<R> {
  const maxAttempts = options?.maxAttempts ?? 12;

  if (!supportsCas(store)) {
    // Stores without ETags (only simple test doubles) fall back to a plain write.
    const current = await store.get(key, { type: "json", consistency: "strong" });
    const decision = await decide(current ?? null);
    if (decision.write) await store.setJSON(key, decision.value);
    return decision.result;
  }

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const snapshot = await store.getWithMetadata(key, { type: "json", consistency: "strong" });
    const current = snapshot ? snapshot.data : null;
    const decision = await decide(current ?? null);
    if (!decision.write) return decision.result;

    const writeResult = (await store.setJSON(
      key,
      decision.value,
      snapshot && snapshot.etag ? { onlyIfMatch: snapshot.etag } : { onlyIfNew: true }
    )) as { modified?: boolean } | undefined;

    // Real Netlify Blobs always returns { modified }. Treat a missing result as success.
    if (!writeResult || writeResult.modified !== false) return decision.result;
    await backoff(attempt);
  }
  throw new CasConflictError(key);
}

/** Unwraps the `{ updatedAt, value }` envelope used by every store key. */
export function envelopeValue(raw: unknown): unknown {
  if (raw && typeof raw === "object" && "value" in (raw as Record<string, unknown>)) {
    return (raw as Record<string, unknown>).value;
  }
  return raw ?? null;
}
