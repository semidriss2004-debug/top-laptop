// Shared in-memory test kit: a Netlify-Blobs-like store with ETags and
// onlyIfNew / onlyIfMatch conditional writes, plus request helpers.
import { createStoreDataHandler } from "../../netlify/functions/store-data.mts";
import { hashPasscode, resetMemoryRateLimitForTests } from "../../netlify/lib/security.mts";

export const TEST_SECRET = "local-only-unit-test-hmac-secret-key-2026-testkit";
export const BACKEND = "https://top-laptop-dz-store.netlify.app";
export const PROD_CTX = { deploy: { context: "production" } } as any;
export const PREVIEW_CTX = { deploy: { context: "deploy-preview" } } as any;

type WriteOpts = { onlyIfNew?: boolean; onlyIfMatch?: string };

export class CasMemStore {
  private entries = new Map<string, { data: unknown; etag: string }>();
  private seq = 0;
  writes: string[] = [];
  /** When true, every read/write yields so concurrent callers interleave. */
  interleave = true;
  constructor(initial?: Record<string, unknown>) {
    for (const [k, v] of Object.entries(initial || {})) {
      this.entries.set(k, { data: structuredClone(v), etag: `"s${++this.seq}"` });
    }
  }
  private async tick() {
    if (this.interleave) await new Promise((r) => setImmediate(r));
  }
  async get(key: string, _opts?: unknown) {
    await this.tick();
    const e = this.entries.get(key);
    return e ? structuredClone(e.data) : null;
  }
  async getWithMetadata(key: string, _opts?: unknown) {
    await this.tick();
    const e = this.entries.get(key);
    return e ? { data: structuredClone(e.data), etag: e.etag, metadata: {} } : null;
  }
  async setJSON(key: string, value: unknown, options?: WriteOpts) {
    await this.tick();
    const cur = this.entries.get(key);
    if (options?.onlyIfNew && cur) return { modified: false };
    if (options?.onlyIfMatch !== undefined && (!cur || cur.etag !== options.onlyIfMatch)) {
      return { modified: false };
    }
    const etag = `"e${++this.seq}"`;
    this.entries.set(key, { data: structuredClone(value), etag });
    this.writes.push(key);
    return { modified: true, etag };
  }
  async delete(key: string) {
    await this.tick();
    this.entries.delete(key);
  }
  async list(opts?: { prefix?: string }) {
    const blobs = [...this.entries.keys()]
      .filter((k) => !opts?.prefix || k.startsWith(opts.prefix))
      .map((key) => ({ key, etag: this.entries.get(key)!.etag }));
    return { blobs, directories: [] as string[] };
  }
  peek(key: string): any {
    const e = this.entries.get(key);
    return e ? structuredClone(e.data) : null;
  }
  peekValue(key: string): any {
    const d = this.peek(key);
    return d && typeof d === "object" && "value" in d ? (d as any).value : d;
  }
  keys() {
    return [...this.entries.keys()];
  }
}

export function setupTestEnv() {
  process.env.ADMIN_SESSION_SECRET = TEST_SECRET;
  delete process.env.CONTEXT;
  delete process.env.NETLIFY_DEV;
  delete process.env.TOP_LAPTOP_LOCAL_TEST;
  resetMemoryRateLimitForTests();
}

export function employee(
  id: string,
  role: string,
  passcode: string,
  customPermissions: string[] = [],
  extra: Record<string, unknown> = {}
) {
  return {
    id,
    name: `Test ${id}`,
    email: `${id}@test.local`,
    role,
    isActive: true,
    customPermissions,
    passcodeHash: hashPasscode(passcode),
    createdAt: "2026-01-01T00:00:00.000Z",
    ...extra,
  };
}

export function env<T>(value: T, updatedAt = 1) {
  return { updatedAt, value };
}

type Handler = ReturnType<typeof createStoreDataHandler>;

let ipCounter = 10;
export async function call(
  handler: Handler,
  body: unknown,
  opts: { token?: string; method?: string; ctx?: any; ip?: string } = {}
) {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Origin: BACKEND,
    "x-nf-client-connection-ip": opts.ip || `10.0.0.${ipCounter++ % 250}`,
  };
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  const res = await handler(
    new Request(`${BACKEND}/.netlify/functions/store-data`, {
      method: opts.method || "POST",
      headers,
      body: opts.method === "GET" ? undefined : JSON.stringify(body),
    }),
    opts.ctx ?? PROD_CTX
  );
  const text = await res.text();
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  return { status: res.status, json, headers: res.headers };
}

export async function get(handler: Handler, query = "", token?: string, ctx?: any) {
  const headers: Record<string, string> = { Origin: BACKEND };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await handler(
    new Request(`${BACKEND}/.netlify/functions/store-data${query}`, { method: "GET", headers }),
    ctx ?? PROD_CTX
  );
  return { status: res.status, json: (await res.json()) as any, headers: res.headers };
}

export async function loginToken(handler: Handler, passcode: string, ctx?: any): Promise<string> {
  const r = await call(handler, { action: "login", passcode }, { ctx });
  if (r.status !== 200 || !r.json?.token) {
    throw new Error(`login failed: ${r.status} ${JSON.stringify(r.json)}`);
  }
  return r.json.token as string;
}
