import React, { createContext, useContext, useState, useEffect } from 'react';
import { serverErrorText } from '../utils/serverErrors';
import { 
  Product, 
  Order, 
  OrderStatus, 
  StoreSettings, 
  Wilaya, 
  DeliveryCompany, 
  Employee, 
  EmployeePermission, 
  ActivityLogEntry, 
  ActivityAction, 
  InventoryMovement, 
  StockMovementType, 
  ServerBackup,
  BackupEncryption,
  RestoreMode,
  RestoreResult,
  CommercialDocType,
  CommercialDocument,
  DocumentCompanySettings,
  CustomerRecord,
  RecycleBinEntry,
  CategoryDef
} from '../types';
import { DEFAULT_CATEGORIES } from '../data/defaultCategories';
import { setCategories as setCategoryRegistry, getCategories as getRegistryCategories } from '../utils/categoryRegistry';
import { INITIAL_PRODUCTS, INITIAL_SETTINGS, INITIAL_EMPLOYEES } from '../data/initialProducts';
import { ALGERIA_WILAYAS, withOfficialWilayas } from '../data/wilayas';
import { INITIAL_DELIVERY_COMPANIES } from '../data/initialDeliveryCompanies';
import {
  fetchAllCloudAndLocalState,
  persistStoreKey,
  persistStoreKeyWithAck,
  cacheStoreKey,
  placeOrderOnServer,
  callStoreAction,
  newStockOpId,
  newOrderIdempotencyKey,
  mergeOrdersById,
  hasReceivedCloudCatalogue,
  idbSet,
  safeLocalStorageSet,
  getCloudAuthKey,
  clearCloudSession,
  verifyCloudPasscode,
  setOnCloudUnauthorized,
  clearSensitiveAdminCache,
  stripEmployeeSecrets,
  stripEmployeesListSecrets,
} from '../services/storage';
import {
  isLegacyDemoPhone,
  buildWhatsAppUrl,
  OFFICIAL_PHONE_LOCAL,
} from '../utils/contactLinks';
import {
  DEFAULT_SITE_CONFIG,
  loadPersistedSiteConfig,
  saveSiteConfigToStorage,
  siteConfigToStoreSettingsPatch,
} from '../config/siteConfig';
import {
  createCustomerInDatabase,
  CustomerDbSource,
  deleteCustomerFromDatabase,
  fetchCustomersFromDatabase,
  updateCustomerInDatabase,
} from '../services/customersApi';
import {
  buildConvertedDraft,
  createDefaultDocumentSettings,
  getPermissionForDocType,
  normalizeDocumentSettings,
  reconcileFacturesWithReceipts,
} from '../utils/commercialDocuments';

function normalizeStoreSettings(raw?: Partial<StoreSettings> | null): {
  normalized: StoreSettings;
  migratedLegacyPhone: boolean;
} {
  const persistedSite = loadPersistedSiteConfig();

  if (!raw || typeof raw !== 'object') {
    const base = persistedSite
      ? {
          ...INITIAL_SETTINGS,
          ...siteConfigToStoreSettingsPatch(persistedSite),
          socialLinks: {
            ...INITIAL_SETTINGS.socialLinks,
            ...siteConfigToStoreSettingsPatch(persistedSite).socialLinks!,
          },
        }
      : INITIAL_SETTINGS;
    return { normalized: base, migratedLegacyPhone: false };
  }

  const rawWhatsapp = raw.whatsappNumber?.trim();
  const rawContactPhone = raw.contactPhone?.trim();

  // Only migrate legacy placeholder phone numbers if the user hasn't saved a custom siteConfig yet
  const legacyWhatsapp = !persistedSite && isLegacyDemoPhone(rawWhatsapp);
  const legacyContact = !persistedSite && isLegacyDemoPhone(rawContactPhone);

  const whatsappNumber = legacyWhatsapp
    ? !legacyContact && rawContactPhone
      ? rawContactPhone
      : DEFAULT_SITE_CONFIG.whatsappNumber
    : rawWhatsapp || DEFAULT_SITE_CONFIG.whatsappNumber;

  const contactPhone = legacyContact
    ? !legacyWhatsapp && rawWhatsapp
      ? rawWhatsapp
      : DEFAULT_SITE_CONFIG.phone
    : rawContactPhone || DEFAULT_SITE_CONFIG.phone;

  const mergedSocial = {
    ...INITIAL_SETTINGS.socialLinks,
    ...(raw.socialLinks || {}),
  };

  // Always keep socialLinks.whatsapp synchronized with the active whatsappNumber
  mergedSocial.whatsapp = buildWhatsAppUrl(whatsappNumber);

  const normalized: StoreSettings = {
    ...INITIAL_SETTINGS,
    ...raw,
    whatsappNumber,
    contactPhone,
    socialLinks: mergedSocial,
  };

  const migratedLegacyPhone =
    !persistedSite &&
    ((Boolean(rawWhatsapp) && legacyWhatsapp) ||
      (Boolean(rawContactPhone) && legacyContact) ||
      isLegacyDemoPhone(raw.socialLinks?.whatsapp));

  return { normalized, migratedLegacyPhone };
}

interface StoreContextType {
  products: Product[];
  orders: Order[];
  wilayas: Wilaya[];
  deliveryCompanies: DeliveryCompany[];
  employees: Employee[];
  inventoryMovements: InventoryMovement[];
  activityLogs: ActivityLogEntry[];
  settings: StoreSettings;
  currentEmployee: Employee | null;
  isAdminAuthenticated: boolean;
  
  // Auth & RBAC
  lastAuthError: string | null;
  hasPermission: (permission: EmployeePermission) => boolean;
  loginEmployee: (passcode: string) => Promise<Employee | null>;
  logoutEmployee: () => void;
  
  // Products & Profit CRUD
  addProduct: (product: Omit<Product, 'id' | 'createdAt' | 'profitDZD' | 'profitMarginPercent'>) => Promise<ActionResult>;
  /** `original` is the record as it was when its form was opened: a change made since then is refused. */
  updateProduct: (original: Product, updated: Partial<Product>) => Promise<ActionResult>;
  deleteProduct: (id: string) => Promise<ActionResult>;
  
  // Inventory & Stock Movements
  recordStockMovement: (
    productId: string,
    type: StockMovementType,
    quantityChange: number,
    reason: string,
    orderId?: string
  ) => Promise<{ ok: boolean; error?: string }>;
  
  // Orders & Shipping
  createOrder: (orderData: Omit<Order, 'id' | 'createdAt' | 'status' | 'statusHistory' | 'bonDeLivraisonRef' | 'totalPurchaseCostDZD' | 'netProfitDZD'>, idempotencyKey?: string, acceptNow?: boolean, honeypot?: string) => Promise<Order>;
  updateOrderStatus: (orderId: string, status: OrderStatus, note?: string) => Promise<{ ok: boolean; error?: string; code?: string }>;
  /** Product categories (admin-managed). */
  categories: CategoryDef[];
  /** Categories shown in the storefront. */
  activeCategories: CategoryDef[];
  saveCategories: (list: CategoryDef[]) => Promise<{ ok: boolean; error?: string }>;
  /** Products shown in listings and search (discontinued products excluded). */
  catalogProducts: Product[];
  /** No real catalogue yet: `products` is still the built-in demo list. Never show it to visitors. */
  isCatalogueMissing: boolean;
  /** Whether the live store data has arrived in this tab ('unavailable': the last try failed). */
  catalogStatus: CatalogStatus;
  setProductDiscontinued: (productId: string, discontinued: boolean) => Promise<{ ok: boolean; error?: string }>;
  setProductAvailability: (productId: string, unavailable: boolean) => Promise<{ ok: boolean; error?: string }>;
  deleteOrder: (orderId: string) => Promise<{ ok: boolean; error?: string; entries?: RecycleBinEntry[] }>;
  fetchRecycleBin: () => Promise<{ ok: boolean; error?: string; entries?: RecycleBinEntry[] }>;
  restoreDeletedOrder: (orderId: string) => Promise<{ ok: boolean; error?: string; entries?: RecycleBinEntry[] }>;
  purgeDeletedOrder: (orderId: string) => Promise<{ ok: boolean; error?: string; entries?: RecycleBinEntry[] }>;
  
  // Delivery Companies & 69 Wilayas
  addDeliveryCompany: (company: Omit<DeliveryCompany, 'id'>) => Promise<ActionResult>;
  updateDeliveryCompany: (id: string, updated: Partial<DeliveryCompany>, expectedRev: number | undefined) => Promise<ActionResult>;
  deleteDeliveryCompany: (id: string) => Promise<ActionResult>;
  updateWilayaDeliveryPrice: (companyId: string, wilayaCode: number, homePrice: number, deskPrice: number, isSupported: boolean) => Promise<ActionResult>;
  toggleWilayaActive: (wilayaCode: number) => Promise<ActionResult>;
  
  // Employee Management
  addEmployee: (employee: Omit<Employee, 'id' | 'createdAt'>) => Promise<{ ok: boolean; error?: string }>;
  updateEmployee: (id: string, updated: Partial<Employee>) => Promise<{ ok: boolean; error?: string }>;
  deleteEmployee: (id: string) => Promise<{ ok: boolean; error?: string }>;
  
  // Activity Logging & Backups
  logActivity: (action: ActivityAction, details: string, targetRecord?: string) => void;
  listBackups: () => Promise<ActionResult & { backups?: ServerBackup[]; encryption?: BackupEncryption }>;
  createBackup: () => Promise<ActionResult & { backup?: ServerBackup }>;
  verifyBackup: (id: string) => Promise<ActionResult & { verified?: boolean }>;
  downloadBackup: (id: string) => Promise<ActionResult & { file?: unknown }>;
  restoreBackup: (request: { id?: string; file?: unknown; mode: RestoreMode; dryRun: boolean }) => Promise<ActionResult & { result?: RestoreResult }>;
  
  // General Settings
  updateSettings: (newSettings: Partial<StoreSettings>) => Promise<{ savedLocal: boolean; syncedCloud: boolean; error?: string }>;
  resetToDemoCatalog: () => void;
  refreshFromCloud: () => Promise<void>;

  // Commercial Documents Module (BL, Proforma, Facture, Receipt)
  commercialDocuments: CommercialDocument[];
  documentSettings: DocumentCompanySettings;
  createCommercialDocument: (
    draft: Omit<CommercialDocument, 'id' | 'number' | 'sequenceNumber' | 'year' | 'createdAt'>,
    issueImmediately?: boolean
  ) => Promise<DocumentResult>;
  updateDraftDocument: (
    docId: string,
    patch: Partial<CommercialDocument>,
    expectedRev: number | undefined
  ) => Promise<DocumentResult>;
  issueCommercialDocument: (
    docId: string,
    expectedRev?: number
  ) => Promise<DocumentResult>;
  updateBLStatus: (
    docId: string,
    status: 'prepared' | 'delivered' | 'returned'
  ) => Promise<DocumentResult>;
  cancelCommercialDocument: (
    docId: string,
    reason?: string
  ) => Promise<DocumentResult>;
  duplicateCommercialDocument: (
    docId: string
  ) => Promise<DocumentResult>;
  convertCommercialDocument: (
    sourceId: string,
    targetType: CommercialDocType,
    issueImmediately?: boolean
  ) => Promise<DocumentResult>;
  updateDocumentSettings: (patch: Partial<DocumentCompanySettings>, expectedRev?: number) => Promise<ActionResult>;
  resetDocumentCounter: (type: CommercialDocType, year: number, nextValue: number) => Promise<ActionResult>;

  // B2B Customers Database (Server JSON/API & Cloud Blobs)
  customers: CustomerRecord[];
  customersDbSource: CustomerDbSource;
  refreshCustomersFromDb: () => Promise<void>;
  createCustomerRecord: (
    input: Omit<CustomerRecord, 'id' | 'createdAt' | 'updatedAt'>
  ) => Promise<{ ok: true; customer: CustomerRecord } | { ok: false; errors: string[] }>;
  updateCustomerRecord: (
    id: string,
    input: Omit<CustomerRecord, 'id' | 'createdAt' | 'updatedAt'>,
    expectedRev: number | undefined
  ) => Promise<{ ok: true; customer: CustomerRecord } | { ok: false; errors: string[] }>;
  deleteCustomerRecord: (id: string) => Promise<{ ok: true } | { ok: false; error: string }>;
}

/** What the server answered. `ok` is true only once it has confirmed the change. */
export interface ActionResult {
  ok: boolean;
  error?: string;
  code?: string;
}
export type DocumentResult = { ok: true; document: CommercialDocument } | { ok: false; errors: string[] };

export type CatalogStatus = 'loading' | 'ready' | 'unavailable';

const StoreContext = createContext<StoreContextType | undefined>(undefined);

const DEFAULT_SAMPLE_ORDERS: Order[] = [];

/** How often an open visitor page may reload the store data. */
const VISITOR_REFRESH_MS = 5 * 60 * 1000;

export const StoreProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // 1. Products (Fixed: never reset if categories are edited or deleted)
  const [products, setProducts] = useState<Product[]>(() => {
    try {
      const saved = localStorage.getItem('top_laptop_products_v3') || localStorage.getItem('top_laptop_products_v2');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          return parsed;
        }
      }
    } catch (e) {
      console.error(e);
    }
    return INITIAL_PRODUCTS;
  });

  // 2. 69 Wilayas
  const [wilayas, setWilayas] = useState<Wilaya[]>(() => {
    try {
      const saved = localStorage.getItem('top_laptop_wilayas_69');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return withOfficialWilayas(parsed);
      }
    } catch (e) {
      console.error(e);
    }
    return ALGERIA_WILAYAS;
  });

  // 2b. Product categories (managed from the admin panel; defaults until edited)
  const [categories, setCategoriesState] = useState<CategoryDef[]>(() => {
    try {
      const saved = localStorage.getItem('top_laptop_categories_v1');
      const parsed = saved ? JSON.parse(saved) : null;
      if (Array.isArray(parsed) && parsed.length > 0) {
        setCategoryRegistry(parsed);
        return getRegistryCategories();
      }
    } catch (e) {
      console.error(e);
    }
    return DEFAULT_CATEGORIES;
  });
  const applyCategories = (list: CategoryDef[]) => {
    setCategoryRegistry(list);
    setCategoriesState(getRegistryCategories());
  };

  // 3. Delivery Companies
  const [deliveryCompanies, setDeliveryCompanies] = useState<DeliveryCompany[]>(() => {
    try {
      const saved = localStorage.getItem('top_laptop_delivery_companies');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (e) {
      console.error(e);
    }
    return INITIAL_DELIVERY_COMPANIES;
  });

  // 4. Employees & RBAC (only hydrated when an active unexpired session token exists; never stores passcodes)
  const [employees, setEmployees] = useState<Employee[]>(() => {
    if (!getCloudAuthKey()) {
      return INITIAL_EMPLOYEES;
    }
    try {
      const saved = localStorage.getItem('top_laptop_employees');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return stripEmployeesListSecrets(parsed);
        }
      }
    } catch (e) {
      console.error(e);
    }
    return INITIAL_EMPLOYEES;
  });

  // Current session employee (requires an active unexpired session token in sessionStorage)
  const [currentEmployee, setCurrentEmployee] = useState<Employee | null>(() => {
    if (!getCloudAuthKey()) {
      try {
        localStorage.removeItem('top_laptop_current_employee');
      } catch {
        // ignore
      }
      return null;
    }
    try {
      const saved = localStorage.getItem('top_laptop_current_employee');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed) {
          return stripEmployeeSecrets(parsed);
        }
      }
    } catch (e) {
      console.error(e);
    }
    return null;
  });

  const [lastAuthError, setLastAuthError] = useState<string | null>(null);

  // 5. Orders
  const [orders, setOrders] = useState<Order[]>(() => {
    try {
      const saved = localStorage.getItem('top_laptop_orders_v2');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (e) {
      console.error(e);
    }
    return DEFAULT_SAMPLE_ORDERS;
  });

  // 6. Inventory Movements
  const [inventoryMovements, setInventoryMovements] = useState<InventoryMovement[]>(() => {
    try {
      const saved = localStorage.getItem('top_laptop_inventory_movements');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (e) {
      console.error(e);
    }
    return [];
  });

  // 7. Activity Logs
  const [activityLogs, setActivityLogs] = useState<ActivityLogEntry[]>(() => {
    try {
      const saved = localStorage.getItem('top_laptop_activity_logs');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (e) {
      console.error(e);
    }
    return [];
  });

  // 9. Store Settings (synced with central siteConfig.ts)
  const [settings, setSettings] = useState<StoreSettings>(() => {
    const persistedSite = loadPersistedSiteConfig();
    try {
      const saved = localStorage.getItem('top_laptop_settings_v2');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === 'object') {
          const { normalized, migratedLegacyPhone } = normalizeStoreSettings(parsed);
          if (persistedSite) {
            const sitePatch = siteConfigToStoreSettingsPatch(persistedSite);
            const synced: StoreSettings = {
              ...normalized,
              ...sitePatch,
              socialLinks: {
                ...normalized.socialLinks,
                ...sitePatch.socialLinks!,
              },
            };
            return synced;
          }
          if (migratedLegacyPhone) {
            safeLocalStorageSet('top_laptop_settings_v2', normalized);
          }
          return normalized;
        }
      }
    } catch (e) {
      console.error(e);
    }
    if (persistedSite) {
      const sitePatch = siteConfigToStoreSettingsPatch(persistedSite);
      return {
        ...INITIAL_SETTINGS,
        ...sitePatch,
        socialLinks: {
          ...INITIAL_SETTINGS.socialLinks,
          ...sitePatch.socialLinks!,
        },
      };
    }
    return INITIAL_SETTINGS;
  });

  const settingsRef = React.useRef<StoreSettings>(settings);
  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  // 10. Commercial Documents & Document Settings (Migrated non-destructively)
  const [documentSettings, setDocumentSettings] = useState<DocumentCompanySettings>(() => {
    try {
      const saved = localStorage.getItem('top_laptop_document_settings_v1');
      if (saved) {
        return normalizeDocumentSettings(JSON.parse(saved), INITIAL_SETTINGS);
      }
    } catch (e) {
      console.error(e);
    }
    return createDefaultDocumentSettings(settings);
  });

  const [commercialDocuments, setCommercialDocuments] = useState<CommercialDocument[]>(() => {
    try {
      const saved = localStorage.getItem('top_laptop_commercial_documents_v1');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          return reconcileFacturesWithReceipts(parsed);
        }
      }
    } catch (e) {
      console.error(e);
    }
    return [];
  });

  // 11. B2B Customers Database (loaded immediately from local cache, then hydrated from real server API)
  const [customers, setCustomers] = useState<CustomerRecord[]>(() => {
    try {
      const saved = localStorage.getItem('top_laptop_customers_v1');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (e) {
      console.error(e);
    }
    return [];
  });
  const [customersDbSource, setCustomersDbSource] = useState<CustomerDbSource>('server-json-db');

  const refreshCustomersFromDb = React.useCallback(async () => {
    const res = await fetchCustomersFromDatabase();
    setCustomers(res.customers);
    setCustomersDbSource(res.source);
  }, []);

  const [catalogStatus, setCatalogStatus] = useState<CatalogStatus>('loading');

  const refreshFromCloud = React.useCallback(async () => {
    const remote = await fetchAllCloudAndLocalState(true);
    setCatalogStatus(hasReceivedCloudCatalogue() ? 'ready' : 'unavailable');
    if (Array.isArray(remote.products)) {
      setProducts(remote.products);
    }
    if (Array.isArray(remote.categories) && remote.categories.length > 0) {
      applyCategories(remote.categories);
    }
    if (remote.settings && typeof remote.settings === 'object') {
      const { normalized, migratedLegacyPhone } = normalizeStoreSettings(remote.settings);
      setSettings(normalized);
      saveSiteConfigToStorage({
        storeName: normalized.storeName,
        phone: normalized.contactPhone,
        whatsappNumber: normalized.whatsappNumber,
        whatsappUrl: normalized.socialLinks?.whatsapp,
        email: normalized.contactEmail,
        address: normalized.storeAddress,
        facebook: normalized.socialLinks?.facebook,
        instagram: normalized.socialLinks?.instagram,
        tiktok: normalized.socialLinks?.tiktok,
        youtube: normalized.socialLinks?.youtube,
        linkedin: normalized.socialLinks?.linkedin,
      });
      if (migratedLegacyPhone) {
        persistStoreKey('settings', normalized, true);
      }
    }
    if (Array.isArray(remote.wilayas) && remote.wilayas.length > 0) {
      setWilayas(withOfficialWilayas(remote.wilayas));
    }
    if (Array.isArray(remote.deliveryCompanies)) {
      setDeliveryCompanies(remote.deliveryCompanies);
    }
    if (Array.isArray(remote.employees) && remote.employees.length > 0) {
      setEmployees(stripEmployeesListSecrets(remote.employees));
    }
    if (Array.isArray(remote.orders)) {
      // The server's list is authoritative (orders are only created server-side).
      const remoteIds = new Set(remote.orders.map((o: Order) => o.id));
      setOrders((prev) => mergeOrdersById(prev.filter(o => remoteIds.has(o.id)), remote.orders));
    }
    if (Array.isArray(remote.inventoryMovements)) {
      setInventoryMovements(remote.inventoryMovements);
    }
    if (Array.isArray(remote.activityLogs)) {
      setActivityLogs(remote.activityLogs);
    }
    if (remote.documentSettings && typeof remote.documentSettings === 'object') {
      const nextDocSettings = normalizeDocumentSettings(remote.documentSettings, remote.settings || settings);
      // Same content keeps the same object, so the live refresh never resets a form being filled in.
      setDocumentSettings((prev) => (JSON.stringify(prev) === JSON.stringify(nextDocSettings) ? prev : nextDocSettings));
    }
    if (Array.isArray(remote.commercialDocuments)) {
      setCommercialDocuments(reconcileFacturesWithReceipts(remote.commercialDocuments));
    }
  }, []);

  // Hydrate from Netlify Cloud Blobs & IndexedDB on startup, window focus, & live polling
  useEffect(() => {
    let isMounted = true;
    let lastHydration = 0;

    const runHydration = () => {
      if (!isMounted) return;
      lastHydration = Date.now();
      refreshFromCloud().catch(() => {});
      if (getCloudAuthKey()) refreshCustomersFromDb().catch(() => {});
    };
    // Staff see new orders within seconds. Visitors only need fresh prices now and
    // then (the server checks every price again when an order is placed).
    const isDue = () =>
      Boolean(getCloudAuthKey()) ||
      !hasReceivedCloudCatalogue() ||
      Date.now() - lastHydration >= VISITOR_REFRESH_MS;

    runHydration();

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible' && isDue()) {
        runHydration();
      }
    };

    const pollInterval = setInterval(() => {
      if (document.visibilityState === 'visible' && isDue()) {
        runHydration();
      }
    }, 8000);

    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);

    return () => {
      isMounted = false;
      clearInterval(pollInterval);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
    };
  }, [refreshFromCloud]);

  // Logging Activity
  const logActivity = (action: ActivityAction, details: string, targetRecord?: string) => {
    const entry: ActivityLogEntry = {
      id: 'log-' + Date.now().toString(36),
      employeeName: currentEmployee?.name || 'Super Admin',
      employeeRole: currentEmployee?.role || 'SUPER_ADMIN',
      action,
      targetRecord,
      details,
      timestamp: new Date().toISOString()
    };
    setActivityLogs(prev => {
      const next = [entry, ...prev.slice(0, 499)];
      persistStoreKey('activityLogs', next, false);
      return next;
    });
  };

  // Keep the logged-in session in sync with the employees list, so renaming an
  // employee (or changing permissions) is reflected immediately and is not
  // overwritten by the stale snapshot saved at login time.
  useEffect(() => {
    if (!currentEmployee) return;
    const fresh = employees.find(e => e.id === currentEmployee.id);
    if (!fresh) return;
    const changed =
      fresh.name !== currentEmployee.name ||
      fresh.role !== currentEmployee.role ||
      fresh.isActive !== currentEmployee.isActive ||
      JSON.stringify(fresh.customPermissions || []) !== JSON.stringify(currentEmployee.customPermissions || []);
    if (changed) {
      const merged = { ...currentEmployee, ...fresh, lastLoginAt: currentEmployee.lastLoginAt };
      setCurrentEmployee(merged);
      safeLocalStorageSet('top_laptop_current_employee', merged);
    }
  }, [employees, currentEmployee]);

  // Clear stale session automatically if session expires or server rejects token
  useEffect(() => {
    setOnCloudUnauthorized(() => {
      setCurrentEmployee(null);
      setEmployees([]);
      clearSensitiveAdminCache();
      clearStaffDataFromMemory();
    });
    return () => setOnCloudUnauthorized(null);
  }, []);

  // RBAC Permission Checker
  const hasPermission = (permission: EmployeePermission): boolean => {
    if (!currentEmployee || !getCloudAuthKey()) return false;
    if (currentEmployee.role === 'SUPER_ADMIN') return true;
    return currentEmployee.customPermissions?.includes(permission) || false;
  };

  const loginEmployee = async (passcode: string): Promise<Employee | null> => {
    const trimmed = passcode.trim();
    if (!trimmed) {
      setLastAuthError("Code d'accès requis.");
      return null;
    }

    const cloudCheck = await verifyCloudPasscode(trimmed);
    if (cloudCheck.status === 'rate_limited') {
      const mins = Math.max(1, Math.ceil(cloudCheck.retryAfterSeconds / 60));
      setLastAuthError(
        `Trop de tentatives échouées. Compte temporairement verrouillé (${mins} min).`
      );
      return null;
    }
    if (cloudCheck.status === 'misconfigured') {
      setLastAuthError(cloudCheck.error);
      return null;
    }
    if (cloudCheck.status !== 'authorized') {
      setLastAuthError(
        cloudCheck.status === 'unreachable'
          ? 'Serveur d’authentification indisponible. Vérifiez votre connexion.'
          : "Code d'accès incorrect ou compte suspendu."
      );
      return null;
    }

    setLastAuthError(null);
    const rawList =
      cloudCheck.employees.length > 0
        ? cloudCheck.employees
        : cloudCheck.employee
        ? [cloudCheck.employee]
        : [];
    const staff: Employee[] = stripEmployeesListSecrets(rawList);
    const matched =
      staff.find((e) => e.id === cloudCheck.employee?.id) ||
      (cloudCheck.employee ? stripEmployeeSecrets(cloudCheck.employee) : staff[0]);

    if (!matched || matched.isActive === false) {
      clearCloudSession(false);
      setLastAuthError("Code d'accès incorrect ou compte suspendu.");
      return null;
    }

    setEmployees(staff);
    safeLocalStorageSet('top_laptop_employees', staff);
    idbSet('employees', staff);

    const updated = stripEmployeeSecrets({
      ...matched,
      lastLoginAt: new Date().toISOString(),
    });
    setCurrentEmployee(updated);
    safeLocalStorageSet('top_laptop_current_employee', updated);
    await refreshFromCloud().catch(() => {});
    refreshCustomersFromDb().catch(() => {});
    logActivity('LOGIN', `Connexion de l'employé ${updated.name} (${updated.role})`);
    return updated;
  };

  // Empties the staff-only data held in memory, so nothing of the last staff
  // session stays on screen after logout or when the session expires.
  const clearStaffDataFromMemory = () => {
    setOrders([]);
    setCustomers([]);
    setCommercialDocuments([]);
    setInventoryMovements([]);
    setActivityLogs([]);
    setDocumentSettings(createDefaultDocumentSettings(INITIAL_SETTINGS));
  };

  const logoutEmployee = () => {
    if (currentEmployee) {
      logActivity('LOGOUT', `Déconnexion de l'employé ${currentEmployee.name}`);
    }
    setLastAuthError(null);
    setCurrentEmployee(null);
    setEmployees([]);
    clearCloudSession(false);
    clearStaffDataFromMemory();
    refreshFromCloud().catch(() => {});
  };

  // Single-record changes. The server checks the permission and the revision, writes one
  // record and answers with the stored lists; nothing is shown as saved before that.
  const runAction = async (body: Record<string, unknown>): Promise<ActionResult & { data?: any; errors?: string[] }> => {
    const { status, data } = await callStoreAction(body);
    if (status !== 200 || !data?.ok) {
      // Someone else changed it first, or it is gone: show the current state.
      if (status === 409 || status === 404) refreshFromCloud().catch(() => {});
      const fallback = status === 0 ? 'Serveur injoignable : rien n’a été enregistré.' : 'Action refusée';
      const errors: string[] | undefined = Array.isArray(data?.errors) && data.errors.length > 0 ? data.errors : undefined;
      return {
        ok: false,
        error: status === 0 ? fallback : serverErrorText(status, data?.code) || errors?.join(' ') || data?.error || fallback,
        code: data?.code,
        errors,
        data,
      };
    }
    if (Array.isArray(data.products)) {
      setProducts(data.products);
      cacheStoreKey('products', data.products);
    }
    if (Array.isArray(data.deliveryCompanies)) {
      setDeliveryCompanies(data.deliveryCompanies);
      cacheStoreKey('deliveryCompanies', data.deliveryCompanies);
    }
    if (Array.isArray(data.wilayas)) {
      setWilayas(withOfficialWilayas(data.wilayas));
      cacheStoreKey('wilayas', data.wilayas);
    }
    if (Array.isArray(data.commercialDocuments)) {
      setCommercialDocuments(data.commercialDocuments);
      cacheStoreKey('commercialDocuments', data.commercialDocuments);
    }
    if (data.documentSettings && typeof data.documentSettings === 'object') {
      setDocumentSettings(normalizeDocumentSettings(data.documentSettings, settingsRef.current));
      cacheStoreKey('documentSettings', data.documentSettings);
    }
    return { ok: true, data };
  };
  const newRecordId = (prefix: string) => prefix + Date.now().toString(36) + Math.random().toString(36).substring(2, 6);
  /** JSON drops undefined: null tells the server to clear the field. */
  const withClears = <T extends object>(changes: T): Record<string, unknown> =>
    Object.fromEntries(Object.entries(changes).map(([k, v]) => [k, v === undefined ? null : v]));

  const addProduct = (productData: Omit<Product, 'id' | 'createdAt' | 'profitDZD' | 'profitMarginPercent'>) =>
    runAction({ action: 'productCreate', product: { ...productData, id: newRecordId('tl-') } });

  const updateProduct = async (original: Product, updated: Partial<Product>): Promise<ActionResult> => {
    const id = original.id;
    // Stock is owned by the server: a stock change from the product form is sent as
    // a separate, recorded stock adjustment.
    const stockDiff =
      updated.stock !== undefined && updated.stock !== original.stock ? Math.max(0, updated.stock) - original.stock : 0;
    const { stock: _ignoredStock, rev: _rev, ...changes } = updated;
    const saved = await runAction({ action: 'productUpdate', id, expectedRev: original.rev ?? 0, changes: withClears(changes) });
    if (!saved.ok || stockDiff === 0) return saved;
    const moved = await recordStockMovement(
      id,
      stockDiff > 0 ? 'in_restock' : 'adjustment',
      stockDiff,
      'Ajustement manuel du stock depuis la fiche produit'
    );
    return moved.ok ? moved : { ok: false, error: `Fiche enregistrée, mais le stock n’a pas changé : ${moved.error}` };
  };

  const deleteProduct = (id: string) =>
    runAction({ action: 'productDelete', id, expectedRev: products.find(p => p.id === id)?.rev ?? 0 });

  // Stock Movement Recorder
  // Applies the server's view of products after a server-side stock operation.
  const applyServerProducts = (serverProducts: unknown) => {
    if (!Array.isArray(serverProducts)) return;
    const byId = new Map((serverProducts as Product[]).map(p => [p.id, p]));
    setProducts(prev =>
      prev.map(p => {
        const sp = byId.get(p.id);
        return sp ? { ...p, stock: sp.stock, status: sp.status, updatedAt: sp.updatedAt, rev: sp.rev } : p;
      })
    );
  };

  // Stock Movement Recorder: stock is owned by the server, which applies the change
  // once (by operation id) and records the inventory movement itself.
  const recordStockMovement = async (
    productId: string,
    type: StockMovementType,
    quantityChange: number,
    reason: string,
    _orderId?: string
  ): Promise<{ ok: boolean; error?: string }> => {
    if (!quantityChange) return { ok: true };
    const { status, data } = await callStoreAction({
      action: 'adjustStock',
      opId: newStockOpId(),
      productId,
      quantityChange,
      type,
      reason
    });
    if (status !== 200 || !data?.ok) {
      return { ok: false, error: data?.error || 'Stock adjustment failed' };
    }
    applyServerProducts(data.products);
    refreshFromCloud().catch(() => {});
    return { ok: true };
  };

  // Create Order: the server assigns the number, prices, totals, costs and status
  // and stores it insert-only, pending review (stock untouched until acceptance). License keys are never assigned here;
  // authorized employees send them after confirmation and payment.
  const createOrder = async (
    orderData: Omit<Order, 'id' | 'createdAt' | 'status' | 'statusHistory' | 'bonDeLivraisonRef' | 'totalPurchaseCostDZD' | 'netProfitDZD'>,
    idempotencyKey: string = newOrderIdempotencyKey(),
    acceptNow = false,
    honeypot = ''
  ): Promise<Order> => {
    const orderInput = {
      customerName: orderData.customerName,
      customerPhone: orderData.customerPhone,
      wilaya: orderData.wilaya,
      commune: orderData.commune,
      address: orderData.address,
      deliveryCompanyId: orderData.deliveryCompanyId,
      deliveryMethod: orderData.deliveryMethod,
      paymentMethod: orderData.paymentMethod,
      notes: orderData.notes,
      // Prices the customer saw: only used by the server to detect a price change.
      items: orderData.items.map(item => ({
        productId: item.productId,
        quantity: item.quantity,
        priceDZD: item.priceDZD
      })),
      deliveryFeeDZD: orderData.deliveryFeeDZD,
      totalDZD: orderData.totalDZD,
      // Hidden anti-spam field: always empty for real customers.
      hp: honeypot
    };

    const { order: savedOrder, orders: syncedOrders } = await placeOrderOnServer<Order>(
      orderInput,
      idempotencyKey,
      orders,
      { acceptNow }
    );
    setOrders(syncedOrders);
    // Stock is only deducted when an authorized employee accepts the order.
    if (acceptNow) refreshFromCloud().catch(() => {});

    if (currentEmployee) {
      logActivity('ORDER_STATUS_UPDATE', `Nouvelle commande enregistrée ${savedOrder.id} (${savedOrder.customerName})`, savedOrder.id);
    }
    return savedOrder;
  };

  // Order Status Workflow: the server deducts stock on acceptance and restores it on
  // cancellation/return, each exactly once, and refuses acceptance without stock.
  const updateOrderStatus = async (
    orderId: string,
    status: OrderStatus,
    note?: string
  ): Promise<{ ok: boolean; error?: string; code?: string }> => {
    const { status: http, data } = await callStoreAction({ action: 'orderStatus', orderId, status, note });
    if (http !== 200 || !data?.ok) {
      let error = data?.error || 'Status change failed';
      if (data?.code === 'INSUFFICIENT_STOCK' && Array.isArray(data.shortages)) {
        error =
          'Stock insuffisant — commande non acceptée, aucun stock déduit : ' +
          data.shortages.map((s: any) => `${s.name} (demandé ${s.requested}, disponible ${s.available})`).join(', ');
      }
      return { ok: false, error, code: data?.code };
    }
    if (Array.isArray(data.orders)) setOrders(prev => mergeOrdersById(prev, data.orders));
    applyServerProducts(data.products);
    logActivity('ORDER_STATUS_UPDATE', `Statut commande ${orderId} changé vers "${status}"`, orderId);
    return { ok: true };
  };

  const activeCategories = React.useMemo(() => categories.filter(c => c.active), [categories]);
  const inactiveCategoryIds = React.useMemo(
    () => new Set(categories.filter(c => !c.active).map(c => c.id)),
    [categories]
  );
  const isCatalogueMissing = catalogStatus !== 'ready' && products === INITIAL_PRODUCTS;
  // Listings hide discontinued products and products of hidden categories.
  const catalogProducts = React.useMemo(
    () =>
      isCatalogueMissing
        ? []
        : products.filter(p => !p.discontinued && !inactiveCategoryIds.has(p.category)),
    [products, inactiveCategoryIds, isCatalogueMissing]
  );

  const saveCategories = async (list: CategoryDef[]) => {
    const { status, data } = await callStoreAction({ action: 'categoriesSave', categories: list });
    if (status !== 200 || !data?.ok) return { ok: false, error: data?.error || 'Enregistrement refusé' };
    const saved: CategoryDef[] = Array.isArray(data.categories) ? data.categories : list;
    applyCategories(saved);
    safeLocalStorageSet('top_laptop_categories_v1', saved);
    logActivity('PRODUCT_UPDATE', 'Mise à jour de la liste des catégories', 'categories');
    return { ok: true };
  };

  const setProductDiscontinued = async (productId: string, discontinued: boolean) => {
    const { status, data } = await callStoreAction({ action: 'productSetDiscontinued', productId, discontinued });
    if (status !== 200 || !data?.ok) return { ok: false, error: data?.error || 'Action refusée' };
    if (Array.isArray(data.products)) {
      const byId = new Map((data.products as Product[]).map(p => [p.id, p]));
      setProducts(prev => prev.map(p => {
        const sp = byId.get(p.id);
        return sp ? { ...p, discontinued: sp.discontinued, discontinuedAt: sp.discontinuedAt, discontinuedBy: sp.discontinuedBy, rev: sp.rev } : p;
      }));
    }
    refreshFromCloud().catch(() => {});
    return { ok: true };
  };

  const setProductAvailability = async (productId: string, unavailable: boolean) => {
    const { status, data } = await callStoreAction({ action: 'productSetAvailability', productId, unavailable });
    if (status !== 200 || !data?.ok) return { ok: false, error: data?.error || 'Action refusée' };
    if (Array.isArray(data.products)) {
      const byId = new Map((data.products as Product[]).map(p => [p.id, p]));
      setProducts(prev => prev.map(p => {
        const sp = byId.get(p.id);
        return sp
          ? { ...p, unavailable: sp.unavailable, availabilityChangedAt: sp.availabilityChangedAt, availabilityChangedBy: sp.availabilityChangedBy, rev: sp.rev }
          : p;
      }));
    }
    refreshFromCloud().catch(() => {});
    return { ok: true };
  };

  // Recycle Bin (Super Admin only, enforced by the server)
  type RecycleBinResult = { ok: boolean; error?: string; entries?: RecycleBinEntry[] };
  const recycleBinCall = async (body: Record<string, unknown>): Promise<RecycleBinResult> => {
    const { status, data } = await callStoreAction(body);
    if (status !== 200 || !data?.ok) return { ok: false, error: data?.error || 'Action refusée' };
    if (Array.isArray(data.orders)) {
      const ids = new Set((data.orders as Order[]).map(o => o.id));
      setOrders(prev => mergeOrdersById(prev.filter(o => ids.has(o.id)), data.orders));
    }
    return { ok: true, entries: data.entries || [] };
  };
  const deleteOrder = async (orderId: string) => {
    const r = await recycleBinCall({ action: 'orderDelete', orderId });
    if (r.ok) logActivity('ORDER_DELETE', `Commande ${orderId} déplacée vers la corbeille`, orderId);
    return r;
  };
  const fetchRecycleBin = () => recycleBinCall({ action: 'recycleBinList' });
  const restoreDeletedOrder = async (orderId: string) => {
    const r = await recycleBinCall({ action: 'recycleBinRestore', orderId });
    if (r.ok) logActivity('ORDER_RESTORE', `Commande ${orderId} restaurée depuis la corbeille`, orderId);
    return r;
  };
  const purgeDeletedOrder = async (orderId: string) => {
    const r = await recycleBinCall({ action: 'recycleBinPurge', orderId });
    if (r.ok) logActivity('ORDER_DELETE', `Commande ${orderId} supprimée définitivement`, orderId);
    return r;
  };

  // Delivery Companies Management
  const addDeliveryCompany = (companyData: Omit<DeliveryCompany, 'id'>) =>
    runAction({ action: 'deliveryCompanyCreate', company: { ...companyData, id: newRecordId('del-') } });

  const updateDeliveryCompany = (id: string, updated: Partial<DeliveryCompany>, expectedRev: number | undefined) =>
    runAction({ action: 'deliveryCompanyUpdate', id, expectedRev: expectedRev ?? 0, changes: withClears(updated) });

  const deleteDeliveryCompany = (id: string) =>
    runAction({ action: 'deliveryCompanyDelete', id, expectedRev: deliveryCompanies.find(c => c.id === id)?.rev ?? 0 });

  // One price at a time, and only if it is still the one shown on screen.
  const updateWilayaDeliveryPrice = (companyId: string, wilayaCode: number, homePrice: number, deskPrice: number, isSupported: boolean) =>
    runAction({
      action: 'deliveryPriceSet',
      id: companyId,
      wilayaCode,
      price: { homePriceDZD: homePrice, stopDeskPriceDZD: deskPrice, isSupported },
      expected: deliveryCompanies.find(c => c.id === companyId)?.wilayaPricing?.[wilayaCode] ?? null,
    });

  const toggleWilayaActive = (wilayaCode: number) => {
    const w = wilayas.find(x => x.code === wilayaCode);
    return runAction({ action: 'wilayaSetActive', code: wilayaCode, isActive: !w?.isActive, expectedRev: w?.rev ?? 0 });
  };

  // Employee Management (passcode is transmitted write-only to server for PBKDF2 hashing; never stored client-side)
  type EmployeeOpResult = { ok: boolean; error?: string };
  const applyEmployeeResponse = (data: any) => {
    if (Array.isArray(data?.employees)) setEmployees(stripEmployeesListSecrets(data.employees));
  };

  // Each employee change is a single-record server action (conditional write), so a
  // stale staff list can never undo someone else's change. Only a Super Admin can
  // create, edit or delete; manage_employees may only (de)activate non-admin accounts.
  const addEmployee = async (empData: Omit<Employee, 'id' | 'createdAt'>): Promise<EmployeeOpResult> => {
    const { status, data } = await callStoreAction({
      action: 'employeeCreate',
      employee: {
        name: empData.name,
        email: empData.email,
        role: empData.role,
        customPermissions: empData.customPermissions || [],
        passcode: empData.passcode
      }
    });
    if (status !== 200 || !data?.ok) return { ok: false, error: data?.error || 'Création refusée' };
    applyEmployeeResponse(data);
    logActivity('EMPLOYEE_UPDATE', `Création du compte employé ${empData.name} (${empData.role})`, data.employeeId);
    return { ok: true };
  };

  const updateEmployee = async (id: string, updated: Partial<Employee>): Promise<EmployeeOpResult> => {
    const keys = Object.keys(updated).filter(k => (updated as any)[k] !== undefined);
    const onlyActive = keys.length === 1 && keys[0] === 'isActive';
    const { status, data } = onlyActive
      ? await callStoreAction({ action: 'employeeSetActive', id, isActive: updated.isActive === true })
      : await callStoreAction({
          action: 'employeeUpdate',
          id,
          changes: {
            ...(updated.name !== undefined ? { name: updated.name } : {}),
            ...(updated.email !== undefined ? { email: updated.email } : {}),
            ...(updated.role !== undefined ? { role: updated.role } : {}),
            ...(updated.customPermissions !== undefined ? { customPermissions: updated.customPermissions } : {}),
            ...(updated.passcode && updated.passcode.trim() ? { passcode: updated.passcode } : {})
          }
        });
    if (status !== 200 || !data?.ok) return { ok: false, error: data?.error || 'Modification refusée' };
    applyEmployeeResponse(data);
    logActivity('EMPLOYEE_UPDATE', `Modification du compte employé ${id}`, id);
    return { ok: true };
  };

  const deleteEmployee = async (id: string): Promise<EmployeeOpResult> => {
    const { status, data } = await callStoreAction({ action: 'employeeDelete', id });
    if (status !== 200 || !data?.ok) return { ok: false, error: data?.error || 'Suppression refusée' };
    applyEmployeeResponse(data);
    logActivity('EMPLOYEE_UPDATE', `Suppression du compte employé ${id}`, id);
    return { ok: true };
  };

  // Backups live on the server (daily and on demand); the browser only asks for them.
  const listBackups = async () => {
    const r = await runAction({ action: 'backupList' });
    return { ok: r.ok, error: r.error, backups: r.data?.backups as ServerBackup[] | undefined, encryption: r.data?.encryption as BackupEncryption | undefined };
  };
  const createBackup = async () => {
    const r = await runAction({ action: 'backupCreate' });
    return { ok: r.ok, error: r.error, backup: r.data?.backup as ServerBackup | undefined };
  };
  const verifyBackup = async (id: string) => {
    const r = await runAction({ action: 'backupVerify', id });
    return { ok: r.ok, error: r.error, verified: r.data?.verified === true };
  };
  const downloadBackup = async (id: string) => {
    const r = await runAction({ action: 'backupDownload', id });
    return { ok: r.ok, error: r.error, file: r.data?.file as unknown };
  };
  const restoreBackup = async (request: { id?: string; file?: unknown; mode: RestoreMode; dryRun: boolean }) => {
    const r = await runAction({ action: 'backupRestore', ...request, confirm: 'RESTORE' });
    if (!request.dryRun) await refreshFromCloud().catch(() => {});
    return { ok: r.ok, error: r.error, code: r.code, result: r.data?.report ? (r.data as RestoreResult) : undefined };
  };

  const updateSettings = async (
    newSettings: Partial<StoreSettings>
  ): Promise<{ savedLocal: boolean; syncedCloud: boolean; error?: string }> => {
    const prev = settingsRef.current;
    const merged = {
      ...prev,
      ...newSettings,
      socialLinks: {
        ...prev.socialLinks,
        ...(newSettings.socialLinks || {}),
      },
    };
    const effectiveWhatsapp =
      merged.whatsappNumber?.trim() || merged.contactPhone?.trim() || OFFICIAL_PHONE_LOCAL;
    const effectiveContactPhone =
      merged.contactPhone?.trim() || merged.whatsappNumber?.trim() || OFFICIAL_PHONE_LOCAL;

    const next: StoreSettings = {
      ...merged,
      whatsappNumber: effectiveWhatsapp,
      contactPhone: effectiveContactPhone,
      socialLinks: {
        ...merged.socialLinks,
        whatsapp: buildWhatsAppUrl(effectiveWhatsapp),
      },
    };

    settingsRef.current = next;
    setSettings(next);

    // 1. Persist immediately into central siteConfig storage
    saveSiteConfigToStorage({
      storeName: next.storeName,
      phone: next.contactPhone,
      whatsappNumber: next.whatsappNumber,
      whatsappUrl: next.socialLinks.whatsapp,
      email: next.contactEmail,
      address: next.storeAddress,
      facebook: next.socialLinks.facebook,
      instagram: next.socialLinks.instagram,
      tiktok: next.socialLinks.tiktok,
      youtube: next.socialLinks.youtube,
      linkedin: next.socialLinks.linkedin,
    });

    // 2. Persist into localStorage, IndexedDB, and Netlify Cloud Blobs with dirty-key protection
    const status = await persistStoreKeyWithAck('settings', next);

    if (status.error) {
      // Refused by the server: show the stored settings again.
      refreshFromCloud().catch(() => {});
      return status;
    }

    // 3. Keep the documents' company header in step with the store settings.
    if (hasPermission('manage_document_settings')) {
      const header: Partial<DocumentCompanySettings> = {
        companyName: next.storeName || documentSettings.companyName,
        address: next.storeAddress || documentSettings.address,
        phone: next.contactPhone || next.whatsappNumber || documentSettings.phone,
        email: next.contactEmail || documentSettings.email,
        rc: next.tradeRegisterRC ?? documentSettings.rc,
        nif: next.taxNumberNIF ?? documentSettings.nif,
      };
      const changed = Object.fromEntries(
        Object.entries(header).filter(([k, v]) => v !== documentSettings[k as keyof DocumentCompanySettings])
      );
      if (Object.keys(changed).length > 0) await runAction({ action: 'documentSettingsSave', changes: changed });
    }

    logActivity('THEME_CHANGE', 'Mise à jour des paramètres de contact et boutique');
    return status;
  };

  const resetToDemoCatalog = () => {
    // Production safety guard: Netlify Blobs is the source of truth — never overwrite cloud data with client fallbacks.
    refreshFromCloud().catch(() => {});
  };

  // ==========================================
  // COMMERCIAL DOCUMENTS OPERATIONS (WITH RBAC & VALIDATION)
  // ==========================================
  // The server numbers, totals and checks every document, and marks a linked order as
  // paid when its facture is. The browser only sends what was typed.
  const runDocumentAction = async (body: Record<string, unknown>): Promise<DocumentResult> => {
    const r = await runAction(body);
    if (!r.ok) return { ok: false, errors: r.errors || [r.error || 'Action refusée'] };
    refreshFromCloud().catch(() => {});
    return { ok: true, document: r.data.document as CommercialDocument };
  };

  const createCommercialDocument = async (
    draft: Omit<CommercialDocument, 'id' | 'number' | 'sequenceNumber' | 'year' | 'createdAt'>,
    issueImmediately = false
  ): Promise<DocumentResult> => {
    if (!hasPermission(getPermissionForDocType(draft.type))) {
      return { ok: false, errors: ['Permission refusée : votre rôle ne permet pas de créer ce type de document.'] };
    }
    return runDocumentAction({ action: 'documentCreate', document: { ...draft, id: newRecordId('doc-') }, issue: issueImmediately });
  };

  const revOfDocument = (docId: string) => commercialDocuments.find((d) => d.id === docId)?.rev ?? 0;

  const updateDraftDocument = (docId: string, patch: Partial<CommercialDocument>, expectedRev: number | undefined) =>
    runDocumentAction({ action: 'documentUpdate', id: docId, expectedRev: expectedRev ?? 0, changes: withClears(patch) });

  const issueCommercialDocument = (docId: string, expectedRev?: number) =>
    runDocumentAction({ action: 'documentIssue', id: docId, expectedRev: expectedRev ?? revOfDocument(docId) });

  const updateBLStatus = (docId: string, status: 'prepared' | 'delivered' | 'returned') =>
    runDocumentAction({ action: 'documentStatus', id: docId, expectedRev: revOfDocument(docId), status });

  const cancelCommercialDocument = (docId: string, reason?: string) =>
    runDocumentAction({ action: 'documentCancel', id: docId, expectedRev: revOfDocument(docId), reason });

  const duplicateCommercialDocument = async (docId: string): Promise<DocumentResult> => {
    const source = commercialDocuments.find((d) => d.id === docId);
    if (!source) {
      return { ok: false, errors: ['Document source introuvable.'] };
    }
    const draft = buildConvertedDraft(source, source.type, documentSettings, currentEmployee);
    // Keep same doc type without overriding sourceDocumentId unless desired
    return createCommercialDocument(
      {
        ...draft,
        sourceDocumentId: undefined,
        sourceDocumentNumber: undefined,
      },
      false
    );
  };

  const convertCommercialDocument = async (
    sourceId: string,
    targetType: CommercialDocType,
    issueImmediately = false
  ): Promise<DocumentResult> => {
    const source = commercialDocuments.find((d) => d.id === sourceId);
    if (!source) {
      return { ok: false, errors: ['Document source introuvable.'] };
    }
    if (source.status === 'cancelled') {
      return { ok: false, errors: ['Impossible de convertir un document annulé.'] };
    }
    if (!hasPermission(getPermissionForDocType(targetType))) {
      return { ok: false, errors: ['Permission refusée pour créer ce document cible.'] };
    }

    const draft = buildConvertedDraft(source, targetType, documentSettings, currentEmployee);
    const result = await createCommercialDocument(draft, issueImmediately);
    if (result.ok) {
      logActivity(
        'DOCUMENT_CONVERT',
        `Conversion ${source.number} -> ${result.document.number}`,
        result.document.id
      );
    }
    return result;
  };

  const updateDocumentSettings = (patch: Partial<DocumentCompanySettings>, expectedRev?: number) =>
    runAction({
      action: 'documentSettingsSave',
      changes: patch,
      ...(expectedRev !== undefined ? { expectedRev } : {}),
    });

  const resetDocumentCounter = (type: CommercialDocType, year: number, nextValue: number) =>
    runAction({ action: 'documentCounterSet', type, year, value: Math.max(0, Math.floor(Number(nextValue) || 0)) });

  // ==========================================
  // B2B CUSTOMERS DATABASE CRUD (API + DB PERSISTENT)
  // ==========================================
  const createCustomerRecord = async (
    input: Omit<CustomerRecord, 'id' | 'createdAt' | 'updatedAt'>
  ): Promise<{ ok: true; customer: CustomerRecord } | { ok: false; errors: string[] }> => {
    if (!hasPermission('manage_customers')) {
      return { ok: false, errors: ['Permission refusée : accès à la base clients requis.'] };
    }
    const res = await createCustomerInDatabase(input);
    if (!res.ok) return res;
    setCustomers(res.customers);
    setCustomersDbSource(res.source);
    return { ok: true, customer: res.customer };
  };

  const updateCustomerRecord = async (
    id: string,
    input: Omit<CustomerRecord, 'id' | 'createdAt' | 'updatedAt'>,
    expectedRev: number | undefined
  ): Promise<{ ok: true; customer: CustomerRecord } | { ok: false; errors: string[] }> => {
    if (!hasPermission('manage_customers')) {
      return { ok: false, errors: ['Permission refusée : accès à la base clients requis.'] };
    }
    const res = await updateCustomerInDatabase(id, input, expectedRev ?? 0);
    if (!res.ok) {
      refreshCustomersFromDb().catch(() => {});
      return res;
    }
    setCustomers(res.customers);
    setCustomersDbSource(res.source);
    return { ok: true, customer: res.customer };
  };

  const deleteCustomerRecord = async (
    id: string
  ): Promise<{ ok: true } | { ok: false; error: string }> => {
    if (!hasPermission('manage_customers')) {
      return { ok: false, error: 'Permission refusée : accès à la base clients requis.' };
    }
    const res = await deleteCustomerFromDatabase(id, customers.find((c) => c.id === id)?.rev ?? 0);
    if (!res.ok) {
      refreshCustomersFromDb().catch(() => {});
      return res;
    }
    setCustomers(res.customers);
    setCustomersDbSource(res.source);
    return { ok: true };
  };

  return (
    <StoreContext.Provider
      value={{
        products,
        orders,
        wilayas,
        deliveryCompanies,
        employees,
        inventoryMovements,
        activityLogs,
        settings,
        currentEmployee,
        isAdminAuthenticated: Boolean(currentEmployee && currentEmployee.isActive && getCloudAuthKey()),
        lastAuthError,
        hasPermission,
        loginEmployee,
        logoutEmployee,
        addProduct,
        updateProduct,
        deleteProduct,
        recordStockMovement,
        createOrder,
        updateOrderStatus,
        deleteOrder,
        catalogProducts,
        isCatalogueMissing,
        catalogStatus,
        categories,
        activeCategories,
        saveCategories,
        setProductDiscontinued,
        setProductAvailability,
        fetchRecycleBin,
        restoreDeletedOrder,
        purgeDeletedOrder,
        addDeliveryCompany,
        updateDeliveryCompany,
        deleteDeliveryCompany,
        updateWilayaDeliveryPrice,
        toggleWilayaActive,
        addEmployee,
        updateEmployee,
        deleteEmployee,
        logActivity,
        listBackups,
        createBackup,
        verifyBackup,
        downloadBackup,
        restoreBackup,
        updateSettings,
        resetToDemoCatalog,
        refreshFromCloud,
        commercialDocuments,
        documentSettings,
        createCommercialDocument,
        updateDraftDocument,
        issueCommercialDocument,
        updateBLStatus,
        cancelCommercialDocument,
        duplicateCommercialDocument,
        convertCommercialDocument,
        updateDocumentSettings,
        resetDocumentCounter,
        customers,
        customersDbSource,
        refreshCustomersFromDb,
        createCustomerRecord,
        updateCustomerRecord,
        deleteCustomerRecord
      }}
    >
      {children}
    </StoreContext.Provider>
  );
};

export const useStore = (): StoreContextType => {
  const context = useContext(StoreContext);
  if (!context) {
    throw new Error('useStore must be used within a StoreProvider');
  }
  return context;
};
