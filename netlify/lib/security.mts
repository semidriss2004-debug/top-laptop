import {
  createHash,
  createHmac,
  pbkdf2Sync,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import { getStore } from "@netlify/blobs";
import type { Context } from "@netlify/functions";
import { casUpdate, type CasCapableStore } from "./cas.mts";
import { revOf, sameContent, staleRecord, type Refusal } from "./records.mts";
import {
  isVercelPreviewOrigin,
  STORE_ENV_HEADER,
  type StoreEnvironment,
} from "./environment.mts";

// ============================================================================
// CONSTANTS & ENVIRONMENT HELPERS
// ============================================================================

export const PRODUCTION_ALLOWED_ORIGINS = [
  "https://top-laptop.vercel.app",
  "https://top-laptop-dz-store.netlify.app",
  "https://toplaptop.store",
  "https://www.toplaptop.store",
] as const;

const LOCAL_DEV_ALLOWED_ORIGINS = [
  "http://localhost:3000",
  "http://localhost:5173",
  "http://127.0.0.1:3000",
  "http://127.0.0.1:5173",
] as const;

export const BOOTSTRAP_EMPLOYEE_ID = "emp-bootstrap-admin";
export const RATE_LIMIT_STORE_NAME = "top-laptop-auth-ratelimit";
export const DEFAULT_SESSION_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours
export const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
export const RATE_LIMIT_MAX_ATTEMPTS = 5;
export const RATE_LIMIT_LOCKOUT_MS = 15 * 60 * 1000; // 15 minutes

const PBKDF2_PREFIX = "pbkdf2_sha256";
const PBKDF2_ITERATIONS = 120_000;
const PBKDF2_KEYLEN = 32;

export interface BlobStoreLike {
  get(key: string, options?: { type?: "json"; consistency?: "strong" }): Promise<unknown>;
  setJSON(key: string, value: unknown): Promise<unknown>;
  delete?(key: string): Promise<unknown>;
}

export interface ServerEmployeeRecord {
  id: string;
  name: string;
  email: string;
  role: string;
  isActive?: boolean;
  passcode?: string;
  passcodeHash?: string;
  customPermissions?: string[];
  createdAt?: string;
  lastLoginAt?: string;
  [key: string]: unknown;
}

export interface SanitizedEmployeeRecord {
  id: string;
  name: string;
  email: string;
  role: string;
  isActive: boolean;
  customPermissions: string[];
  createdAt: string;
  lastLoginAt?: string;
  rev?: number;
}

export interface AuthenticatedPrincipal {
  employee: ServerEmployeeRecord;
  sanitizedEmployee: SanitizedEmployeeRecord;
  isSuperAdmin: boolean;
  isBootstrap: boolean;
  permissions: Set<string>;
  tokenExpiresAt: number;
}

export function readServerEnv(name: string): string {
  const netlifyVal = (globalThis as { Netlify?: { env?: { get?: (k: string) => string | undefined } } })
    .Netlify?.env?.get?.(name);
  if (typeof netlifyVal === "string" && netlifyVal.trim()) {
    return netlifyVal.trim();
  }
  const nodeVal = typeof process !== "undefined" ? process.env?.[name] : undefined;
  return typeof nodeVal === "string" ? nodeVal.trim() : "";
}

export function getSessionSecret(): string {
  const secret = readServerEnv("ADMIN_SESSION_SECRET");
  return secret.length >= 16 ? secret : "";
}

export function getBootstrapAdminKey(): string {
  return readServerEnv("BOOTSTRAP_ADMIN_KEY");
}

export function getSessionTtlMs(): number {
  const raw = Number(readServerEnv("ADMIN_SESSION_TTL_MS"));
  if (Number.isFinite(raw) && raw >= 1000 && raw <= 24 * 60 * 60 * 1000) {
    return Math.floor(raw);
  }
  return DEFAULT_SESSION_TTL_MS;
}

// ============================================================================
// STRICT CORS ENFORCEMENT
// ============================================================================

function isLocalRuntime(req: Request): boolean {
  if (readServerEnv("NETLIFY_DEV") === "true" || readServerEnv("TOP_LAPTOP_LOCAL_TEST") === "true") {
    return true;
  }
  try {
    const host = new URL(req.url).hostname.toLowerCase();
    return host === "localhost" || host === "127.0.0.1";
  } catch {
    return false;
  }
}

export function getAllowedOriginsForRequest(
  req: Request,
  env: StoreEnvironment = "production"
): Set<string> {
  const allowed = new Set<string>(PRODUCTION_ALLOWED_ORIGINS);
  if (isLocalRuntime(req)) {
    for (const localOrigin of LOCAL_DEV_ALLOWED_ORIGINS) {
      allowed.add(localOrigin);
    }
  }
  if (env === "preview") {
    // A preview backend only holds isolated test data. It accepts its own deploy
    // origin (Netlify deploy preview / branch deploy frontend, same-origin POSTs).
    try {
      allowed.add(new URL(req.url).origin);
    } catch {
      // ignore malformed request URL
    }
  }
  return allowed;
}

function isOriginAllowed(origin: string, req: Request, env: StoreEnvironment): boolean {
  if (getAllowedOriginsForRequest(req, env).has(origin)) return true;
  // Vercel preview frontends may only ever talk to a PREVIEW backend.
  return env === "preview" && isVercelPreviewOrigin(origin);
}

export function evaluateCors(
  req: Request,
  methods = "GET, POST, PUT, DELETE, OPTIONS",
  env: StoreEnvironment = "production"
): { allowed: boolean; headers: Record<string, string> } {
  const rawOrigin = req.headers.get("origin");
  const baseHeaders: Record<string, string> = {
    Vary: "Origin",
    "Access-Control-Allow-Methods": methods,
    "Access-Control-Allow-Headers":
      "Content-Type, Accept, Cache-Control, Pragma, Authorization, X-Store-Session",
    "Access-Control-Expose-Headers": `Retry-After, ${STORE_ENV_HEADER}`,
    "Access-Control-Max-Age": "86400",
    [STORE_ENV_HEADER]: env,
  };

  if (!rawOrigin) {
    // Non-CORS same-origin or server-to-server request (never emit wildcard '*')
    return { allowed: true, headers: baseHeaders };
  }

  const normalizedOrigin = rawOrigin.trim().replace(/\/+$/, "");
  if (!isOriginAllowed(normalizedOrigin, req, env)) {
    return { allowed: false, headers: { Vary: "Origin", [STORE_ENV_HEADER]: env } };
  }

  return {
    allowed: true,
    headers: {
      ...baseHeaders,
      "Access-Control-Allow-Origin": normalizedOrigin,
    },
  };
}

// ============================================================================
// CRYPTOGRAPHIC PASSWORD HASHING & CONSTANT-TIME VERIFICATION
// ============================================================================

function constantTimeStringEqual(a: string, b: string): boolean {
  const hashA = createHash("sha256").update(a, "utf8").digest();
  const hashB = createHash("sha256").update(b, "utf8").digest();
  return timingSafeEqual(hashA, hashB) && a.length === b.length;
}

export function hashPasscode(plainPasscode: string): string {
  const trimmed = plainPasscode.trim();
  if (!trimmed) {
    throw new Error("Passcode cannot be empty");
  }
  const salt = randomBytes(16);
  const derived = pbkdf2Sync(trimmed, salt, PBKDF2_ITERATIONS, PBKDF2_KEYLEN, "sha256");
  return `${PBKDF2_PREFIX}$${PBKDF2_ITERATIONS}$${salt.toString("hex")}$${derived.toString("hex")}`;
}

export function verifyPasscodeHash(plainPasscode: string, encodedHash: string): boolean {
  const parts = encodedHash.split("$");
  if (parts.length !== 4 || parts[0] !== PBKDF2_PREFIX) {
    return false;
  }
  const iterations = Number(parts[1]);
  const saltHex = parts[2];
  const expectedHex = parts[3];
  if (
    !Number.isInteger(iterations) ||
    iterations < 10_000 ||
    iterations > 1_000_000 ||
    !/^[0-9a-f]+$/i.test(saltHex) ||
    !/^[0-9a-f]+$/i.test(expectedHex) ||
    expectedHex.length % 2 !== 0
  ) {
    return false;
  }
  const saltBuf = Buffer.from(saltHex, "hex");
  const expectedBuf = Buffer.from(expectedHex, "hex");
  const actualBuf = pbkdf2Sync(
    plainPasscode,
    saltBuf,
    iterations,
    expectedBuf.length,
    "sha256"
  );
  return actualBuf.length === expectedBuf.length && timingSafeEqual(actualBuf, expectedBuf);
}

export const MIN_PASSCODE_LENGTH = 8;

/**
 * Rules for a NEW code. Codes already in use keep working until they are changed.
 * The code alone identifies the employee, so two accounts can never share one.
 */
export function newPasscodeProblem(code: string, others: ServerEmployeeRecord[]): string | null {
  if (code.length < MIN_PASSCODE_LENGTH) return `Employee passcode must be at least ${MIN_PASSCODE_LENGTH} characters`;
  if (code.length > 128) return "Employee passcode is too long";
  const steps = Array.from(code).slice(1).map((c, i) => c.charCodeAt(0) - code.charCodeAt(i));
  if (new Set(code).size < 4 || steps.every((d) => d === 1) || steps.every((d) => d === -1)) {
    return "This passcode is too easy to guess";
  }
  if (others.some((e) => verifyEmployeePasscode(code, { ...e, isActive: true }))) return "Choose a different passcode";
  return null;
}

/**
 * Verifies an employee's passcode against `passcodeHash` (PBKDF2-SHA256) when present,
 * or non-destructively falls back in constant time to legacy `passcode` stored in Netlify Blobs.
 * Never mutates or migrates production records.
 */
export function verifyEmployeePasscode(
  submittedPasscode: string,
  emp: ServerEmployeeRecord
): boolean {
  const trimmed = submittedPasscode.trim();
  if (!trimmed || !emp || emp.isActive === false) {
    return false;
  }
  if (typeof emp.passcodeHash === "string" && emp.passcodeHash.startsWith(`${PBKDF2_PREFIX}$`)) {
    return verifyPasscodeHash(trimmed, emp.passcodeHash);
  }
  if (typeof emp.passcode === "string" && emp.passcode.trim().length > 0) {
    return constantTimeStringEqual(trimmed, emp.passcode.trim());
  }
  return false;
}

export function verifyBootstrapPasscode(submittedPasscode: string): boolean {
  const trimmed = submittedPasscode.trim();
  const bootstrapKey = getBootstrapAdminKey();
  if (!trimmed || !bootstrapKey) {
    return false;
  }
  return constantTimeStringEqual(trimmed, bootstrapKey);
}

function computeCredentialFingerprint(credentialMaterial: string, sessionSecret: string): string {
  return createHmac("sha256", sessionSecret)
    .update(`cfp:${credentialMaterial}`, "utf8")
    .digest("hex")
    .slice(0, 24);
}

function getEmployeeCredentialMaterial(emp: ServerEmployeeRecord): string {
  if (typeof emp.passcodeHash === "string" && emp.passcodeHash) {
    return `h:${emp.passcodeHash}`;
  }
  if (typeof emp.passcode === "string" && emp.passcode) {
    return `p:${emp.passcode.trim()}`;
  }
  return "";
}

// ============================================================================
// SHORT-LIVED STATELESS HMAC-SHA256 SESSION TOKENS
// ============================================================================

interface SessionTokenClaims {
  v: 1;
  sub: string;
  role: string;
  cfp: string;
  iat: number;
  exp: number;
  jti: string;
  /** Present only on tokens minted by a non-production (preview) backend. */
  env?: "preview";
}

export function issueSessionToken(
  emp: ServerEmployeeRecord,
  options?: {
    now?: number;
    ttlMs?: number;
    secret?: string;
    isBootstrap?: boolean;
    env?: StoreEnvironment;
  }
): { token: string; expiresAt: number } {
  const secret = options?.secret ?? getSessionSecret();
  if (!secret) {
    throw new Error("ADMIN_SESSION_SECRET is not configured");
  }
  const now = options?.now ?? Date.now();
  const ttlMs = options?.ttlMs ?? getSessionTtlMs();
  const expiresAt = now + ttlMs;
  const credMaterial = options?.isBootstrap
    ? `bootstrap:${getBootstrapAdminKey()}`
    : getEmployeeCredentialMaterial(emp);

  if (!credMaterial) {
    throw new Error("Employee has no valid credential material");
  }

  const claims: SessionTokenClaims = {
    v: 1,
    sub: emp.id,
    role: emp.role,
    cfp: computeCredentialFingerprint(credMaterial, secret),
    iat: now,
    exp: expiresAt,
    jti: randomBytes(16).toString("hex"),
  };
  // Tokens minted by a non-production backend are tagged so they can never be
  // replayed against production (and vice versa). Production tokens keep the
  // exact existing claim set, so live sessions are unaffected.
  if (options?.env === "preview") {
    claims.env = "preview";
  }

  const payloadB64 = Buffer.from(JSON.stringify(claims), "utf8").toString("base64url");
  const sigB64 = createHmac("sha256", secret).update(payloadB64, "utf8").digest("base64url");
  return {
    token: `${payloadB64}.${sigB64}`,
    expiresAt,
  };
}

export function verifySessionTokenFormat(
  token: string,
  options?: { now?: number; secret?: string; env?: StoreEnvironment }
):
  | { ok: true; claims: SessionTokenClaims }
  | { ok: false; code: "MISSING_SECRET" | "INVALID_TOKEN" | "SESSION_EXPIRED" } {
  const secret = options?.secret ?? getSessionSecret();
  if (!secret) {
    return { ok: false, code: "MISSING_SECRET" };
  }
  const trimmed = token.trim();
  const dotIdx = trimmed.indexOf(".");
  if (dotIdx <= 0 || dotIdx !== trimmed.lastIndexOf(".")) {
    return { ok: false, code: "INVALID_TOKEN" };
  }

  const payloadB64 = trimmed.slice(0, dotIdx);
  const sigB64 = trimmed.slice(dotIdx + 1);
  if (!payloadB64 || !sigB64) {
    return { ok: false, code: "INVALID_TOKEN" };
  }

  const expectedSigBuf = createHmac("sha256", secret).update(payloadB64, "utf8").digest();
  let actualSigBuf: Buffer;
  try {
    actualSigBuf = Buffer.from(sigB64, "base64url");
  } catch {
    return { ok: false, code: "INVALID_TOKEN" };
  }

  if (actualSigBuf.length !== expectedSigBuf.length || !timingSafeEqual(actualSigBuf, expectedSigBuf)) {
    return { ok: false, code: "INVALID_TOKEN" };
  }

  let claims: SessionTokenClaims;
  try {
    claims = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8")) as SessionTokenClaims;
  } catch {
    return { ok: false, code: "INVALID_TOKEN" };
  }

  if (
    !claims ||
    claims.v !== 1 ||
    typeof claims.sub !== "string" ||
    !claims.sub ||
    typeof claims.cfp !== "string" ||
    typeof claims.exp !== "number"
  ) {
    return { ok: false, code: "INVALID_TOKEN" };
  }

  // Environment binding: production accepts only untagged tokens; a preview
  // backend accepts only tokens it tagged as "preview".
  const expectedEnv: StoreEnvironment = options?.env ?? "production";
  if (expectedEnv === "production" ? claims.env !== undefined : claims.env !== "preview") {
    return { ok: false, code: "INVALID_TOKEN" };
  }

  const now = options?.now ?? Date.now();
  if (now >= claims.exp) {
    return { ok: false, code: "SESSION_EXPIRED" };
  }

  return { ok: true, claims };
}

export function extractBearerToken(req: Request): string {
  const authHeader = (req.headers.get("authorization") || "").trim();
  if (/^bearer\s+/i.test(authHeader)) {
    return authHeader.replace(/^bearer\s+/i, "").trim();
  }
  return (req.headers.get("x-store-session") || "").trim();
}

// ============================================================================
// RBAC PERMISSIONS & SANITIZATION (ZERO CREDENTIAL EXPOSURE)
// ============================================================================

const DOC_PERMISSIONS_ALL = [
  "view_documents",
  "issue_bl",
  "issue_proforma",
  "issue_facture",
  "issue_receipt",
  "cancel_documents",
  "manage_document_settings",
] as const;

function getDefaultDocPermissionsForRole(role: string): string[] {
  switch (role) {
    case "SUPER_ADMIN":
    case "MANAGER":
      return [...DOC_PERMISSIONS_ALL, "manage_customers"];
    case "ACCOUNTANT":
      return [
        "view_documents",
        "issue_proforma",
        "issue_facture",
        "issue_receipt",
        "cancel_documents",
        "manage_document_settings",
        "manage_customers",
      ];
    case "DELIVERY_MANAGER":
      return ["view_documents", "issue_bl"];
    case "SALES_AGENT":
      return ["view_documents", "issue_proforma", "issue_bl", "manage_customers"];
    case "CASHIER":
      return ["view_documents", "issue_receipt"];
    default:
      return [];
  }
}

function samePermissions(a: string[], b: string[]): boolean {
  return JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());
}

/**
 * The permissions stored on the account are the permissions it has: an empty list
 * means none. Role defaults apply only to an old record that has no list at all.
 */
export function computeEffectivePermissions(emp: ServerEmployeeRecord): string[] {
  if (!Array.isArray(emp.customPermissions)) return getDefaultDocPermissionsForRole(emp.role);
  return Array.from(new Set(emp.customPermissions.filter((p): p is string => typeof p === "string")));
}

/**
 * Strips `passcode`, `passcodeHash`, and any unknown sensitive fields so credentials
 * NEVER leave the server in any response.
 */
export function sanitizeEmployeeForClient(emp: ServerEmployeeRecord): SanitizedEmployeeRecord {
  const effectivePerms = computeEffectivePermissions(emp);
  const sanitized: SanitizedEmployeeRecord = {
    id: String(emp.id || ""),
    name: String(emp.name || ""),
    email: String(emp.email || ""),
    role: String(emp.role || "SALES_AGENT"),
    isActive: emp.isActive !== false,
    customPermissions: effectivePerms,
    createdAt: typeof emp.createdAt === "string" ? emp.createdAt : new Date().toISOString(),
  };
  if (typeof emp.lastLoginAt === "string" && emp.lastLoginAt) {
    sanitized.lastLoginAt = emp.lastLoginAt;
  }
  if (revOf(emp) > 0) sanitized.rev = revOf(emp);
  return sanitized;
}

export function sanitizeEmployeesForRole(
  allEmployees: ServerEmployeeRecord[],
  principal: AuthenticatedPrincipal
): SanitizedEmployeeRecord[] {
  const canViewAllStaff = principal.isSuperAdmin || principal.permissions.has("manage_employees");
  if (!canViewAllStaff) {
    // Low-privilege roles ONLY receive their own sanitized profile — never SUPER_ADMIN or other staff!
    return [principal.sanitizedEmployee];
  }
  return allEmployees.map(sanitizeEmployeeForClient);
}

export function unwrapBlobEnvelope(raw: unknown): unknown {
  if (raw && typeof raw === "object" && "value" in (raw as Record<string, unknown>)) {
    return (raw as { value: unknown }).value;
  }
  return raw;
}

export async function readServerEmployees(store: BlobStoreLike): Promise<ServerEmployeeRecord[]> {
  const raw = unwrapBlobEnvelope(await store.get("employees", { type: "json", consistency: "strong" }));
  if (!Array.isArray(raw)) return [];
  return raw.filter((e): e is ServerEmployeeRecord => Boolean(e && typeof e === "object" && typeof e.id === "string"));
}

/**
 * Authenticates an incoming request's Bearer session token against live employee state in Netlify Blobs.
 */
export async function authenticateRequest(
  req: Request,
  store: BlobStoreLike,
  options?: { now?: number; secret?: string; env?: StoreEnvironment }
): Promise<
  | { authenticated: true; principal: AuthenticatedPrincipal }
  | { authenticated: false; reason: "NO_TOKEN" | "INVALID_TOKEN" | "SESSION_EXPIRED" | "MISSING_SECRET" }
> {
  const token = extractBearerToken(req);
  if (!token) {
    return { authenticated: false, reason: "NO_TOKEN" };
  }

  const secret = options?.secret ?? getSessionSecret();
  const verified = verifySessionTokenFormat(token, { now: options?.now, secret, env: options?.env });
  if (!verified.ok) {
    return { authenticated: false, reason: verified.code };
  }

  const { claims } = verified;
  const employees = await readServerEmployees(store);

  if (employees.length === 0 && claims.sub === "emp-bootstrap-admin") {
    const bootstrapKey = getBootstrapAdminKey();
    if (!bootstrapKey) {
      return { authenticated: false, reason: "INVALID_TOKEN" };
    }
    const expectedCfp = computeCredentialFingerprint(`bootstrap:${bootstrapKey}`, secret);
    if (!constantTimeStringEqual(claims.cfp, expectedCfp)) {
      return { authenticated: false, reason: "INVALID_TOKEN" };
    }
    const bootstrapEmp: ServerEmployeeRecord = {
      id: "emp-bootstrap-admin",
      name: "Bootstrap Super Admin",
      email: "admin@toplaptop-dz.com",
      role: "SUPER_ADMIN",
      isActive: true,
      customPermissions: [],
      createdAt: new Date(claims.iat).toISOString(),
    };
    const sanitized = sanitizeEmployeeForClient(bootstrapEmp);
    return {
      authenticated: true,
      principal: {
        employee: bootstrapEmp,
        sanitizedEmployee: sanitized,
        isSuperAdmin: true,
        isBootstrap: true,
        permissions: new Set(sanitized.customPermissions),
        tokenExpiresAt: claims.exp,
      },
    };
  }

  const matched = employees.find((e) => e.id === claims.sub && e.isActive !== false);
  if (!matched) {
    return { authenticated: false, reason: "INVALID_TOKEN" };
  }

  const credMaterial = getEmployeeCredentialMaterial(matched);
  if (!credMaterial) {
    return { authenticated: false, reason: "INVALID_TOKEN" };
  }
  const expectedCfp = computeCredentialFingerprint(credMaterial, secret);
  if (!constantTimeStringEqual(claims.cfp, expectedCfp)) {
    return { authenticated: false, reason: "INVALID_TOKEN" };
  }

  const sanitized = sanitizeEmployeeForClient(matched);
  const isSuperAdmin = matched.role === "SUPER_ADMIN";
  return {
    authenticated: true,
    principal: {
      employee: matched,
      sanitizedEmployee: sanitized,
      isSuperAdmin,
      isBootstrap: false,
      permissions: new Set(sanitized.customPermissions),
      tokenExpiresAt: claims.exp,
    },
  };
}

// ============================================================================
// SAFE EMPLOYEE WRITE RECONCILIATION (HASHES NEW PASSCODES, PROTECTS SUPER_ADMIN)
// ============================================================================

export function reconcileEmployeesWrite(
  incomingRaw: unknown,
  existingEmployees: ServerEmployeeRecord[],
  principal: AuthenticatedPrincipal
): { ok: true; employees: ServerEmployeeRecord[] } | Refusal {
  if (!principal.isSuperAdmin && !principal.permissions.has("manage_employees")) {
    return { ok: false, status: 403, error: "Forbidden: manage_employees permission required" };
  }
  if (!Array.isArray(incomingRaw) || incomingRaw.length === 0) {
    return { ok: false, status: 400, error: "Employees list cannot be empty" };
  }

  const existingById = new Map(existingEmployees.map((e) => [e.id, e]));
  const incomingIds = new Set<string>();

  // Stage 5: only a Super Admin may create, delete or edit employees (including
  // roles, permissions and passcodes). Anyone else holding manage_employees may
  // only switch isActive on accounts that are neither Super Admin nor their own.
  if (!principal.isSuperAdmin) {
    const incomingList = incomingRaw as Record<string, unknown>[];
    const seen = new Set<string>();
    for (const item of incomingList) {
      const id = item && typeof item.id === "string" ? item.id.trim() : "";
      if (id === BOOTSTRAP_EMPLOYEE_ID && !existingById.has(id)) continue;
      const prev = existingById.get(id);
      if (!prev) {
        return { ok: false, status: 403, error: "Forbidden: only a Super Admin can create employees" };
      }
      seen.add(id);
      const samePerms =
        JSON.stringify([...(prev.customPermissions || [])].sort()) ===
        JSON.stringify(
          [...(Array.isArray(item.customPermissions) ? (item.customPermissions as unknown[]) : prev.customPermissions || [])]
            .map(String)
            .sort()
        );
      const passcodeSupplied = typeof item.passcode === "string" && item.passcode.trim().length > 0;
      const changedIdentity =
        (typeof item.name === "string" && item.name.trim() !== prev.name) ||
        (typeof item.email === "string" && item.email.trim() !== prev.email) ||
        (typeof item.role === "string" && item.role.trim() !== prev.role) ||
        !samePerms ||
        passcodeSupplied;
      if (changedIdentity) {
        return {
          ok: false,
          status: 403,
          error: "Forbidden: only a Super Admin can change names, roles, permissions or passcodes",
        };
      }
      const activeChanged = (item.isActive !== false) !== (prev.isActive !== false);
      if (activeChanged && (prev.role === "SUPER_ADMIN" || prev.id === principal.employee.id)) {
        return {
          ok: false,
          status: 403,
          error: "Forbidden: you can only (de)activate accounts that are not Super Admin and not your own",
        };
      }
    }
    if (existingEmployees.some((e) => !seen.has(e.id))) {
      return { ok: false, status: 403, error: "Forbidden: only a Super Admin can delete employees" };
    }
  }

  // Non-SUPER_ADMIN cannot delete or deactivate any existing SUPER_ADMIN
  if (!principal.isSuperAdmin) {
    for (const prev of existingEmployees) {
      if (prev.role === "SUPER_ADMIN") {
        const inc = (incomingRaw as Record<string, unknown>[]).find((x) => x && x.id === prev.id);
        if (!inc) {
          return {
            ok: false,
            status: 403,
            error: "Forbidden: only SUPER_ADMIN can remove a SUPER_ADMIN account",
          };
        }
      }
    }
  }

  const nextEmployees: ServerEmployeeRecord[] = [];

  for (const rawItem of incomingRaw) {
    if (!rawItem || typeof rawItem !== "object") {
      return { ok: false, status: 400, error: "Invalid employee record" };
    }
    const item = rawItem as Record<string, unknown>;
    const id = typeof item.id === "string" ? item.id.trim() : "";
    const name = typeof item.name === "string" ? item.name.trim() : "";
    const email = typeof item.email === "string" ? item.email.trim() : "";
    const role = typeof item.role === "string" ? item.role.trim() : "";
    if (!id || !name || !email || !role) {
      return { ok: false, status: 400, error: "Employee id, name, email, and role are required" };
    }
    if (incomingIds.has(id)) {
      return { ok: false, status: 400, error: `Duplicate employee id: ${id}` };
    }
    incomingIds.add(id);

    const prev = existingById.get(id);

    // The temporary "Bootstrap Super Admin" (empty store only) is a session-only
    // identity, never a stored employee. Clients send it back inside the full
    // employees list; drop it instead of rejecting the write for lacking a passcode.
    if (id === BOOTSTRAP_EMPLOYEE_ID && !prev) {
      continue;
    }
    const suppliedPasscode = typeof item.passcode === "string" ? item.passcode.trim() : "";

    // Privilege escalation & SUPER_ADMIN protection checks for non-SUPER_ADMIN callers
    if (!principal.isSuperAdmin) {
      if (prev?.role === "SUPER_ADMIN") {
        // Non-SUPER_ADMIN must keep existing SUPER_ADMIN record 100% untouched
        nextEmployees.push(prev);
        if (
          role !== "SUPER_ADMIN" ||
          item.isActive === false ||
          suppliedPasscode.length > 0 ||
          name !== prev.name ||
          email !== prev.email
        ) {
          return {
            ok: false,
            status: 403,
            error: "Forbidden: only SUPER_ADMIN can modify a SUPER_ADMIN account",
          };
        }
        continue;
      }
      if (role === "SUPER_ADMIN") {
        return {
          ok: false,
          status: 403,
          error: "Forbidden: only SUPER_ADMIN can assign the SUPER_ADMIN role",
        };
      }
    }

    let credentialPatch: { passcodeHash?: string; passcode?: string };
    if (suppliedPasscode.length > 0) {
      const problem = newPasscodeProblem(suppliedPasscode, existingEmployees.filter((e) => e.id !== id));
      if (problem) return { ok: false, status: 400, error: problem };
      credentialPatch = { passcodeHash: hashPasscode(suppliedPasscode) };
    } else if (prev) {
      // Preserve existing credential in Netlify Blobs without mutating legacy records
      credentialPatch = {};
      if (typeof prev.passcodeHash === "string" && prev.passcodeHash) {
        credentialPatch.passcodeHash = prev.passcodeHash;
      }
      if (typeof prev.passcode === "string" && prev.passcode) {
        credentialPatch.passcode = prev.passcode;
      }
      if (!credentialPatch.passcodeHash && !credentialPatch.passcode) {
        return { ok: false, status: 400, error: `Employee ${id} has no credential; set a passcode` };
      }
    } else {
      return { ok: false, status: 400, error: "Passcode is required when creating a new employee" };
    }

    const customPermissions = Array.isArray(item.customPermissions)
      ? item.customPermissions.filter((p): p is string => typeof p === "string")
      : prev?.customPermissions || [];

    const built: ServerEmployeeRecord = {
      id,
      name,
      email,
      role,
      isActive: item.isActive !== false,
      customPermissions,
      createdAt:
        typeof item.createdAt === "string" && item.createdAt
          ? item.createdAt
          : prev?.createdAt || new Date().toISOString(),
      ...credentialPatch,
    };
    const lastLogin =
      typeof item.lastLoginAt === "string" && item.lastLoginAt
        ? item.lastLoginAt
        : prev?.lastLoginAt;
    if (lastLogin) {
      built.lastLoginAt = lastLogin;
    }
    if (prev) {
      // The list shows effective permissions; sending them back is not a change.
      if (!Array.isArray(prev.customPermissions) && samePermissions(customPermissions, computeEffectivePermissions(prev))) {
        delete built.customPermissions;
      }
      if (sameContent(prev, built)) {
        nextEmployees.push(prev);
        continue;
      }
      // An old copy of the list must not bring back a removed permission or account state.
      if (revOf(prev) !== revOf(item)) return staleRecord(id);
    }
    nextEmployees.push({ ...built, rev: revOf(prev) + 1 });
  }

  const hasActiveSuperAdmin = nextEmployees.some(
    (e) => e.role === "SUPER_ADMIN" && e.isActive !== false
  );
  if (!hasActiveSuperAdmin) {
    return {
      ok: false,
      status: 400,
      error: principal.isBootstrap
        ? "The first employee account must be an active SUPER_ADMIN"
        : "At least one active SUPER_ADMIN account must remain enabled",
    };
  }

  return { ok: true, employees: nextEmployees };
}

// ============================================================================
// SHARED STATELESS RATE LIMITING (DEDICATED NETLIFY BLOBS STORE + FALLBACK)
// ============================================================================

interface RateLimitState {
  /** Failures of the last 15 minutes; a successful login clears them. */
  failures: number[];
  /** Failures of the last 24 hours; nothing clears them, so a valid code cannot reset the count. */
  day: number[];
  lockedUntil?: number;
  /** Last successful login from this address. */
  lastSuccess?: number;
}

/** Failed attempts one address may make in 24 hours, whatever it does in between. */
export const RATE_LIMIT_MAX_PER_DAY = 40;
/** Failed attempts from all addresses together in 15 minutes before unknown addresses must wait. */
export const RATE_LIMIT_GLOBAL_MAX = 200;
const DAY_MS = 24 * 60 * 60 * 1000;
const KNOWN_ADDRESS_MS = 30 * DAY_MS;
const GLOBAL_KEY = "rl_global";

const memoryRateLimitFallback = new Map<string, RateLimitState>();

export function resetMemoryRateLimitForTests(): void {
  memoryRateLimitFallback.clear();
}

export function extractClientIp(req: Request, context?: Context): string {
  const ctxIp = typeof context?.ip === "string" ? context.ip.trim() : "";
  if (ctxIp) return ctxIp;
  const nfIp = (req.headers.get("x-nf-client-connection-ip") || "").trim();
  if (nfIp) return nfIp;
  const xff = (req.headers.get("x-forwarded-for") || "").split(",")[0]?.trim() || "";
  if (xff) return xff;
  return "unknown-ip";
}

function buildRateLimitKey(ip: string): string {
  return "rl_" + createHash("sha256").update(ip, "utf8").digest("hex").slice(0, 32);
}

function resolveRateLimitStore(injected?: BlobStoreLike | null): BlobStoreLike | null {
  if (injected !== undefined) return injected;
  try {
    return getStore({ name: RATE_LIMIT_STORE_NAME, consistency: "strong" });
  } catch {
    return null;
  }
}

function parseRateLimitState(raw: unknown): RateLimitState {
  const rec = (raw && typeof raw === "object" ? raw : {}) as Partial<RateLimitState>;
  const times = (v: unknown) => (Array.isArray(v) ? v.filter((t): t is number => typeof t === "number") : []);
  return {
    failures: times(rec.failures),
    day: times(rec.day),
    ...(typeof rec.lockedUntil === "number" ? { lockedUntil: rec.lockedUntil } : {}),
    ...(typeof rec.lastSuccess === "number" ? { lastSuccess: rec.lastSuccess } : {}),
  };
}

async function readRateLimitEntry(rlKey: string, rlStore: BlobStoreLike | null): Promise<RateLimitState> {
  if (rlStore) {
    try {
      const raw = await rlStore.get(rlKey, { type: "json", consistency: "strong" });
      if (raw && typeof raw === "object") return parseRateLimitState(raw);
    } catch {
      // Fall back to the in-memory mirror if Blobs is not available
    }
  }
  return parseRateLimitState(memoryRateLimitFallback.get(rlKey));
}

/** Conditional write, so attempts sent at the same moment are all counted. */
async function updateRateLimitEntry(
  rlKey: string,
  rlStore: BlobStoreLike | null,
  change: (state: RateLimitState) => RateLimitState
): Promise<RateLimitState> {
  if (rlStore) {
    try {
      const next = await casUpdate<RateLimitState>(rlStore as unknown as CasCapableStore, rlKey, (current) => {
        const value = change(parseRateLimitState(current));
        return { write: true, value, result: value };
      });
      memoryRateLimitFallback.set(rlKey, next);
      return next;
    } catch {
      // In-memory counting still applies
    }
  }
  const next = change(parseRateLimitState(memoryRateLimitFallback.get(rlKey)));
  memoryRateLimitFallback.set(rlKey, next);
  return next;
}

const seconds = (ms: number) => Math.max(1, Math.ceil(ms / 1000));

export async function checkAuthRateLimit(
  ip: string,
  options?: { now?: number; rateLimitStore?: BlobStoreLike | null }
): Promise<{ allowed: true } | { allowed: false; retryAfterSeconds: number }> {
  const now = options?.now ?? Date.now();
  const rlStore = resolveRateLimitStore(options?.rateLimitStore);
  const state = await readRateLimitEntry(buildRateLimitKey(ip), rlStore);

  if (state.lockedUntil && state.lockedUntil > now) {
    return { allowed: false, retryAfterSeconds: seconds(state.lockedUntil - now) };
  }
  // Guessing spread over many addresses: everyone waits, except addresses that
  // staff have already signed in from.
  const known = state.lastSuccess !== undefined && now - state.lastSuccess < KNOWN_ADDRESS_MS;
  if (!known) {
    const all = (await readRateLimitEntry(GLOBAL_KEY, rlStore)).failures.filter((ts) => now - ts < RATE_LIMIT_WINDOW_MS);
    if (all.length >= RATE_LIMIT_GLOBAL_MAX) {
      return { allowed: false, retryAfterSeconds: seconds(Math.min(...all) + RATE_LIMIT_WINDOW_MS - now) };
    }
  }
  return { allowed: true };
}

export async function recordAuthFailure(
  ip: string,
  options?: { now?: number; rateLimitStore?: BlobStoreLike | null }
): Promise<{ locked: boolean; retryAfterSeconds?: number; remainingAttempts: number }> {
  const now = options?.now ?? Date.now();
  const rlStore = resolveRateLimitStore(options?.rateLimitStore);
  const [state] = await Promise.all([
    updateRateLimitEntry(buildRateLimitKey(ip), rlStore, (prev) => {
      const failures = [...prev.failures.filter((ts) => now - ts < RATE_LIMIT_WINDOW_MS), now];
      const day = [...prev.day.filter((ts) => now - ts < DAY_MS), now];
      const until =
        day.length >= RATE_LIMIT_MAX_PER_DAY
          ? day[day.length - RATE_LIMIT_MAX_PER_DAY] + DAY_MS
          : failures.length >= RATE_LIMIT_MAX_ATTEMPTS
            ? now + RATE_LIMIT_LOCKOUT_MS
            : 0;
      return {
        failures,
        day,
        ...(prev.lastSuccess !== undefined ? { lastSuccess: prev.lastSuccess } : {}),
        ...(until > now ? { lockedUntil: until } : {}),
      };
    }),
    updateRateLimitEntry(GLOBAL_KEY, rlStore, (prev) => ({
      failures: [...prev.failures.filter((ts) => now - ts < RATE_LIMIT_WINDOW_MS), now].slice(-RATE_LIMIT_GLOBAL_MAX),
      day: [],
    })),
  ]);
  if (state.lockedUntil && state.lockedUntil > now) {
    return { locked: true, retryAfterSeconds: seconds(state.lockedUntil - now), remainingAttempts: 0 };
  }
  return { locked: false, remainingAttempts: Math.max(0, RATE_LIMIT_MAX_ATTEMPTS - state.failures.length) };
}

/** After a successful login: clears the short window, keeps the daily count. */
export async function clearAuthRateLimit(
  ip: string,
  options?: { now?: number; rateLimitStore?: BlobStoreLike | null }
): Promise<void> {
  const now = options?.now ?? Date.now();
  await updateRateLimitEntry(buildRateLimitKey(ip), resolveRateLimitStore(options?.rateLimitStore), (prev) => ({
    failures: [],
    day: prev.day.filter((ts) => now - ts < DAY_MS),
    lastSuccess: now,
  }));
}
