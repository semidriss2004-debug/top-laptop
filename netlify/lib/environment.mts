// ============================================================================
// DEPLOY-ENVIRONMENT ISOLATION (Stage 0)
// ----------------------------------------------------------------------------
// Production data must only ever be read or written by the PRODUCTION deploy.
// Every other Netlify deploy context (deploy previews, branch deploys, local
// `netlify dev`, unknown/missing context) is mapped to separate "-preview"
// Blobs stores. The mapping FAILS CLOSED: anything that is not positively
// identified as production is treated as preview.
// ============================================================================

export type StoreEnvironment = "production" | "preview";

export const PREVIEW_STORE_SUFFIX = "-preview";

/** Minimal shape of the Netlify Functions `Context` object that we rely on. */
export interface DeployContextLike {
  deploy?: { context?: unknown } | null;
}

function readEnvVar(name: string): string {
  const netlifyVal = (globalThis as { Netlify?: { env?: { get?: (k: string) => string | undefined } } })
    .Netlify?.env?.get?.(name);
  if (typeof netlifyVal === "string" && netlifyVal.trim()) {
    return netlifyVal.trim();
  }
  const nodeVal = typeof process !== "undefined" ? process.env?.[name] : undefined;
  return typeof nodeVal === "string" ? nodeVal.trim() : "";
}

/**
 * Returns the Netlify deploy context name ("production", "deploy-preview",
 * "branch-deploy", "dev", ...) or "" when it cannot be determined.
 * The per-request `context.deploy.context` is authoritative; the `CONTEXT`
 * environment variable is only a fallback when no request context exists.
 */
export function resolveDeployContextName(context?: DeployContextLike | null): string {
  const fromContext = context?.deploy?.context;
  if (typeof fromContext === "string" && fromContext.trim()) {
    return fromContext.trim();
  }
  return readEnvVar("CONTEXT");
}

export function resolveStoreEnvironment(context?: DeployContextLike | null): StoreEnvironment {
  return resolveDeployContextName(context) === "production" ? "production" : "preview";
}

/**
 * Production keeps the existing store names unchanged; every other environment
 * gets a separate store with the "-preview" suffix.
 */
export function scopedStoreName(baseName: string, env: StoreEnvironment): string {
  if (env === "production") return baseName;
  return baseName.endsWith(PREVIEW_STORE_SUFFIX) ? baseName : `${baseName}${PREVIEW_STORE_SUFFIX}`;
}

/**
 * Vercel preview deployments of this project (e.g.
 * https://top-laptop-git-<branch>-<team>.vercel.app). Only accepted by
 * NON-production backends, which only ever hold test data.
 */
const VERCEL_PREVIEW_ORIGIN_RE = /^https:\/\/top-laptop-[a-z0-9-]+\.vercel\.app$/;

export function isVercelPreviewOrigin(origin: string): boolean {
  return VERCEL_PREVIEW_ORIGIN_RE.test(origin);
}

export const STORE_ENV_HEADER = "X-Top-Laptop-Store-Env";
