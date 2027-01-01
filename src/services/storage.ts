// Multi-tier Timestamped Persistent Storage Service:
// 1. Netlify Blobs Cloud Storage (https://top-laptop-dz-store.netlify.app/.netlify/functions/store-data)
//    Works across Vercel (top-laptop.vercel.app), Netlify, and localhost across all devices (Phones & Computers)
// 2. IndexedDB (unlimited browser storage for large product images without 5MB localStorage QuotaExceededError)
// 3. LocalStorage fast synchronous cache with modification timestamps

import { BACKEND_ENDPOINTS } from './backendEndpoints';

const IDB_NAME = 'top_laptop_db_v1';
const IDB_STORE = 'keyval';
// Production sites use the production backend; previews never do (see backendEndpoints.ts).
export const CLOUD_ENDPOINT = BACKEND_ENDPOINTS.storeDataUrl;
const TIMESTAMPS_LS_KEY = 'top_laptop_timestamps_v1';
const DIRTY_KEYS_LS_KEY = 'top_laptop_dirty_keys_v1';
const LEGACY_AUTH_KEY_LS = 'top_laptop_auth_key';
const SESSION_STORAGE_KEY = 'top_laptop_session_v1';
const PRODUCTS_AUTHED_LS_KEY = 'top_laptop_products_authed_v1';

interface StoredSession {
  token: string;
  expiresAt: number;
}

let memorySession: StoredSession | null = null;
let sessionExpiryTimer: ReturnType<typeof setTimeout> | null = null;
let onUnauthorizedCallback: (() => void) | null = null;

export function stripEmployeeSecrets<T>(emp: T): T {
  if (!emp || typeof emp !== 'object') return emp;
  const clone = { ...(emp as Record<string, unknown>) };
  delete clone.passcode;
  delete clone.passcodeHash;
  return clone as T;
}

export function stripEmployeesListSecrets<T>(list: T): T {
  if (!Array.isArray(list)) return list;
  return list.map((item) => stripEmployeeSecrets(item)) as unknown as T;
}

function sanitizeStoredValueForBrowser<T>(key: StoreKey | string, value: T): T {
  if (key === 'employees' || key === 'top_laptop_employees') {
    return stripEmployeesListSecrets(value);
  }
  if (key === 'top_laptop_current_employee') {
    return stripEmployeeSecrets(value);
  }
  return value;
}

function purgeLegacyBrowserCredentials(): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(LEGACY_AUTH_KEY_LS);
    const rawCurrent = localStorage.getItem('top_laptop_current_employee');
    if (rawCurrent) {
      const parsed = JSON.parse(rawCurrent);
      if (parsed && typeof parsed === 'object' && ('passcode' in parsed || 'passcodeHash' in parsed)) {
        localStorage.setItem('top_laptop_current_employee', JSON.stringify(stripEmployeeSecrets(parsed)));
      }
    }
    const rawEmps = localStorage.getItem('top_laptop_employees');
    if (rawEmps) {
      const parsedEmps = JSON.parse(rawEmps);
      if (
        Array.isArray(parsedEmps) &&
        parsedEmps.some((e) => e && typeof e === 'object' && ('passcode' in e || 'passcodeHash' in e))
      ) {
        localStorage.setItem('top_laptop_employees', JSON.stringify(stripEmployeesListSecrets(parsedEmps)));
      }
    }
  } catch {
    // ignore storage errors
  }
}

purgeLegacyBrowserCredentials();

function scheduleSessionExpiry(expiresAt: number): void {
  if (sessionExpiryTimer) {
    clearTimeout(sessionExpiryTimer);
    sessionExpiryTimer = null;
  }
  const delay = Math.max(0, expiresAt - Date.now());
  sessionExpiryTimer = setTimeout(() => {
    clearCloudSession(true);
  }, Math.min(delay + 25, 2_147_483_647));
}

function readValidSession(): StoredSession | null {
  const now = Date.now();
  if (memorySession) {
    if (now < memorySession.expiresAt && memorySession.token) {
      return memorySession;
    }
    memorySession = null;
  }
  try {
    if (typeof sessionStorage === 'undefined') return null;
    const raw = sessionStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredSession>;
    if (
      parsed &&
      typeof parsed.token === 'string' &&
      parsed.token.trim() &&
      typeof parsed.expiresAt === 'number'
    ) {
      if (now < parsed.expiresAt) {
        memorySession = { token: parsed.token.trim(), expiresAt: parsed.expiresAt };
        scheduleSessionExpiry(parsed.expiresAt);
        return memorySession;
      }
      sessionStorage.removeItem(SESSION_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

export function setCloudSession(token: string | null, expiresAt?: number): void {
  if (sessionExpiryTimer) {
    clearTimeout(sessionExpiryTimer);
    sessionExpiryTimer = null;
  }
  try {
    localStorage.removeItem(LEGACY_AUTH_KEY_LS);
    if (token && token.trim() && typeof expiresAt === 'number' && expiresAt > Date.now()) {
      const session: StoredSession = { token: token.trim(), expiresAt };
      memorySession = session;
      if (typeof sessionStorage !== 'undefined') {
        sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
      }
      scheduleSessionExpiry(expiresAt);
    } else {
      memorySession = null;
      if (typeof sessionStorage !== 'undefined') {
        sessionStorage.removeItem(SESSION_STORAGE_KEY);
      }
    }
  } catch {
    // ignore storage errors
  }
}

export function clearCloudSession(notifyUnauthorized = false): void {
  setCloudSession(null);
  clearSensitiveAdminCache();
  if (notifyUnauthorized) {
    onUnauthorizedCallback?.();
  }
}

function hasAuthenticatedProductsCache(): boolean {
  try {
    return localStorage.getItem(PRODUCTS_AUTHED_LS_KEY) === '1';
  } catch {
    return false;
  }
}

export function setAuthenticatedProductsCache(isAuthed: boolean): void {
  try {
    localStorage.setItem(PRODUCTS_AUTHED_LS_KEY, isAuthed ? '1' : '0');
  } catch {
    // ignore storage errors
  }
}

// Local copies that hold customer, order, document or staff data. They are only
// filled while a staff member is signed in, so they are wiped on logout or when
// the session expires, so the next person on this browser cannot read them.
const SENSITIVE_LOCAL_KEYS: string[] = [
  LEGACY_AUTH_KEY_LS,
  'top_laptop_employees',
  'top_laptop_activity_logs',
  'top_laptop_current_employee',
  'top_laptop_orders_v2',
  'top_laptop_customers_v1',
  'top_laptop_commercial_documents_v1',
  'top_laptop_document_settings_v1',
  'top_laptop_inventory_movements',
  'top_laptop_backups',
];
const SENSITIVE_IDB_KEYS = [
  'employees',
  'activityLogs',
  'orders',
  'customers',
  'commercialDocuments',
  'documentSettings',
  'inventoryMovements',
  'backups',
];

export function clearSensitiveAdminCache(): void {
  const productsHeldStaffData = hasAuthenticatedProductsCache();
  try {
    for (const key of SENSITIVE_LOCAL_KEYS) {
      localStorage.removeItem(key);
    }
    // Staff product copies include purchase prices and licence keys.
    if (productsHeldStaffData) {
      localStorage.removeItem('top_laptop_products_v3');
      localStorage.removeItem('top_laptop_products_v2');
    }
    setAuthenticatedProductsCache(false);
  } catch {
    // ignore storage errors
  }
  for (const key of SENSITIVE_IDB_KEYS) {
    idbSet(key, key === 'documentSettings' ? null : []).catch(() => {});
  }
  if (productsHeldStaffData) {
    idbSet('products', null).catch(() => {});
  }
}

export function setOnCloudUnauthorized(cb: (() => void) | null): void {
  onUnauthorizedCallback = cb;
}

export function getCloudAuthKey(): string {
  const session = readValidSession();
  return session ? session.token : '';
}

export function getCloudSessionExpiresAt(): number | null {
  const session = readValidSession();
  return session ? session.expiresAt : null;
}

export function setCloudAuthKey(token: string | null, expiresAt?: number): void {
  if (!token) {
    setCloudSession(null);
    return;
  }
  setCloudSession(token, expiresAt ?? Date.now() + 2 * 60 * 60 * 1000);
}

export function getCloudAuthHeaders(extra: Record<string, string> = {}): Record<string, string> {
  const token = getCloudAuthKey();
  return token ? { ...extra, Authorization: `Bearer ${token}` } : { ...extra };
}

export type CloudLoginResult =
  | {
      status: 'authorized';
      token: string;
      expiresAt: number;
      employee: any;
      employees: any[];
    }
  | { status: 'unauthorized' }
  | { status: 'rate_limited'; retryAfterSeconds: number }
  | { status: 'misconfigured'; error: string }
  | { status: 'unreachable' };

export async function verifyCloudPasscode(passcode: string): Promise<CloudLoginResult> {
  const trimmed = passcode.trim();
  if (!trimmed) return { status: 'unauthorized' };
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    const res = await fetch(CLOUD_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ action: 'login', passcode: trimmed }),
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (res.status === 429) {
      const retryHeader = Number(res.headers.get('retry-after') || '0');
      const payload = await res.json().catch(() => ({}));
      const retryAfterSeconds =
        Number(payload?.retryAfterSeconds) || retryHeader || 900;
      return { status: 'rate_limited', retryAfterSeconds };
    }
    if (res.status === 503) {
      const payload = await res.json().catch(() => ({}));
      return {
        status: 'misconfigured',
        error: payload?.error || 'Configuration serveur manquante (ADMIN_SESSION_SECRET).',
      };
    }
    if (res.status === 401 || res.status === 403) {
      return { status: 'unauthorized' };
    }
    if (res.ok) {
      const contentType = res.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        const payload = await res.json();
        if (payload && payload.ok && typeof payload.token === 'string') {
          const expiresAt =
            typeof payload.expiresAt === 'number'
              ? payload.expiresAt
              : Date.now() + 2 * 60 * 60 * 1000;
          setCloudSession(payload.token, expiresAt);
          const cleanEmployees = Array.isArray(payload.employees)
            ? stripEmployeesListSecrets(payload.employees)
            : [];
          const cleanEmployee = payload.employee
            ? stripEmployeeSecrets(payload.employee)
            : cleanEmployees[0] || null;
          return {
            status: 'authorized',
            token: payload.token,
            expiresAt,
            employee: cleanEmployee,
            employees: cleanEmployees,
          };
        }
      }
    }
  } catch {
    // Offline or unreachable
  }
  return { status: 'unreachable' };
}

export async function trackOrderFromCloud(code: string, phone: string): Promise<any | null> {
  try {
    const params = new URLSearchParams({ trackOrder: code.trim() });
    if (phone.trim()) params.set('phone', phone.trim());
    const res = await fetch(`${CLOUD_ENDPOINT}?${params.toString()}`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    });
    if (res.ok) {
      const payload = await res.json();
      if (payload && payload.ok && payload.order) {
        return payload.order;
      }
    }
  } catch {
    // ignore offline
  }
  return null;
}

export type StoreKey =
  | 'products'
  | 'settings'
  | 'wilayas'
  | 'deliveryCompanies'
  | 'employees'
  | 'orders'
  | 'inventoryMovements'
  | 'activityLogs'
  | 'themeSettings'
  | 'commercialDocuments'
  | 'documentSettings'
  | 'customers'
  | 'categories';

export const LOCAL_STORAGE_KEY_MAP: Record<StoreKey, string> = {
  products: 'top_laptop_products_v3',
  settings: 'top_laptop_settings_v2',
  wilayas: 'top_laptop_wilayas_69',
  deliveryCompanies: 'top_laptop_delivery_companies',
  employees: 'top_laptop_employees',
  orders: 'top_laptop_orders_v2',
  inventoryMovements: 'top_laptop_inventory_movements',
  activityLogs: 'top_laptop_activity_logs',
  themeSettings: 'top_laptop_theme_settings',
  commercialDocuments: 'top_laptop_commercial_documents_v1',
  documentSettings: 'top_laptop_document_settings_v1',
  customers: 'top_laptop_customers_v1',
  categories: 'top_laptop_categories_v1',
};

export function mergeOrdersById<T extends { id: string; createdAt?: string; updatedAt?: string; statusHistory?: any[] }>(
  listA: T[] | undefined | null,
  listB: T[] | undefined | null
): T[] {
  const arrA = Array.isArray(listA) ? listA : [];
  const arrB = Array.isArray(listB) ? listB : [];
  const map = new Map<string, T>();

  for (const item of arrA) {
    if (item && typeof item.id === 'string') {
      map.set(item.id, item);
    }
  }

  for (const item of arrB) {
    if (item && typeof item.id === 'string') {
      const existing = map.get(item.id);
      if (!existing) {
        map.set(item.id, item);
      } else {
        const lenA = Array.isArray(existing.statusHistory) ? existing.statusHistory.length : 0;
        const lenB = Array.isArray(item.statusHistory) ? item.statusHistory.length : 0;
        const tsA = existing.updatedAt ? Date.parse(existing.updatedAt) || 0 : 0;
        const tsB = item.updatedAt ? Date.parse(item.updatedAt) || 0 : 0;

        if (lenB > lenA || tsB >= tsA) {
          map.set(item.id, item);
        }
      }
    }
  }

  return Array.from(map.values()).sort((a, b) => {
    const tA = a.createdAt ? Date.parse(a.createdAt) || 0 : 0;
    const tB = b.createdAt ? Date.parse(b.createdAt) || 0 : 0;
    return tB - tA;
  });
}

function getLocalTimestamps(): Partial<Record<StoreKey, number>> {
  try {
    const raw = localStorage.getItem(TIMESTAMPS_LS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') return parsed;
    }
  } catch {
    // ignore
  }
  return {};
}

function setLocalTimestamp(key: StoreKey, ts: number): void {
  try {
    const current = getLocalTimestamps();
    current[key] = ts;
    localStorage.setItem(TIMESTAMPS_LS_KEY, JSON.stringify(current));
  } catch {
    // ignore
  }
}

function getDirtyKeys(): Partial<Record<StoreKey, number>> {
  try {
    const raw = localStorage.getItem(DIRTY_KEYS_LS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') return parsed;
    }
  } catch {
    // ignore
  }
  return {};
}

function markKeyDirty(key: StoreKey, ts: number): void {
  try {
    const current = getDirtyKeys();
    current[key] = ts;
    localStorage.setItem(DIRTY_KEYS_LS_KEY, JSON.stringify(current));
  } catch {
    // ignore
  }
}

function clearKeyDirtyIfUnchanged(key: StoreKey, syncedTs: number): void {
  try {
    const current = getDirtyKeys();
    if (current[key] && current[key]! <= syncedTs) {
      delete current[key];
      localStorage.setItem(DIRTY_KEYS_LS_KEY, JSON.stringify(current));
    }
  } catch {
    // ignore
  }
}

function openIDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !window.indexedDB) {
      reject(new Error('IndexedDB not supported'));
      return;
    }
    const req = window.indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function idbGet<T>(key: string): Promise<T | null> {
  try {
    const db = await openIDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const store = tx.objectStore(IDB_STORE);
      const req = store.get(key);
      req.onsuccess = () => resolve(req.result !== undefined ? (req.result as T) : null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function idbSet<T>(key: string, value: T): Promise<void> {
  const safeVal = sanitizeStoredValueForBrowser(key, value);
  try {
    const db = await openIDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      const req = store.put(safeVal, key);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch (e) {
    console.warn('IndexedDB write warning:', e);
  }
}

export function safeLocalStorageSet(storageKey: string, value: unknown): void {
  const safeVal = sanitizeStoredValueForBrowser(storageKey, value);
  try {
    localStorage.removeItem('top_laptop_products_v2');
    localStorage.removeItem('top_laptop_products');
    localStorage.setItem(storageKey, JSON.stringify(safeVal));
  } catch {
    try {
      localStorage.removeItem('top_laptop_backups');
      localStorage.removeItem('top_laptop_activity_logs');
      localStorage.setItem(storageKey, JSON.stringify(safeVal));
    } catch {
      // IndexedDB and Cloud Blobs still persist the full payload safely
    }
  }
}

// True once the store has answered with its catalogue in this tab. Until then a
// missing product means "not loaded yet", never "does not exist".
let cloudCatalogueReceived = false;

export function hasReceivedCloudCatalogue(): boolean {
  return cloudCatalogueReceived;
}

let activeHydrationPromise: Promise<Partial<Record<StoreKey, any>>> | null = null;

export function fetchAllCloudAndLocalState(force = false): Promise<Partial<Record<StoreKey, any>>> {
  if (!force && activeHydrationPromise) {
    return activeHydrationPromise;
  }

  activeHydrationPromise = (async () => {
    const result: Partial<Record<StoreKey, any>> = {};
    const keys = Object.keys(LOCAL_STORAGE_KEY_MAP) as StoreKey[];
    const localTimestamps = getLocalTimestamps();
    const idbTimestamps = (await idbGet<Partial<Record<StoreKey, number>>>('_timestamps')) || {};

    // Merge timestamps from localStorage and IndexedDB
    const effectiveLocalTs: Partial<Record<StoreKey, number>> = {};
    for (const k of keys) {
      effectiveLocalTs[k] = Math.max(localTimestamps[k] || 0, idbTimestamps[k] || 0);
    }

    // 1. Read from IndexedDB first, or fallback to existing LocalStorage
    await Promise.all(
      keys.map(async (k) => {
        const idbVal = await idbGet(k);
        if (idbVal !== null && idbVal !== undefined) {
          result[k] = idbVal;
        } else {
          try {
            const raw = localStorage.getItem(LOCAL_STORAGE_KEY_MAP[k]);
            if (raw) {
              const parsed = JSON.parse(raw);
              if (parsed !== null && parsed !== undefined) {
                result[k] = parsed;
                await idbSet(k, parsed);
              }
            }
          } catch {
            // ignore malformed local storage
          }
        }
      })
    );

    // 2. Fetch from Netlify Cloud Blobs
    try {
      const sentKey = getCloudAuthKey();
      const res = await fetch(`${CLOUD_ENDPOINT}?t=${Date.now()}`, {
        method: 'GET',
        headers: getCloudAuthHeaders({
          Accept: 'application/json',
        }),
        cache: 'no-store',
      });

      if (res.ok) {
        const contentType = res.headers.get('content-type') || '';
        if (contentType.includes('application/json')) {
          const payload = await res.json();
          if (payload && payload.ok && payload.data && typeof payload.data === 'object') {
            cloudCatalogueReceived = true;
            if (sentKey && payload.authorized === false) {
              clearCloudSession(true);
            }
            const isAuthorizedSession =
              payload.authorized === true || (payload.authorized === undefined && Boolean(sentKey));
            const cloudData = payload.data as Partial<
              Record<StoreKey, { updatedAt?: number; value?: any } | any>
            >;
            const newerLocalToPush: Record<string, { updatedAt: number; value: any }> = {};

            for (const k of keys) {
              const cloudEntry = cloudData[k];
              const hasCloud = cloudEntry !== undefined && cloudEntry !== null;
              const cloudTs =
                hasCloud && typeof cloudEntry === 'object' && typeof cloudEntry.updatedAt === 'number'
                  ? cloudEntry.updatedAt
                  : hasCloud
                  ? 1
                  : 0;
              const cloudVal =
                hasCloud && typeof cloudEntry === 'object' && 'value' in cloudEntry
                  ? cloudEntry.value
                  : cloudEntry;

              const localTs = effectiveLocalTs[k] || 0;
              const dirtyTs = isAuthorizedSession ? getDirtyKeys()[k] || 0 : 0;

              // Never allow an empty employees list to overwrite production employee accounts in Netlify Blobs
              if (k === 'employees' && Array.isArray(result.employees) && result.employees.length === 0 && hasCloud) {
                const cleanCloudEmps = stripEmployeesListSecrets(cloudVal);
                result.employees = cleanCloudEmps;
                setLocalTimestamp('employees', cloudTs);
                idbTimestamps.employees = cloudTs;
                await idbSet('employees', cleanCloudEmps);
                safeLocalStorageSet(LOCAL_STORAGE_KEY_MAP.employees, cleanCloudEmps);
                continue;
              }

              // When transitioning from public visitor to authenticated admin, local `products` holds the
              // public-sanitized snapshot (without licenseKeys / purchasePriceDZD). Always hydrate full
              // authoritative `products` from Netlify Blobs unless an admin explicitly dirtied `products`.
              if (
                k === 'products' &&
                isAuthorizedSession &&
                dirtyTs === 0 &&
                !hasAuthenticatedProductsCache() &&
                hasCloud &&
                cloudVal !== undefined &&
                cloudVal !== null
              ) {
                result.products = cloudVal;
                setLocalTimestamp('products', cloudTs);
                idbTimestamps.products = cloudTs;
                await idbSet('products', cloudVal);
                safeLocalStorageSet(LOCAL_STORAGE_KEY_MAP.products, cloudVal);
                setAuthenticatedProductsCache(true);
                continue;
              }

              // If local device has unsynced edits (`dirtyTs > 0`), NEVER let Cloud overwrite them on refresh!
              if (dirtyTs > 0 && result[k] !== undefined) {
                if (k === 'employees' && Array.isArray(result.employees) && result.employees.length === 0) {
                  clearKeyDirtyIfUnchanged('employees', Date.now());
                } else {
                  const pushTs = Math.max(localTs, cloudTs + 1, Date.now());
                  setLocalTimestamp(k, pushTs);
                  idbTimestamps[k] = pushTs;
                  newerLocalToPush[k] = { updatedAt: pushTs, value: result[k] };
                  continue;
                }
              }

              // Special handling for `orders`: ALWAYS merge local and cloud orders by ID so no order from any phone/PC is ever lost!
              if (k === 'orders') {
                if (!hasCloud && !isAuthorizedSession) {
                  continue;
                }
                const localOrders = Array.isArray(result.orders) ? result.orders : [];
                const remoteOrders = Array.isArray(cloudVal) ? cloudVal : [];
                // Orders are created only by the server, so once the cloud list is known
                // it is authoritative: an order deleted (moved to the Recycle Bin) on any
                // device disappears here too instead of being merged back in.
                const remoteIds = new Set(remoteOrders.map((o: any) => o && o.id));
                const mergedOrders = hasCloud
                  ? mergeOrdersById(remoteOrders, localOrders.filter((o: any) => o && remoteIds.has(o.id)))
                  : mergeOrdersById(remoteOrders, localOrders);

                result.orders = mergedOrders;
                const maxTs = Math.max(cloudTs, localTs, Date.now());
                setLocalTimestamp('orders', maxTs);
                idbTimestamps.orders = maxTs;
                await idbSet('orders', mergedOrders);
                safeLocalStorageSet(LOCAL_STORAGE_KEY_MAP.orders, mergedOrders);

                if (isAuthorizedSession && (!hasCloud || mergedOrders.length > remoteOrders.length)) {
                  newerLocalToPush.orders = { updatedAt: maxTs, value: mergedOrders };
                }
                continue;
              }

              // Merge commercialDocuments by ID using updatedAt/createdAt so no issued document or receipt is lost
              if (k === 'commercialDocuments') {
                if (!hasCloud && !isAuthorizedSession) {
                  continue;
                }
                const localDocs = Array.isArray(result.commercialDocuments) ? result.commercialDocuments : [];
                const remoteDocs = Array.isArray(cloudVal) ? cloudVal : [];
                const mergedDocs = mergeOrdersById(remoteDocs, localDocs);

                result.commercialDocuments = mergedDocs;
                const maxTs = Math.max(cloudTs, localTs, Date.now());
                setLocalTimestamp('commercialDocuments', maxTs);
                idbTimestamps.commercialDocuments = maxTs;
                await idbSet('commercialDocuments', mergedDocs);
                safeLocalStorageSet(LOCAL_STORAGE_KEY_MAP.commercialDocuments, mergedDocs);

                if (isAuthorizedSession && (!hasCloud || mergedDocs.length > remoteDocs.length)) {
                  newerLocalToPush.commercialDocuments = { updatedAt: maxTs, value: mergedDocs };
                }
                continue;
              }

              if (hasCloud && cloudVal !== undefined && cloudVal !== null && cloudTs >= localTs) {
                // Cloud is newer or equal -> adopt Cloud value on this device (Phone or PC)
                const safeCloudVal = k === 'employees' ? stripEmployeesListSecrets(cloudVal) : cloudVal;
                result[k] = safeCloudVal;
                setLocalTimestamp(k, cloudTs);
                idbTimestamps[k] = cloudTs;
                await idbSet(k, safeCloudVal);
                safeLocalStorageSet(LOCAL_STORAGE_KEY_MAP[k], safeCloudVal);
                if (k === 'products') {
                  setAuthenticatedProductsCache(isAuthorizedSession);
                }
              } else if (isAuthorizedSession && result[k] !== undefined && (localTs > cloudTs || !hasCloud)) {
                // Guard: never push unauthenticated/sanitized products or an empty employees list over Cloud
                if (k === 'employees' && Array.isArray(result.employees) && result.employees.length === 0) {
                  continue;
                }
                if (k === 'products' && !hasAuthenticatedProductsCache() && hasCloud) {
                  continue;
                }
                // Local device has saved edits newer than Cloud OR Cloud is still empty -> push Local to Cloud
                const pushTs = localTs > 0 ? localTs : Date.now();
                setLocalTimestamp(k, pushTs);
                idbTimestamps[k] = pushTs;
                newerLocalToPush[k] = { updatedAt: pushTs, value: result[k] };
              }
            }

            await idbSet('_timestamps', idbTimestamps);

            if (isAuthorizedSession && Object.keys(newerLocalToPush).length > 0) {
              const pushRes = await fetch(CLOUD_ENDPOINT, {
                method: 'POST',
                headers: getCloudAuthHeaders({ 'Content-Type': 'application/json' }),
                body: JSON.stringify({ batch: newerLocalToPush }),
              }).catch(() => null);
              if (pushRes && pushRes.status === 401) {
                clearCloudSession(true);
              } else if (pushRes && pushRes.ok) {
                for (const [k, item] of Object.entries(newerLocalToPush)) {
                  clearKeyDirtyIfUnchanged(k as StoreKey, item.updatedAt);
                }
              }
            }
          }
        }
      }
    } catch {
      // Offline or unreachable — IndexedDB + LocalStorage work seamlessly
    }

    return result;
  })().finally(() => {
    setTimeout(() => {
      activeHydrationPromise = null;
    }, 800);
  });

  return activeHydrationPromise;
}

const pendingCloudTimers: Partial<Record<StoreKey, ReturnType<typeof setTimeout>>> = {};

export function persistStoreKey<T>(key: StoreKey, value: T, immediateCloud = false): void {
  if (key === 'employees' && Array.isArray(value) && value.length === 0) {
    return;
  }
  const lsKey = LOCAL_STORAGE_KEY_MAP[key];
  const updatedAt = Date.now();
  const authKey = getCloudAuthKey();

  // 1. Save value locally so page Refresh never loses edits
  safeLocalStorageSet(lsKey, value);
  idbSet(key, value);

  if (!authKey) {
    return;
  }

  if (key === 'products') {
    setAuthenticatedProductsCache(true);
  }

  setLocalTimestamp(key, updatedAt);
  markKeyDirty(key, updatedAt);
  idbGet<Partial<Record<StoreKey, number>>>('_timestamps').then((existing) => {
    const nextTs = { ...(existing || {}), [key]: updatedAt };
    idbSet('_timestamps', nextTs);
  });

  // 3. Save to Netlify Cloud Blobs with short-lived Bearer session token and clear dirty flag ONLY on confirmed server ack
  const headers = getCloudAuthHeaders({
    'Content-Type': 'application/json',
  });
  const sendToCloud = () => {
    fetch(CLOUD_ENDPOINT, {
      method: 'POST',
      headers,
      body: JSON.stringify({ key, value, updatedAt }),
    })
      .then((res) => {
        if (res.status === 401) {
          clearCloudSession(true);
          return;
        }
        if (res.ok) {
          clearKeyDirtyIfUnchanged(key, updatedAt);
        }
      })
      .catch(() => {});
  };

  if (pendingCloudTimers[key]) {
    clearTimeout(pendingCloudTimers[key]);
  }

  if (immediateCloud) {
    sendToCloud();
  } else {
    pendingCloudTimers[key] = setTimeout(sendToCloud, 150);
  }
}

export async function persistStoreKeyWithAck<T>(
  key: StoreKey,
  value: T
): Promise<{ savedLocal: boolean; syncedCloud: boolean }> {
  if (key === 'employees' && Array.isArray(value) && value.length === 0) {
    return { savedLocal: false, syncedCloud: false };
  }
  const lsKey = LOCAL_STORAGE_KEY_MAP[key];
  const updatedAt = Date.now();
  const authKey = getCloudAuthKey();

  safeLocalStorageSet(lsKey, value);
  await idbSet(key, value);

  if (!authKey) {
    return { savedLocal: true, syncedCloud: false };
  }

  if (key === 'products') {
    setAuthenticatedProductsCache(true);
  }

  setLocalTimestamp(key, updatedAt);
  markKeyDirty(key, updatedAt);
  const existing = await idbGet<Partial<Record<StoreKey, number>>>('_timestamps');
  await idbSet('_timestamps', { ...(existing || {}), [key]: updatedAt });

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(CLOUD_ENDPOINT, {
      method: 'POST',
      headers: getCloudAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ key, value, updatedAt }),
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (res.status === 401) {
      clearCloudSession(true);
      return { savedLocal: true, syncedCloud: false };
    }
    if (res.ok) {
      clearKeyDirtyIfUnchanged(key, updatedAt);
      return { savedLocal: true, syncedCloud: true };
    }
  } catch {
    // Saved safely in LocalStorage + IndexedDB and queued via dirtyKeys for next sync
  }

  return { savedLocal: true, syncedCloud: false };
}

export interface OrderPriceChange {
  productId: string;
  name: string;
  previousPriceDZD: number;
  currentPriceDZD: number;
}

export interface OrderQuote {
  items: Array<{ productId: string; name: string; quantity: number; priceDZD: number; lineTotalDZD: number }>;
  subtotalDZD: number;
  deliveryFeeDZD: number;
  deliveryFeePending?: boolean;
  totalDZD: number;
}

/** Thrown when the server refuses an order. `code` says why. */
export class OrderSubmissionError extends Error {
  code: string;
  priceChanges: OrderPriceChange[];
  quote: OrderQuote | null;
  constructor(code: string, message: string, priceChanges: OrderPriceChange[] = [], quote: OrderQuote | null = null) {
    super(message);
    this.name = 'OrderSubmissionError';
    this.code = code;
    this.priceChanges = priceChanges;
    this.quote = quote;
  }
}

export function newOrderIdempotencyKey(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return 'ord_' + Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Submits an order to the server, which numbers, prices and stores it. Resolves
 * only once the server has confirmed the order; any failure (network, timeout,
 * refusal, price change) throws, so a failed order can never look successful.
 * Retrying with the same idempotency key never creates a duplicate.
 */
export async function placeOrderOnServer<T extends { id: string }>(
  orderInput: Record<string, unknown>,
  idempotencyKey: string,
  currentLocalOrders: T[],
  options?: { acceptNow?: boolean }
): Promise<{ order: T; orders: T[]; acceptance?: { accepted: boolean; error?: string } }> {
  let res: Response;
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 20000);
    res = await fetch(CLOUD_ENDPOINT, {
      method: 'POST',
      headers: getCloudAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ action: 'placeOrder', idempotencyKey, order: orderInput, acceptNow: options?.acceptNow === true }),
      signal: controller.signal,
    });
    clearTimeout(timeoutId);
  } catch {
    throw new OrderSubmissionError('NETWORK', 'Network error while sending the order');
  }

  let data: any = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok || !data || data.ok !== true || !data.order) {
    throw new OrderSubmissionError(
      (data && data.code) || `HTTP_${res.status}`,
      (data && data.error) || 'The order was not accepted',
      Array.isArray(data?.priceChanges) ? data.priceChanges : [],
      data?.quote || null
    );
  }

  const order = data.order as T;
  const merged = mergeOrdersById(currentLocalOrders, Array.isArray(data.orders) ? data.orders : [order]);
  safeLocalStorageSet(LOCAL_STORAGE_KEY_MAP.orders, merged);
  await idbSet('orders', merged);
  return { order, orders: merged, acceptance: data.acceptance };
}

export function persistStoreBatch(batch: Partial<Record<StoreKey, any>>): void {
  const updatedAt = Date.now();
  const authKey = getCloudAuthKey();
  const envelopeBatch: Record<string, { updatedAt: number; value: any }> = {};

  for (const [k, v] of Object.entries(batch) as [StoreKey, any][]) {
    if (v !== undefined) {
      if (k === 'employees' && Array.isArray(v) && v.length === 0) {
        continue;
      }
      safeLocalStorageSet(LOCAL_STORAGE_KEY_MAP[k], v);
      idbSet(k, v);
      if (authKey) {
        if (k === 'products') {
          setAuthenticatedProductsCache(true);
        }
        setLocalTimestamp(k, updatedAt);
        markKeyDirty(k, updatedAt);
        envelopeBatch[k] = { updatedAt, value: v };
      }
    }
  }

  if (!authKey || Object.keys(envelopeBatch).length === 0) {
    return;
  }

  idbGet<Partial<Record<StoreKey, number>>>('_timestamps').then((existing) => {
    const nextTs = { ...(existing || {}) };
    for (const k of Object.keys(envelopeBatch) as StoreKey[]) {
      nextTs[k] = updatedAt;
    }
    idbSet('_timestamps', nextTs);
  });

  fetch(CLOUD_ENDPOINT, {
    method: 'POST',
    headers: getCloudAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ batch: envelopeBatch }),
  })
    .then((res) => {
      if (res.status === 401) {
        clearCloudSession(true);
        return;
      }
      if (res.ok) {
        for (const k of Object.keys(envelopeBatch) as StoreKey[]) {
          clearKeyDirtyIfUnchanged(k, updatedAt);
        }
      }
    })
    .catch(() => {});
}

/**
 * Calls an authenticated server action (orderStatus, adjustStock, ...). Never
 * throws: returns the HTTP status and parsed body so callers can show the reason.
 */
export async function callStoreAction(body: Record<string, unknown>): Promise<{ status: number; data: any }> {
  try {
    const res = await fetch(CLOUD_ENDPOINT, {
      method: 'POST',
      headers: getCloudAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(body),
    });
    let data: any = null;
    try {
      data = await res.json();
    } catch {
      data = null;
    }
    if (res.status === 401) clearCloudSession(true);
    return { status: res.status, data };
  } catch {
    return { status: 0, data: { ok: false, error: 'Network error' } };
  }
}

export function newStockOpId(): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return 'op_' + Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}
