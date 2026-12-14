// ============================================================================
// CONDITIONAL-WRITE SELF-TEST (Stage 0)
// ----------------------------------------------------------------------------
// Verifies, against a real Netlify Blobs store, the guarantees that later
// stages depend on:
//   1. `onlyIfNew`   — of N simultaneous creates of one key, exactly 1 wins.
//   2. `onlyIfMatch` — of N simultaneous writes with the same ETag, exactly 1 wins.
//   3. A stale ETag is rejected after the record changed.
//   4. Read → modify → conditional write with retry loses no update under
//      N concurrent writers (final counter === N).
// Runs only on scratch keys of a dedicated "-preview" store.
// ============================================================================

export interface CasWriteResult {
  modified: boolean;
  etag?: string;
}

export interface CasStoreLike {
  getWithMetadata(
    key: string,
    options: { type: "json"; consistency?: "strong" }
  ): Promise<{ data: unknown; etag?: string } | null>;
  setJSON(
    key: string,
    value: unknown,
    options?: { onlyIfNew?: boolean; onlyIfMatch?: string }
  ): Promise<CasWriteResult>;
  delete(key: string): Promise<unknown>;
}

export interface CasCheckResult {
  name: string;
  passed: boolean;
  expected: string;
  observed: string;
}

export interface CasSelfTestReport {
  runId: string;
  concurrency: number;
  passed: boolean;
  checks: CasCheckResult[];
  counterRetries: number;
  durationMs: number;
}

const MAX_CAS_ATTEMPTS = 200;

export async function runCasSelfTest(
  store: CasStoreLike,
  options: { runId: string; concurrency?: number; now?: () => number }
): Promise<CasSelfTestReport> {
  const now = options.now ?? Date.now;
  const started = now();
  const n = Math.max(2, Math.min(options.concurrency ?? 20, 50));
  const prefix = `selftest/${options.runId}`;
  const keys = {
    create: `${prefix}/only-if-new`,
    match: `${prefix}/only-if-match`,
    counter: `${prefix}/counter`,
  };
  const checks: CasCheckResult[] = [];
  let counterRetries = 0;

  try {
    // 1. onlyIfNew race
    const createResults = await Promise.all(
      Array.from({ length: n }, (_, i) =>
        store.setJSON(keys.create, { writer: i }, { onlyIfNew: true })
      )
    );
    const createWins = createResults.filter((r) => r.modified).length;
    checks.push({
      name: "onlyIfNew: exactly one of N simultaneous creates succeeds",
      passed: createWins === 1,
      expected: "1",
      observed: String(createWins),
    });

    // 2. onlyIfMatch race with one shared ETag
    await store.setJSON(keys.match, { version: 0 });
    const base = await store.getWithMetadata(keys.match, { type: "json", consistency: "strong" });
    const baseEtag = base?.etag || "";
    const matchResults = await Promise.all(
      Array.from({ length: n }, (_, i) =>
        store.setJSON(keys.match, { version: 1, writer: i }, { onlyIfMatch: baseEtag })
      )
    );
    const matchWins = matchResults.filter((r) => r.modified).length;
    checks.push({
      name: "onlyIfMatch: exactly one of N writes with the same ETag succeeds",
      passed: Boolean(baseEtag) && matchWins === 1,
      expected: "1",
      observed: baseEtag ? String(matchWins) : "no ETag returned",
    });

    // 3. Stale ETag rejected
    const stale = await store.setJSON(keys.match, { version: 2 }, { onlyIfMatch: baseEtag });
    checks.push({
      name: "stale ETag is rejected after the record changed",
      passed: stale.modified === false,
      expected: "modified=false",
      observed: `modified=${stale.modified}`,
    });

    // 4. Concurrent read-modify-conditional-write counter
    await store.setJSON(keys.counter, { count: 0 });
    const workerOutcomes = await Promise.all(
      Array.from({ length: n }, async () => {
        for (let attempt = 1; attempt <= MAX_CAS_ATTEMPTS; attempt++) {
          const cur = await store.getWithMetadata(keys.counter, {
            type: "json",
            consistency: "strong",
          });
          const count = Number((cur?.data as { count?: number } | null)?.count ?? 0);
          const res = await store.setJSON(
            keys.counter,
            { count: count + 1 },
            { onlyIfMatch: cur?.etag || "" }
          );
          if (res.modified) return attempt - 1;
        }
        return -1;
      })
    );
    counterRetries = workerOutcomes.filter((r) => r > 0).reduce((a, b) => a + b, 0);
    const gaveUp = workerOutcomes.filter((r) => r < 0).length;
    const final = await store.getWithMetadata(keys.counter, { type: "json", consistency: "strong" });
    const finalCount = Number((final?.data as { count?: number } | null)?.count ?? -1);
    checks.push({
      name: "conditional read-modify-write loses no update under N concurrent writers",
      passed: finalCount === n && gaveUp === 0,
      expected: String(n),
      observed: `${finalCount}${gaveUp ? ` (${gaveUp} writers gave up)` : ""}`,
    });
  } finally {
    // Scratch keys only — never touches application data.
    await Promise.all(Object.values(keys).map((k) => store.delete(k).catch(() => undefined)));
  }

  return {
    runId: options.runId,
    concurrency: n,
    passed: checks.every((c) => c.passed),
    checks,
    counterRetries,
    durationMs: now() - started,
  };
}
