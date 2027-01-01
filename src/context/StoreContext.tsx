import React, { createContext, useContext, useState, useEffect } from 'react';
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
  DatabaseBackup,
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
  persistStoreBatch,
  placeOrderOnServer,
  callStoreAction,
  newStockOpId,
  newOrderIdempotencyKey,
  mergeOrdersById,
  hasReceivedCloudCatalogue,
  idbGet,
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
  generateNextDocumentNumber,
  getCounterKey,
  getPermissionForDocType,
  migrateEmployeesDocPermissions,
  normalizeDocumentSettings,
  recalculateDocumentTotals,
  reconcileFacturesWithReceipts,
  validateCommercialDocumentInput,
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
  backups: DatabaseBackup[];
  settings: StoreSettings;
  currentEmployee: Employee | null;
  isAdminAuthenticated: boolean;
  
  // Auth & RBAC
  lastAuthError: string | null;
  hasPermission: (permission: EmployeePermission) => boolean;
  loginEmployee: (passcode: string) => Promise<Employee | null>;
  logoutEmployee: () => void;
  
  // Products & Profit CRUD
  addProduct: (product: Omit<Product, 'id' | 'createdAt' | 'profitDZD' | 'profitMarginPercent'>) => void;
  updateProduct: (id: string, updated: Partial<Product>) => void;
  deleteProduct: (id: string) => void;
  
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
  updateOrderStatus: (orderId: string, status: OrderStatus, note?: string, allowShortage?: boolean) => Promise<{ ok: boolean; error?: string; code?: string }>;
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
  setProductAvailability: (productId: string, unavailable: boolean) => Promise<{ ok: boolean; error?: string }>;
  setProductDiscontinued: (productId: string, discontinued: boolean) => Promise<{ ok: boolean; error?: string }>;
  deleteOrder: (orderId: string) => Promise<{ ok: boolean; error?: string; entries?: RecycleBinEntry[] }>;
  fetchRecycleBin: () => Promise<{ ok: boolean; error?: string; entries?: RecycleBinEntry[] }>;
  restoreDeletedOrder: (orderId: string) => Promise<{ ok: boolean; error?: string; entries?: RecycleBinEntry[] }>;
  purgeDeletedOrder: (orderId: string) => Promise<{ ok: boolean; error?: string; entries?: RecycleBinEntry[] }>;
  
  // Delivery Companies & 69 Wilayas
  addDeliveryCompany: (company: Omit<DeliveryCompany, 'id'>) => void;
  updateDeliveryCompany: (id: string, updated: Partial<DeliveryCompany>) => void;
  deleteDeliveryCompany: (id: string) => void;
  updateWilayaDeliveryPrice: (companyId: string, wilayaCode: number, homePrice: number | null, deskPrice: number | null, isSupported: boolean) => void;
  toggleWilayaActive: (wilayaCode: number) => void;
  
  // Employee Management
  addEmployee: (employee: Omit<Employee, 'id' | 'createdAt'>) => Promise<{ ok: boolean; error?: string }>;
  updateEmployee: (id: string, updated: Partial<Employee>) => Promise<{ ok: boolean; error?: string }>;
  deleteEmployee: (id: string) => Promise<{ ok: boolean; error?: string }>;
  
  // Activity Logging & Backups
  logActivity: (action: ActivityAction, details: string, targetRecord?: string) => void;
  createDatabaseBackup: () => DatabaseBackup;
  restoreDatabaseBackup: (backupJson: string) => boolean;
  
  // General Settings
  updateSettings: (newSettings: Partial<StoreSettings>) => Promise<{ savedLocal: boolean; syncedCloud: boolean }>;
  resetToDemoCatalog: () => void;
  refreshFromCloud: () => Promise<void>;

  // Commercial Documents Module (BL, Proforma, Facture, Receipt)
  commercialDocuments: CommercialDocument[];
  documentSettings: DocumentCompanySettings;
  createCommercialDocument: (
    draft: Omit<CommercialDocument, 'id' | 'number' | 'sequenceNumber' | 'year' | 'createdAt'>,
    issueImmediately?: boolean
  ) => { ok: true; document: CommercialDocument } | { ok: false; errors: string[] };
  updateDraftDocument: (
    docId: string,
    patch: Partial<CommercialDocument>
  ) => { ok: true; document: CommercialDocument } | { ok: false; errors: string[] };
  issueCommercialDocument: (
    docId: string
  ) => { ok: true; document: CommercialDocument } | { ok: false; errors: string[] };
  updateBLStatus: (
    docId: string,
    status: 'prepared' | 'delivered' | 'returned'
  ) => { ok: true; document: CommercialDocument } | { ok: false; errors: string[] };
  cancelCommercialDocument: (
    docId: string,
    reason?: string
  ) => { ok: true; document: CommercialDocument } | { ok: false; errors: string[] };
  duplicateCommercialDocument: (
    docId: string
  ) => { ok: true; document: CommercialDocument } | { ok: false; errors: string[] };
  convertCommercialDocument: (
    sourceId: string,
    targetType: CommercialDocType,
    issueImmediately?: boolean
  ) => { ok: true; document: CommercialDocument } | { ok: false; errors: string[] };
  updateDocumentSettings: (patch: Partial<DocumentCompanySettings>) => void;
  resetDocumentCounter: (type: CommercialDocType, year: number, nextValue: number) => void;

  // B2B Customers Database (Server JSON/API & Cloud Blobs)
  customers: CustomerRecord[];
  customersDbSource: CustomerDbSource;
  refreshCustomersFromDb: () => Promise<void>;
  createCustomerRecord: (
    input: Omit<CustomerRecord, 'id' | 'createdAt' | 'updatedAt'>
  ) => Promise<{ ok: true; customer: CustomerRecord } | { ok: false; errors: string[] }>;
  updateCustomerRecord: (
    id: string,
    input: Omit<CustomerRecord, 'id' | 'createdAt' | 'updatedAt'>
  ) => Promise<{ ok: true; customer: CustomerRecord } | { ok: false; errors: string[] }>;
  deleteCustomerRecord: (id: string) => Promise<{ ok: true } | { ok: false; error: string }>;
}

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
          const clean = stripEmployeesListSecrets(parsed);
          const { employees: migrated } = migrateEmployeesDocPermissions(clean);
          safeLocalStorageSet('top_laptop_employees', migrated);
          return migrated;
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
          const clean = stripEmployeeSecrets(parsed);
          const { employees: migrated } = migrateEmployeesDocPermissions([clean]);
          const resolved = stripEmployeeSecrets(migrated[0] || clean);
          safeLocalStorageSet('top_laptop_current_employee', resolved);
          return resolved;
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

  // 8. Backups
  const [backups, setBackups] = useState<DatabaseBackup[]>(() => {
    try {
      const saved = localStorage.getItem('top_laptop_backups');
      if (saved) return JSON.parse(saved);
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
      const { employees: migrated } = migrateEmployeesDocPermissions(
        stripEmployeesListSecrets(remote.employees)
      );
      setEmployees(migrated);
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
      setDocumentSettings(normalizeDocumentSettings(remote.documentSettings, remote.settings || settings));
    }
    if (Array.isArray(remote.commercialDocuments)) {
      setCommercialDocuments((prev) => reconcileFacturesWithReceipts(mergeOrdersById(prev, remote.commercialDocuments)));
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

    idbGet<DatabaseBackup[]>('backups').then((savedBackups) => {
      if (isMounted && Array.isArray(savedBackups)) {
        let scrubbed = false;
        const cleanBackups = savedBackups.map((b) => {
          try {
            const snap = JSON.parse(b.dataJson);
            if (
              Array.isArray(snap.employees) &&
              snap.employees.some(
                (e: Record<string, unknown>) =>
                  e && typeof e === 'object' && ('passcode' in e || 'passcodeHash' in e)
              )
            ) {
              scrubbed = true;
              snap.employees = stripEmployeesListSecrets(snap.employees);
              return { ...b, dataJson: JSON.stringify(snap) };
            }
          } catch {
            // keep malformed backup untouched
          }
          return b;
        });
        setBackups(cleanBackups);
        if (scrubbed) {
          idbSet('backups', cleanBackups).catch(() => {});
        }
      }
    });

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
    const { employees: migrated } = migrateEmployeesDocPermissions(
      stripEmployeesListSecrets(rawList)
    );
    const matched =
      migrated.find((e) => e.id === cloudCheck.employee?.id) ||
      (cloudCheck.employee ? stripEmployeeSecrets(cloudCheck.employee) : migrated[0]);

    if (!matched || matched.isActive === false) {
      clearCloudSession(false);
      setLastAuthError("Code d'accès incorrect ou compte suspendu.");
      return null;
    }

    setEmployees(migrated);
    safeLocalStorageSet('top_laptop_employees', migrated);
    idbSet('employees', migrated);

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
    setBackups([]);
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

  // Product CRUD with automatic Profit Calculations & Immediate Cloud + IndexedDB Persistence
  const addProduct = (productData: Omit<Product, 'id' | 'createdAt' | 'profitDZD' | 'profitMarginPercent'>) => {
    const profitDZD = productData.priceDZD - productData.purchasePriceDZD;
    const profitMarginPercent = productData.priceDZD > 0 
      ? Number(((profitDZD / productData.priceDZD) * 100).toFixed(2)) 
      : 0;

    const newProduct: Product = {
      ...productData,
      id: 'tl-' + Date.now().toString(36) + Math.random().toString(36).substring(2, 5),
      profitDZD,
      profitMarginPercent,
      createdAt: new Date().toISOString()
    };

    const initialMovement: InventoryMovement = {
      id: 'mov-' + Date.now().toString(36) + Math.random().toString(36).substring(2, 4),
      productId: newProduct.id,
      productName: newProduct.name,
      sku: newProduct.sku,
      type: 'in_restock',
      quantityChange: newProduct.stock,
      previousStock: 0,
      newStock: newProduct.stock,
      reason: 'Création initiale du produit',
      performedBy: currentEmployee?.name || 'Système',
      createdAt: new Date().toISOString()
    };

    setProducts(prev => {
      const next = [newProduct, ...prev];
      persistStoreKey('products', next, true);
      return next;
    });

    setInventoryMovements(prev => {
      const next = [initialMovement, ...prev];
      persistStoreKey('inventoryMovements', next, false);
      return next;
    });

    logActivity('PRODUCT_CREATE', `Création du produit ${newProduct.name} (SKU: ${newProduct.sku})`, newProduct.id);
  };

  const updateProduct = (id: string, updated: Partial<Product>) => {
    let updatedProductName = id;
    const current = products.find(p => p.id === id);
    // Stock is owned by the server: a stock change from the product form is sent as
    // a separate, recorded stock adjustment; the generic save keeps the stored stock.
    const stockDiff =
      current && updated.stock !== undefined && updated.stock !== current.stock
        ? Math.max(0, updated.stock) - current.stock
        : 0;
    const { stock: _ignoredStock, ...rest } = updated;

    setProducts(prev => {
      const next = prev.map(p => {
        if (p.id === id) {
          updatedProductName = updated.name || p.name;
          const newPrice = updated.priceDZD !== undefined ? updated.priceDZD : p.priceDZD;
          const newPurchase = updated.purchasePriceDZD !== undefined ? updated.purchasePriceDZD : p.purchasePriceDZD;
          const profitDZD = newPrice - newPurchase;
          const profitMarginPercent = newPrice > 0 ? Number(((profitDZD / newPrice) * 100).toFixed(2)) : 0;

          return {
            ...p,
            ...rest,
            profitDZD,
            profitMarginPercent,
            updatedAt: new Date().toISOString()
          };
        }
        return p;
      });

      persistStoreKey('products', next, true);
      return next;
    });

    if (stockDiff !== 0) {
      recordStockMovement(
        id,
        stockDiff > 0 ? 'in_restock' : 'adjustment',
        stockDiff,
        'Ajustement manuel du stock depuis la fiche produit'
      );
    }

    logActivity('PRODUCT_UPDATE', `Mise à jour du produit ${updatedProductName}`, id);
  };

  const deleteProduct = (id: string) => {
    const prod = products.find(p => p.id === id);
    setProducts(prev => {
      const next = prev.filter(p => p.id !== id);
      persistStoreKey('products', next, true);
      return next;
    });
    logActivity('PRODUCT_DELETE', `Suppression du produit ${prod?.name || id}`, id);
  };

  // Stock Movement Recorder
  // Applies the server's view of products after a server-side stock operation.
  const applyServerProducts = (serverProducts: unknown) => {
    if (!Array.isArray(serverProducts)) return;
    const byId = new Map((serverProducts as Product[]).map(p => [p.id, p]));
    setProducts(prev =>
      prev.map(p => {
        const sp = byId.get(p.id);
        return sp ? { ...p, stock: sp.stock, status: sp.status, updatedAt: sp.updatedAt } : p;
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
  // cancellation/return, each exactly once. Accepting beyond the stock needs `allowShortage`.
  const updateOrderStatus = async (
    orderId: string,
    status: OrderStatus,
    note?: string,
    allowShortage = false
  ): Promise<{ ok: boolean; error?: string; code?: string }> => {
    const { status: http, data } = await callStoreAction({ action: 'orderStatus', orderId, status, note, allowShortage });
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

  const setProductAvailability = async (productId: string, unavailable: boolean) => {
    const { status, data } = await callStoreAction({ action: 'productSetAvailability', productId, unavailable });
    if (status !== 200 || !data?.ok) return { ok: false, error: data?.error || 'Action refusée' };
    setProducts(prev => prev.map(p => (p.id === productId ? { ...p, unavailable } : p)));
    refreshFromCloud().catch(() => {});
    return { ok: true };
  };

  const setProductDiscontinued = async (productId: string, discontinued: boolean) => {
    const { status, data } = await callStoreAction({ action: 'productSetDiscontinued', productId, discontinued });
    if (status !== 200 || !data?.ok) return { ok: false, error: data?.error || 'Action refusée' };
    if (Array.isArray(data.products)) {
      const byId = new Map((data.products as Product[]).map(p => [p.id, p]));
      setProducts(prev => prev.map(p => {
        const sp = byId.get(p.id);
        return sp ? { ...p, discontinued: sp.discontinued, discontinuedAt: sp.discontinuedAt, discontinuedBy: sp.discontinuedBy } : p;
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
  const addDeliveryCompany = (companyData: Omit<DeliveryCompany, 'id'>) => {
    const newComp: DeliveryCompany = {
      ...companyData,
      id: 'del-' + Date.now().toString(36)
    };
    setDeliveryCompanies(prev => {
      const next = [...prev, newComp];
      persistStoreKey('deliveryCompanies', next, true);
      return next;
    });
    logActivity('DELIVERY_COMPANY_UPDATE', `Ajout de la société de livraison ${newComp.name}`, newComp.id);
  };

  const updateDeliveryCompany = (id: string, updated: Partial<DeliveryCompany>) => {
    setDeliveryCompanies(prev => {
      const next = prev.map(c => (c.id === id ? { ...c, ...updated } : c));
      persistStoreKey('deliveryCompanies', next, true);
      return next;
    });
    logActivity('DELIVERY_COMPANY_UPDATE', `Modification de la société de livraison ${id}`, id);
  };

  const deleteDeliveryCompany = (id: string) => {
    setDeliveryCompanies(prev => {
      const next = prev.filter(c => c.id !== id);
      persistStoreKey('deliveryCompanies', next, true);
      return next;
    });
    logActivity('DELIVERY_COMPANY_UPDATE', `Suppression de la société de livraison ${id}`, id);
  };

  const updateWilayaDeliveryPrice = (companyId: string, wilayaCode: number, homePrice: number | null, deskPrice: number | null, isSupported: boolean) => {
    setDeliveryCompanies(prev => {
      const next = prev.map(c => {
        if (c.id === companyId) {
          return {
            ...c,
            wilayaPricing: {
              ...c.wilayaPricing,
              [wilayaCode]: { homePriceDZD: homePrice, stopDeskPriceDZD: deskPrice, isSupported }
            }
          };
        }
        return c;
      });
      persistStoreKey('deliveryCompanies', next, true);
      return next;
    });
  };

  const toggleWilayaActive = (wilayaCode: number) => {
    setWilayas(prev => {
      const next = prev.map(w => (w.code === wilayaCode ? { ...w, isActive: !w.isActive } : w));
      persistStoreKey('wilayas', next, true);
      return next;
    });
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

  // Backup & Recovery System (never exports employee passcodes or hashes)
  const createDatabaseBackup = (): DatabaseBackup => {
    const sanitizedEmployees = stripEmployeesListSecrets(employees);
    const snapshot = {
      timestamp: new Date().toISOString(),
      products,
      orders,
      wilayas,
      deliveryCompanies,
      employees: sanitizedEmployees,
      inventoryMovements,
      settings,
      commercialDocuments,
      documentSettings,
      customers
    };

    const dataJson = JSON.stringify(snapshot);
    const hash = 'BKP-' + Math.abs(dataJson.split('').reduce((a, b) => ((a << 5) - a) + b.charCodeAt(0), 0)).toString(16);

    const newBackup: DatabaseBackup = {
      id: 'bkp-' + Date.now().toString(36),
      timestamp: new Date().toISOString(),
      version: '2.2.0',
      dataHash: hash,
      summary: {
        productsCount: products.length,
        ordersCount: orders.length,
        employeesCount: employees.length,
        deliveryCompaniesCount: deliveryCompanies.length,
        documentsCount: commercialDocuments.length,
        customersCount: customers.length
      },
      dataJson
    };

    setBackups(prev => {
      const next = [newBackup, ...prev.slice(0, 9)];
      idbSet('backups', next);
      return next;
    });
    logActivity('BACKUP_CREATE', `Sauvegarde de base de données générée (${hash})`, newBackup.id);
    return newBackup;
  };

  const restoreDatabaseBackup = (backupJson: string): boolean => {
    try {
      const parsed = JSON.parse(backupJson);
      if (parsed.products && parsed.orders && parsed.settings) {
        setProducts(parsed.products);
        setOrders(parsed.orders);
        if (parsed.wilayas) setWilayas(withOfficialWilayas(parsed.wilayas));
        if (parsed.deliveryCompanies) setDeliveryCompanies(parsed.deliveryCompanies);
        const restoredEmployees = parsed.employees
          ? migrateEmployeesDocPermissions(stripEmployeesListSecrets(parsed.employees)).employees
          : undefined;
        if (restoredEmployees) setEmployees(restoredEmployees);
        if (parsed.inventoryMovements) setInventoryMovements(parsed.inventoryMovements);
        if (parsed.settings) setSettings(parsed.settings);
        if (Array.isArray(parsed.commercialDocuments)) {
          setCommercialDocuments(reconcileFacturesWithReceipts(parsed.commercialDocuments));
        }
        if (parsed.documentSettings) {
          setDocumentSettings(normalizeDocumentSettings(parsed.documentSettings, parsed.settings));
        }
        if (Array.isArray(parsed.customers)) {
          setCustomers(parsed.customers);
        }

        persistStoreBatch({
          products: parsed.products,
          orders: parsed.orders,
          wilayas: parsed.wilayas,
          deliveryCompanies: parsed.deliveryCompanies,
          employees: restoredEmployees,
          inventoryMovements: parsed.inventoryMovements,
          settings: parsed.settings,
          commercialDocuments: Array.isArray(parsed.commercialDocuments)
            ? reconcileFacturesWithReceipts(parsed.commercialDocuments)
            : undefined,
          documentSettings: parsed.documentSettings
            ? normalizeDocumentSettings(parsed.documentSettings, parsed.settings)
            : undefined,
          customers: Array.isArray(parsed.customers) ? parsed.customers : undefined,
        });

        logActivity('BACKUP_RESTORE', 'Restauration complète de la base de données réussie');
        return true;
      }
    } catch (e) {
      console.error('Backup restore failed', e);
    }
    return false;
  };

  const updateSettings = async (
    newSettings: Partial<StoreSettings>
  ): Promise<{ savedLocal: boolean; syncedCloud: boolean }> => {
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

    // 3. Keep Documents company header synced with Store Settings (name, phone, email, address, RC, NIF)
    setDocumentSettings((prevDocSettings) => {
      const syncedDocSettings: DocumentCompanySettings = {
        ...prevDocSettings,
        companyName: next.storeName || prevDocSettings.companyName,
        address: next.storeAddress || prevDocSettings.address,
        phone: next.contactPhone || next.whatsappNumber || prevDocSettings.phone,
        email: next.contactEmail || prevDocSettings.email,
        rc: next.tradeRegisterRC ?? prevDocSettings.rc,
        nif: next.taxNumberNIF ?? prevDocSettings.nif,
      };
      persistStoreKey('documentSettings', syncedDocSettings, true);
      return syncedDocSettings;
    });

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
  const syncLinkedOrdersPaymentFromDocs = (docs: CommercialDocument[]) => {
    const paidOrderIds = new Set(
      docs
        .filter((d) => d.type === 'facture' && d.status === 'paid' && d.orderId)
        .map((d) => d.orderId!)
    );
    if (paidOrderIds.size > 0) {
      setOrders((prevOrders) => {
        let modified = false;
        const nextOrders = prevOrders.map((ord) => {
          if (paidOrderIds.has(ord.id) && ord.paymentStatus !== 'paid') {
            modified = true;
            return { ...ord, paymentStatus: 'paid' as const, updatedAt: new Date().toISOString() };
          }
          return ord;
        });
        if (modified) {
          persistStoreKey('orders', nextOrders, true);
          return nextOrders;
        }
        return prevOrders;
      });
    }
  };

  const createCommercialDocument = (
    draft: Omit<CommercialDocument, 'id' | 'number' | 'sequenceNumber' | 'year' | 'createdAt'>,
    issueImmediately = false
  ): { ok: true; document: CommercialDocument } | { ok: false; errors: string[] } => {
    const requiredPerm = getPermissionForDocType(draft.type);
    if (!hasPermission(requiredPerm)) {
      return {
        ok: false,
        errors: ['Permission refusée : votre rôle ne permet pas de créer ce type de document.'],
      };
    }

    const docDate = draft.date || new Date().toISOString().slice(0, 10);
    const year = Number(docDate.slice(0, 4)) || new Date().getFullYear();

    const { number, sequenceNumber, nextCounterValue } = generateNextDocumentNumber(
      draft.type,
      year,
      documentSettings,
      commercialDocuments
    );

    const totals = recalculateDocumentTotals({
      lines: draft.lines || [],
      tvaRate: draft.tvaRate,
      deliveryFeeDZD: draft.deliveryFeeDZD,
      applyTimbre: Boolean(draft.applyTimbre),
      settings: documentSettings,
      type: draft.type,
      paymentAmountDZD: draft.paymentAmountDZD,
    });

    const initialStatus = issueImmediately
      ? draft.type === 'bl'
        ? 'prepared'
        : draft.type === 'receipt'
        ? 'paid'
        : 'issued'
      : 'draft';

    const newDoc: CommercialDocument = {
      ...draft,
      id: 'doc-' + Date.now().toString(36) + '-' + Math.random().toString(36).substring(2, 6),
      number,
      year,
      sequenceNumber,
      date: docDate,
      status: initialStatus,
      lines: totals.lines,
      subtotalDZD: totals.subtotalDZD,
      discountTotalDZD: totals.discountTotalDZD,
      netHtDZD: totals.netHtDZD,
      tvaRate: totals.tvaRate,
      tvaAmountDZD: totals.tvaAmountDZD,
      timbreAmountDZD: totals.timbreAmountDZD,
      deliveryFeeDZD: totals.deliveryFeeDZD,
      totalDZD: totals.totalDZD,
      amountPaidDZD: draft.type === 'facture' ? 0 : draft.amountPaidDZD,
      remainingAmountDZD: draft.type === 'facture' ? totals.totalDZD : draft.remainingAmountDZD,
      paymentAmountDZD: draft.type === 'receipt' ? totals.totalDZD : draft.paymentAmountDZD,
      createdBy: currentEmployee?.name || draft.createdBy || 'Administrateur',
      createdByEmployeeId: currentEmployee?.id || draft.createdByEmployeeId,
      createdAt: new Date().toISOString(),
      issuedAt: issueImmediately ? new Date().toISOString() : undefined,
    };

    const validationErrors = validateCommercialDocumentInput(newDoc, commercialDocuments);
    if (validationErrors.length > 0) {
      return { ok: false, errors: validationErrors };
    }

    const reconciled = reconcileFacturesWithReceipts([newDoc, ...commercialDocuments]);
    const finalCreated = reconciled.find((d) => d.id === newDoc.id) || newDoc;

    const counterKey = getCounterKey(draft.type, year);
    const nextDocSettings: DocumentCompanySettings = {
      ...documentSettings,
      counters: {
        ...documentSettings.counters,
        [counterKey]: nextCounterValue,
      },
    };

    setCommercialDocuments(reconciled);
    setDocumentSettings(nextDocSettings);
    persistStoreBatch({
      commercialDocuments: reconciled,
      documentSettings: nextDocSettings,
    });
    syncLinkedOrdersPaymentFromDocs(reconciled);

    logActivity(
      issueImmediately ? 'DOCUMENT_ISSUE' : 'DOCUMENT_CREATE',
      `${issueImmediately ? 'Émission' : 'Création brouillon'} ${newDoc.number} (${newDoc.customer.name})`,
      newDoc.id
    );

    return { ok: true, document: finalCreated };
  };

  const updateDraftDocument = (
    docId: string,
    patch: Partial<CommercialDocument>
  ): { ok: true; document: CommercialDocument } | { ok: false; errors: string[] } => {
    const existing = commercialDocuments.find((d) => d.id === docId);
    if (!existing) {
      return { ok: false, errors: ['Document introuvable.'] };
    }
    if (!hasPermission(getPermissionForDocType(existing.type))) {
      return { ok: false, errors: ['Permission refusée pour modifier ce document.'] };
    }
    if (existing.status !== 'draft') {
      return {
        ok: false,
        errors: [
          `Le document ${existing.number} est déjà émis et verrouillé. Annulez-le et réémettez un nouveau document.`,
        ],
      };
    }

    const mergedLines = patch.lines ?? existing.lines;
    const totals = recalculateDocumentTotals({
      lines: mergedLines,
      tvaRate: patch.tvaRate ?? existing.tvaRate,
      deliveryFeeDZD: patch.deliveryFeeDZD ?? existing.deliveryFeeDZD,
      applyTimbre: patch.applyTimbre ?? Boolean(existing.applyTimbre),
      settings: documentSettings,
      type: existing.type,
      paymentAmountDZD: patch.paymentAmountDZD ?? existing.paymentAmountDZD,
    });

    const updatedDoc: CommercialDocument = {
      ...existing,
      ...patch,
      id: existing.id,
      type: existing.type,
      number: existing.number,
      year: existing.year,
      sequenceNumber: existing.sequenceNumber,
      status: 'draft',
      lines: totals.lines,
      subtotalDZD: totals.subtotalDZD,
      discountTotalDZD: totals.discountTotalDZD,
      netHtDZD: totals.netHtDZD,
      tvaRate: totals.tvaRate,
      tvaAmountDZD: totals.tvaAmountDZD,
      timbreAmountDZD: totals.timbreAmountDZD,
      deliveryFeeDZD: totals.deliveryFeeDZD,
      totalDZD: totals.totalDZD,
      remainingAmountDZD: existing.type === 'facture' ? totals.totalDZD : existing.remainingAmountDZD,
      paymentAmountDZD: existing.type === 'receipt' ? totals.totalDZD : existing.paymentAmountDZD,
      updatedAt: new Date().toISOString(),
    };

    const errors = validateCommercialDocumentInput(updatedDoc, commercialDocuments, { isEdit: true });
    if (errors.length > 0) {
      return { ok: false, errors };
    }

    const nextDocs = commercialDocuments.map((d) => (d.id === docId ? updatedDoc : d));
    setCommercialDocuments(nextDocs);
    persistStoreKey('commercialDocuments', nextDocs, true);
    logActivity('DOCUMENT_UPDATE', `Mise à jour brouillon ${updatedDoc.number}`, docId);

    return { ok: true, document: updatedDoc };
  };

  const issueCommercialDocument = (
    docId: string
  ): { ok: true; document: CommercialDocument } | { ok: false; errors: string[] } => {
    const existing = commercialDocuments.find((d) => d.id === docId);
    if (!existing) {
      return { ok: false, errors: ['Document introuvable.'] };
    }
    if (!hasPermission(getPermissionForDocType(existing.type))) {
      return { ok: false, errors: ['Permission refusée pour émettre ce document.'] };
    }
    if (existing.status !== 'draft') {
      return { ok: false, errors: [`Le document ${existing.number} est déjà émis.`] };
    }

    const nextStatus =
      existing.type === 'bl' ? 'prepared' : existing.type === 'receipt' ? 'paid' : 'issued';

    const issuedDoc: CommercialDocument = {
      ...existing,
      status: nextStatus,
      issuedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const errors = validateCommercialDocumentInput(issuedDoc, commercialDocuments);
    if (errors.length > 0) {
      return { ok: false, errors };
    }

    const rawNext = commercialDocuments.map((d) => (d.id === docId ? issuedDoc : d));
    const reconciled = reconcileFacturesWithReceipts(rawNext);
    const finalDoc = reconciled.find((d) => d.id === docId) || issuedDoc;

    setCommercialDocuments(reconciled);
    persistStoreKey('commercialDocuments', reconciled, true);
    syncLinkedOrdersPaymentFromDocs(reconciled);

    logActivity('DOCUMENT_ISSUE', `Émission officielle du document ${issuedDoc.number}`, docId);
    return { ok: true, document: finalDoc };
  };

  const updateBLStatus = (
    docId: string,
    status: 'prepared' | 'delivered' | 'returned'
  ): { ok: true; document: CommercialDocument } | { ok: false; errors: string[] } => {
    const existing = commercialDocuments.find((d) => d.id === docId);
    if (!existing || existing.type !== 'bl') {
      return { ok: false, errors: ['Bon de livraison introuvable.'] };
    }
    if (!hasPermission('issue_bl')) {
      return { ok: false, errors: ['Permission refusée : rôle Expéditions requis.'] };
    }
    if (existing.status === 'draft' || existing.status === 'cancelled') {
      return { ok: false, errors: ['Émettez d’abord le BL avant de changer son statut de livraison.'] };
    }

    const updated: CommercialDocument = {
      ...existing,
      status,
      updatedAt: new Date().toISOString(),
    };
    const nextDocs = commercialDocuments.map((d) => (d.id === docId ? updated : d));
    setCommercialDocuments(nextDocs);
    persistStoreKey('commercialDocuments', nextDocs, true);
    logActivity('DOCUMENT_UPDATE', `Statut BL ${updated.number} -> ${status}`, docId);
    return { ok: true, document: updated };
  };

  const cancelCommercialDocument = (
    docId: string,
    reason?: string
  ): { ok: true; document: CommercialDocument } | { ok: false; errors: string[] } => {
    const existing = commercialDocuments.find((d) => d.id === docId);
    if (!existing) {
      return { ok: false, errors: ['Document introuvable.'] };
    }
    if (
      !hasPermission(getPermissionForDocType(existing.type)) &&
      !hasPermission('cancel_documents')
    ) {
      return { ok: false, errors: ['Permission refusée pour annuler ce document.'] };
    }
    if (existing.status === 'cancelled') {
      return { ok: false, errors: ['Ce document est déjà annulé.'] };
    }

    const cancelled: CommercialDocument = {
      ...existing,
      status: 'cancelled',
      cancelledAt: new Date().toISOString(),
      cancelReason: reason?.trim() || 'Annulé par opérateur',
      updatedAt: new Date().toISOString(),
    };

    const rawNext = commercialDocuments.map((d) => (d.id === docId ? cancelled : d));
    const reconciled = reconcileFacturesWithReceipts(rawNext);
    setCommercialDocuments(reconciled);
    persistStoreKey('commercialDocuments', reconciled, true);
    logActivity('DOCUMENT_CANCEL', `Annulation du document ${cancelled.number}${reason ? ` (${reason})` : ''}`, docId);
    return { ok: true, document: cancelled };
  };

  const duplicateCommercialDocument = (
    docId: string
  ): { ok: true; document: CommercialDocument } | { ok: false; errors: string[] } => {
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

  const convertCommercialDocument = (
    sourceId: string,
    targetType: CommercialDocType,
    issueImmediately = false
  ): { ok: true; document: CommercialDocument } | { ok: false; errors: string[] } => {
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
    const result = createCommercialDocument(draft, issueImmediately);
    if (result.ok) {
      logActivity(
        'DOCUMENT_CONVERT',
        `Conversion ${source.number} -> ${result.document.number}`,
        result.document.id
      );
    }
    return result;
  };

  const updateDocumentSettings = (patch: Partial<DocumentCompanySettings>) => {
    if (!hasPermission('manage_document_settings')) return;
    setDocumentSettings((prev) => {
      const next: DocumentCompanySettings = {
        ...prev,
        ...patch,
        prefixes: {
          ...prev.prefixes,
          ...(patch.prefixes || {}),
        },
        counters: {
          ...prev.counters,
          ...(patch.counters || {}),
        },
      };
      persistStoreKey('documentSettings', next, true);
      return next;
    });
    logActivity('DOCUMENT_SETTINGS_UPDATE', 'Mise à jour des paramètres Documents & Fiscalité');
  };

  const resetDocumentCounter = (type: CommercialDocType, year: number, nextValue: number) => {
    if (!hasPermission('manage_document_settings')) return;
    const key = getCounterKey(type, year);
    const safeVal = Math.max(0, Math.floor(Number(nextValue) || 0));
    setDocumentSettings((prev) => {
      const next: DocumentCompanySettings = {
        ...prev,
        counters: {
          ...prev.counters,
          [key]: safeVal,
        },
      };
      persistStoreKey('documentSettings', next, true);
      return next;
    });
    logActivity(
      'DOCUMENT_SETTINGS_UPDATE',
      `Compteur de numérotation ${type.toUpperCase()} (${year}) réinitialisé à ${safeVal}`
    );
  };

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
    logActivity('CUSTOMER_CREATE', `Ajout client B2B ${res.customer.companyName}`, res.customer.id);
    return { ok: true, customer: res.customer };
  };

  const updateCustomerRecord = async (
    id: string,
    input: Omit<CustomerRecord, 'id' | 'createdAt' | 'updatedAt'>
  ): Promise<{ ok: true; customer: CustomerRecord } | { ok: false; errors: string[] }> => {
    if (!hasPermission('manage_customers')) {
      return { ok: false, errors: ['Permission refusée : accès à la base clients requis.'] };
    }
    const res = await updateCustomerInDatabase(id, input);
    if (!res.ok) return res;
    setCustomers(res.customers);
    setCustomersDbSource(res.source);
    logActivity('CUSTOMER_UPDATE', `Mise à jour client B2B ${res.customer.companyName}`, res.customer.id);
    return { ok: true, customer: res.customer };
  };

  const deleteCustomerRecord = async (
    id: string
  ): Promise<{ ok: true } | { ok: false; error: string }> => {
    if (!hasPermission('manage_customers')) {
      return { ok: false, error: 'Permission refusée : accès à la base clients requis.' };
    }
    const existing = customers.find((c) => c.id === id);
    const res = await deleteCustomerFromDatabase(id);
    if (!res.ok) return res;
    setCustomers(res.customers);
    setCustomersDbSource(res.source);
    logActivity('CUSTOMER_DELETE', `Suppression client B2B ${existing?.companyName || id}`, id);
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
        backups,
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
        createDatabaseBackup,
        restoreDatabaseBackup,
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
