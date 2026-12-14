// ============================================================================
// BACKEND ENDPOINT RESOLUTION (Stage 0 — preview/production isolation)
// ----------------------------------------------------------------------------
// Only the real production websites may talk to the production backend.
// Every other host FAILS CLOSED:
//   - Netlify deploy previews / branch deploys use their OWN functions
//     (same origin), which run against isolated "-preview" Blobs stores.
//   - Any other host (Vercel previews, local dev, unknown) uses an explicitly
//     configured Netlify preview backend, or no backend at all.
// ============================================================================

export const PRODUCTION_BACKEND_ORIGIN = 'https://top-laptop-dz-store.netlify.app';

/** Hosts that serve the LIVE website and must keep using production data. */
export const PRODUCTION_FRONTEND_HOSTS: ReadonlySet<string> = new Set([
  'toplaptop.store',
  'www.toplaptop.store',
  'top-laptop.vercel.app',
  'top-laptop-dz-store.netlify.app',
]);

/** Netlify deploy previews and branch deploys of the backend site. */
const NETLIFY_PREVIEW_HOST_RE = /^[a-z0-9-]+--top-laptop-dz-store\.netlify\.app$/;
const NETLIFY_PREVIEW_ORIGIN_RE = /^https:\/\/[a-z0-9-]+--top-laptop-dz-store\.netlify\.app$/;

const STORE_DATA_PATH = '/.netlify/functions/store-data';
const CUSTOMERS_FUNCTION_PATH = '/.netlify/functions/customers';
/** Same-origin path that never reaches any backend (offline mode). */
const DISABLED_BACKEND_BASE = '/__top-laptop-backend-disabled__';

export type BackendMode = 'production' | 'same-origin-preview' | 'configured-preview' | 'local-dev' | 'disabled';

export interface BackendEndpoints {
  mode: BackendMode;
  storeDataUrl: string;
  customersUrl: string;
}

function isLocalDevHost(host: string): boolean {
  return host === 'localhost' || host === '127.0.0.1' || /^192\.168\./.test(host);
}

/**
 * Pure resolver (unit-tested). `configuredPreviewOrigin` comes from the
 * build-time variable VITE_TEST_BACKEND_ORIGIN and is only honoured when it is
 * a Netlify deploy-preview/branch-deploy origin of this site — never production.
 */
export function resolveBackendEndpoints(
  hostname: string | null | undefined,
  configuredPreviewOrigin?: string | null
): BackendEndpoints {
  const host = (hostname || '').trim().toLowerCase();

  if (PRODUCTION_FRONTEND_HOSTS.has(host)) {
    return {
      mode: 'production',
      storeDataUrl: `${PRODUCTION_BACKEND_ORIGIN}${STORE_DATA_PATH}`,
      // On the Netlify production site, /api/customers is the same function (netlify.toml redirect).
      customersUrl: host.endsWith('.netlify.app') ? '/api/customers' : `${PRODUCTION_BACKEND_ORIGIN}${CUSTOMERS_FUNCTION_PATH}`,
    };
  }

  if (NETLIFY_PREVIEW_HOST_RE.test(host)) {
    return {
      mode: 'same-origin-preview',
      storeDataUrl: STORE_DATA_PATH,
      customersUrl: '/api/customers',
    };
  }

  const preview = (configuredPreviewOrigin || '').trim().replace(/\/+$/, '').toLowerCase();
  const previewOk = NETLIFY_PREVIEW_ORIGIN_RE.test(preview);

  if (isLocalDevHost(host)) {
    return {
      mode: previewOk ? 'configured-preview' : 'local-dev',
      storeDataUrl: previewOk ? `${preview}${STORE_DATA_PATH}` : `${DISABLED_BACKEND_BASE}/store-data`,
      // The Vite dev middleware serves /api/customers from data/customers.json.
      customersUrl: '/api/customers',
    };
  }

  if (previewOk) {
    return {
      mode: 'configured-preview',
      storeDataUrl: `${preview}${STORE_DATA_PATH}`,
      customersUrl: `${preview}${CUSTOMERS_FUNCTION_PATH}`,
    };
  }

  return {
    mode: 'disabled',
    storeDataUrl: `${DISABLED_BACKEND_BASE}/store-data`,
    customersUrl: `${DISABLED_BACKEND_BASE}/customers`,
  };
}

function readConfiguredPreviewOrigin(): string {
  try {
    const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
    return env?.VITE_TEST_BACKEND_ORIGIN || '';
  } catch {
    return '';
  }
}

export const BACKEND_ENDPOINTS: BackendEndpoints = resolveBackendEndpoints(
  typeof window === 'undefined' ? '' : window.location.hostname,
  readConfiguredPreviewOrigin()
);
