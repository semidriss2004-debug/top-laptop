export type Language = 'fr' | 'ar';

// ==========================================
// THEMES & VISUAL IDENTITY
// ==========================================
export type ThemeId = 
  | 'cyber-neon'       // Electric Blue & Dark Navy (Signature TOP LAPTOP)
  | 'stealth-titanium' // Slate, Carbon Black & Metallic Silver (Enterprise)
  | 'emerald-matrix'   // Emerald Green, Mint & Pitch Black (Tech Performance)
  | 'hyper-amber'      // Cyberpunk Gold/Amber & Deep Obsidian (Luxury Gaming)
  | 'crimson-rog'      // Intense Crimson Red & Dark Ash (Aggressive e-Sport)
  | 'aurora-cyan';     // Polar Cyan, Deep Indigo & Violet (Futuristic)

export interface ThemeConfig {
  id: ThemeId;
  nameFr: string;
  nameAr: string;
  descriptionFr: string;
  descriptionAr: string;
  primaryColor: string;
  accentColor: string;
  bgColor: string;
  cardBgColor: string;
  borderColor: string;
  textColor: string;
  badgeBg: string;
  badgeText: string;
  glowEffect: string;
}

export interface ThemeSettings {
  activeThemeId: ThemeId;
  autoRotateWeekly: boolean;
  rotationOrder: ThemeId[];
  lastRotatedDate?: string;
}

// ==========================================
// CATEGORIES & BRANDS
// ==========================================
// Category ids are managed from the admin panel (see CategoryDef). The ten
// original ids below remain valid and keep their special behaviour.
export type ProductCategory = string;

export type CategoryIconKey =
  | 'gamepad' | 'laptop' | 'briefcase' | 'monitor' | 'key' | 'bag' | 'headphones'
  | 'cpu' | 'printer' | 'mouse' | 'keyboard' | 'cable' | 'tag' | 'sparkles';

export type CategoryAccent = 'cyan' | 'blue' | 'slate' | 'teal' | 'indigo' | 'amber' | 'emerald' | 'purple';

export interface SubcategoryDef {
  id: string;
  nameFr: string;
  nameAr: string;
}

export interface CategoryDef {
  id: string;           // permanent slug used in URLs and on products
  nameFr: string;
  nameAr: string;
  /** Optional shorter label for the header menu; cleared when the name is edited. */
  menuNameFr?: string;
  menuNameAr?: string;
  icon: CategoryIconKey;
  accent: CategoryAccent;
  active: boolean;      // hidden everywhere in the storefront when false
  showInMenu: boolean;  // header ribbon, mobile menu and footer links
  featured: boolean;    // home page department cards
  taglineFr?: string;   // short line on the home page card
  taglineAr?: string;
  order: number;
  subcategories: SubcategoryDef[];
}

export type ProductBrand = 
  | 'Apple' 
  | 'HP' 
  | 'Lenovo' 
  | 'Dell' 
  | 'ASUS' 
  | 'Acer' 
  | 'MSI'
  | 'Microsoft'
  | 'Kaspersky'
  | 'ESET'
  | 'Adobe'
  | 'Autodesk'
  | 'Targus'
  | 'Samsonite'
  | 'Havit'
  | 'Smartbarry'
  | 'Other';

export type ProductCondition = 'new' | 'used';
export type ProductStatus = 'available' | 'out_of_stock' | 'preorder';

// Digital Product & Software Specifics
// Subcategory ids come from the category list managed in the admin panel.
export type SoftwareSubcategory = string;

export interface LicenseKey {
  id: string;
  key: string;
  isUsed: boolean;
  orderId?: string;
  assignedToCustomer?: string;
  assignedAt?: string;
}

export interface DigitalProductDetails {
  subcategory: SoftwareSubcategory;
  licenseType: 'Retail' | 'OEM' | 'Volume' | 'Subscription';
  duration: 'Lifetime' | '1 Year' | '2 Years' | '3 Years' | 'Monthly';
  devicesCount: number;
  activationInstructions: {
    fr: string;
    ar: string;
  };
  licenseKeys: LicenseKey[];
  downloadUrl?: string;
  isAutoDelivery: boolean;
}

// Laptop Bags & Cases Specifics
export type BagSubcategory = string;

export type CompatibleLaptopSize = '13"' | '14"' | '15.6"' | '16"' | '17.3"';

export interface BagDetails {
  subcategory: BagSubcategory;
  compatibleSizes: CompatibleLaptopSize[];
  material: string;
  color: string;
  isWaterResistant?: boolean;
}

// ==========================================
// PRODUCT ENTITY (WITH FINANCIALS & BARCODES)
// ==========================================
export interface Product {
  /** Revision counter kept by the server; sent back with a change so that a stale one is refused. */
  rev?: number;
  id: string;
  sku: string;
  barcode: string;
  name: string;
  brand: ProductBrand;
  category: ProductCategory;
  
  // Pricing & Profit
  purchasePriceDZD: number; // Cost of goods sold (Restricted to authorized roles)
  priceDZD: number;         // Public selling price
  originalPriceDZD?: number;// Discounted from
  profitDZD: number;        // Automatically calculated (price - purchasePrice)
  profitMarginPercent: number; // Automatically calculated
  
  stock: number;
  minStockAlert: number;    // Threshold for low-stock warning (default: 3)
  warrantyMonths?: number;
  condition: ProductCondition;
  status: ProductStatus;
  isFeatured?: boolean;
  
  images: string[];
  description: {
    fr: string;
    ar: string;
  };

  // Hardware Specs (for physical PCs/parts)
  processor?: string;
  ram?: string;
  storage?: string;
  gpu?: string;
  screenSize?: string;

  // Type-specific extensions
  // Subcategory id (from the category's list) for categories other than software and bags.
  subcategory?: string;
  // Discontinued products are hidden from listings and search but keep their URL.
  discontinued?: boolean;
  discontinuedAt?: string;
  discontinuedBy?: string;
  /** Manually marked unavailable by staff, independent of stock and of discontinuing it. */
  unavailable?: boolean;
  availabilityChangedAt?: string;
  availabilityChangedBy?: string;
  isDigital?: boolean;
  digitalDetails?: DigitalProductDetails;
  bagDetails?: BagDetails;

  // Manual Upsell / Frequently Bought Together overrides (falls back to auto when empty/omitted)
  recommendedAccessoryIds?: string[];

  createdAt: string;
  updatedAt?: string;
}

// ==========================================
// 69 ALGERIAN WILAYAS & COMMUNES
// ==========================================
export interface Commune {
  id: string;
  nameFr: string;
  nameAr: string;
  postalCode?: string;
}

export interface Wilaya {
  /** Revision counter kept by the server; sent back with a change so that a stale one is refused. */
  rev?: number;
  code: number;
  nameFr: string;
  nameAr: string;
  communes: Commune[];
  isActive: boolean;
}

// ==========================================
// DELIVERY COMPANIES & SHIPPING
// ==========================================
export type DeliveryMethod = 'home' | 'stopdesk';

export interface WilayaDeliveryPrice {
  wilayaCode: number;
  homePriceDZD: number;
  stopDeskPriceDZD: number;
  isSupported: boolean;
}

export interface DeliveryCompany {
  /** Revision counter kept by the server; sent back with a change so that a stale one is refused. */
  rev?: number;
  id: string;
  name: string;
  logoUrl?: string;
  phone: string;
  website?: string;
  isActive: boolean;
  priority: number; // 1 = highest
  trackingUrlTemplate?: string; // e.g. "https://yalidine.com/app/tracking/?tracking={TRACKING}"
  supportsHomeDelivery: boolean;
  supportsStopDesk: boolean;
  wilayaPricing: Record<number, { homePriceDZD: number; stopDeskPriceDZD: number; isSupported: boolean }>;
}

// ==========================================
// CART & ORDER ENTITIES
// ==========================================
export interface CartItem {
  product: Product;
  quantity: number;
}

export type PaymentMethod = 'cod' | 'whatsapp';

export type OrderStatus = 
  | 'new'              // Commande reçue / طلب جديد
  | 'confirmed'        // Confirmée / مؤكدة
  | 'preparing'        // En préparation / قيد التجهيز
  | 'ready_shipping'   // Prête pour expédition / جاهزة للشحن
  | 'shipped'          // Expédiée / تم الشحن
  | 'out_for_delivery' // En cours de livraison / قيد التوصيل
  | 'delivered'        // Livrée / تم التسليم
  | 'cancelled'        // Annulée / ملغاة
  | 'returned';        // Retournée / مسترجعة

export interface OrderItem {
  productId: string;
  sku: string;
  barcode?: string;
  name: string;
  priceDZD: number;
  purchasePriceDZD: number; // Historical purchase cost snapshot
  quantity: number;
  image: string;
  isDigital?: boolean;
  assignedLicenseKey?: string;
}

export interface Order {
  id: string; // Reference TL-XXXX
  bonDeLivraisonRef?: string; // BL-2026-XXXX
  customerName: string;
  customerPhone: string;
  wilaya: {
    code: number;
    nameFr: string;
    nameAr: string;
  };
  commune: {
    nameFr: string;
    nameAr: string;
  };
  address: string;
  
  // Shipping details
  deliveryCompanyId: string;
  deliveryCompanyName: string;
  deliveryMethod: DeliveryMethod;
  shippingTrackingNumber?: string;
  
  items: OrderItem[];
  subtotalDZD: number;
  deliveryFeeDZD: number;
  discountDZD?: number;
  totalDZD: number;
  totalPurchaseCostDZD: number; // Sum of purchase prices (for net profit)
  netProfitDZD: number;         // Total selling - Total purchase - discounts
  
  paymentMethod: PaymentMethod;
  paymentStatus: 'pending' | 'paid' | 'refunded';
  status: OrderStatus;
  statusHistory: Array<{
    status: OrderStatus;
    changedAt: string;
    changedBy: string; // Employee name or system
    note?: string;
  }>;
  
  notes?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface RecycleBinEntry {
  order: Order;
  deletedAt: string;
  deletedBy: string;
  purgeAfter: string; // permanently deleted automatically after this date (20 days)
}

// ==========================================
// INVENTORY MANAGEMENT & MOVEMENTS
// ==========================================
export type StockMovementType = 'in_restock' | 'out_sale' | 'return_customer' | 'adjustment' | 'damaged';

export interface InventoryMovement {
  id: string;
  productId: string;
  productName: string;
  sku: string;
  type: StockMovementType;
  quantityChange: number; // positive or negative
  previousStock: number;
  newStock: number;
  orderId?: string;
  reason: string;
  performedBy: string;
  createdAt: string;
}

// ==========================================
// EMPLOYEE MANAGEMENT & RBAC
// ==========================================
export type EmployeeRole = 
  | 'SUPER_ADMIN'      // Full system access
  | 'MANAGER'          // Store operations, orders, customers
  | 'PRODUCT_MANAGER'  // Products, categories, software, inventory
  | 'SALES_AGENT'      // Orders and customer contact
  | 'ACCOUNTANT'       // Financial reports, costs, profits
  | 'DELIVERY_MANAGER' // Delivery companies, shipping
  | 'CASHIER';         // Payments & receipts issuance

export type EmployeePermission = 
  | 'manage_products'
  | 'view_costs_profits'
  | 'manage_orders'
  | 'manage_delivery'
  | 'manage_employees'
  | 'view_analytics'
  | 'manage_inventory'
  | 'manage_backups'
  | 'manage_settings'
  | 'view_documents'
  | 'issue_bl'
  | 'issue_proforma'
  | 'issue_facture'
  | 'issue_receipt'
  | 'cancel_documents'
  | 'manage_document_settings'
  | 'manage_customers'
  | 'view_finance'
  | 'record_expenses'
  | 'record_salaries';

export interface Employee {
  id: string;
  name: string;
  email: string;
  role: EmployeeRole;
  isActive: boolean;
  passcode?: string; // Write-only input when creating or rotating a passcode; never persisted client-side
  customPermissions: EmployeePermission[];
  createdAt: string;
  lastLoginAt?: string;
}

// ==========================================
// EMPLOYEE ACTIVITY LOG
// ==========================================
export type ActivityAction = 
  | 'LOGIN' 
  | 'LOGOUT' 
  | 'PRODUCT_CREATE' 
  | 'PRODUCT_UPDATE' 
  | 'PRODUCT_DELETE' 
  | 'PRICE_CHANGE' 
  | 'STOCK_CHANGE' 
  | 'ORDER_STATUS_UPDATE' 
  | 'ORDER_DELETE'
  | 'PRODUCT_DISCONTINUE'
  | 'PRODUCT_REACTIVATE'
  | 'ORDER_RESTORE'
  | 'DELIVERY_COMPANY_UPDATE' 
  | 'EMPLOYEE_UPDATE' 
  | 'THEME_CHANGE' 
  | 'BACKUP_CREATE' 
  | 'BACKUP_RESTORE' 
  | 'FINANCIAL_EXPORT'
  | 'DOCUMENT_CREATE'
  | 'DOCUMENT_UPDATE'
  | 'DOCUMENT_ISSUE'
  | 'DOCUMENT_CANCEL'
  | 'DOCUMENT_CONVERT'
  | 'DOCUMENT_SETTINGS_UPDATE'
  | 'CUSTOMER_CREATE'
  | 'CUSTOMER_UPDATE'
  | 'CUSTOMER_DELETE';

export interface ActivityLogEntry {
  id: string;
  employeeName: string;
  employeeRole: EmployeeRole;
  action: ActivityAction;
  targetRecord?: string;
  details: string;
  timestamp: string;
}

// ==========================================
// STORE SETTINGS & BACKUPS
// ==========================================
export interface StoreSettings {
  storeName: string;
  flatDeliveryFeeDZD: number;
  whatsappNumber: string;
  contactPhone: string;
  contactEmail: string;
  storeAddress: string;
  taxNumberNIF?: string;
  tradeRegisterRC?: string;
  socialLinks: {
    facebook: string;
    instagram: string;
    tiktok: string;
    youtube: string;
    linkedin: string;
    whatsapp: string;
  };
  themeSettings: ThemeSettings;
  autoBackupEnabled: boolean;
  backupFrequencyDays: number;
  lastBackupDate?: string;
}

export type BackupEncryption = 'on' | 'off' | 'invalid';
export type RestoreMode = 'missing' | 'overwrite';

/** A backup kept by the server; its content is never sent unless it is downloaded. */
export interface ServerBackup {
  id: string;
  createdAt: string;
  kind: 'auto' | 'manual' | 'pre-restore';
  encrypted: boolean;
  consistent: boolean;
  createdBy?: string;
  keys: Record<string, { count: number }>;
}

export interface RestoreResult {
  mode: RestoreMode;
  dryRun: boolean;
  report: Record<string, { added: number; overwritten: number; unchanged: number }>;
  safetyBackupId?: string | null;
}

// ==========================================
// CUSTOMERS / B2B CLIENTS DATABASE
// ==========================================
export type CustomerClientType = 'shop' | 'company' | 'institution';

export interface CustomerRecord {
  /** Revision counter kept by the server; sent back with a change so that a stale one is refused. */
  rev?: number;
  id: string;
  companyName: string;      // اسم المحل أو الشركة
  contactPerson: string;    // اسم المسؤول أو جهة الاتصال
  clientType: CustomerClientType; // محل تجاري / شركة / مؤسسة
  phone: string;            // رقم الهاتف
  email?: string;           // البريد الإلكتروني (اختياري)
  wilayaCode: number;       // رقم الولاية (1-69)
  wilayaNameFr: string;
  wilayaNameAr: string;
  address: string;          // العنوان بالتفصيل
  nif?: string;             // الرقم الجبائي (اختياري)
  rc?: string;              // السجل التجاري (اختياري)
  notes?: string;           // ملاحظات إضافية
  createdAt: string;        // تاريخ الإضافة
  updatedAt?: string;
}

// ==========================================
// COMMERCIAL DOCUMENTS MODULE (BL, PROFORMA, FACTURE, RECU)
// ==========================================
export type CommercialDocType = 'bl' | 'proforma' | 'facture' | 'receipt';

export type CommercialDocStatus =
  | 'draft'
  | 'issued'
  | 'partial'
  | 'paid'
  | 'cancelled'
  | 'prepared'
  | 'delivered'
  | 'returned';

export type ReceiptPaymentMethod =
  | 'cash'
  | 'cheque'
  | 'bank_transfer'
  | 'ccp_baridimob'
  | 'other';

export interface CommercialDocumentLine {
  id: string;
  productId?: string;
  sku?: string;
  productName: string;
  description?: string;
  quantity: number;
  unitPriceDZD: number;
  discountDZD: number;
  lineTotalDZD: number;
}

export interface CommercialDocumentCustomer {
  name: string;
  phone: string;
  address: string;
  wilayaCode?: number;
  wilayaNameFr?: string;
  wilayaNameAr?: string;
  communeNameFr?: string;
  communeNameAr?: string;
  nif?: string;
  rc?: string;
  nis?: string;
  ai?: string;
}

export interface ReceiptPaymentDetails {
  chequeNumber?: string;
  bankName?: string;
  transferRef?: string;
  ccpAccount?: string;
  otherLabel?: string;
}

export interface CommercialDocument {
  /** Revision counter kept by the server; sent back with a change so that a stale one is refused. */
  rev?: number;
  id: string;
  type: CommercialDocType;
  number: string; // e.g. BL-2026-0001, PRO-2026-0001, FAC-2026-0001, REC-2026-0001
  year: number;
  sequenceNumber: number;
  date: string; // ISO YYYY-MM-DD
  status: CommercialDocStatus;

  // Traceability & Conversion links
  orderId?: string;
  sourceDocumentId?: string;
  sourceDocumentNumber?: string;
  linkedFactureId?: string;
  linkedFactureNumber?: string;

  customer: CommercialDocumentCustomer;
  lines: CommercialDocumentLine[];

  // Monetary totals (DZD)
  subtotalDZD: number;      // Sum of (qty * unitPrice) before discounts
  discountTotalDZD: number; // Line discounts + any global discount
  netHtDZD: number;         // subtotal - discountTotal
  tvaRate: number;          // Percentage (e.g. 0 or 19)
  tvaAmountDZD: number;
  applyTimbre?: boolean;
  timbreRatePercent?: number;
  timbreAmountDZD: number;
  deliveryFeeDZD: number;
  totalDZD: number;

  notes?: string;

  // BL-specific fields
  blShowPrices?: boolean;
  deliveryCompanyId?: string;
  deliveryCompanyName?: string;
  deliveryMethod?: DeliveryMethod;
  trackingNumber?: string;

  // Proforma-specific fields
  validityDate?: string;

  // Facture-specific fields
  paymentTerms?: string;
  amountPaidDZD?: number;
  remainingAmountDZD?: number;

  // Receipt-specific fields
  paymentMethod?: ReceiptPaymentMethod;
  paymentMethodDetails?: ReceiptPaymentDetails;
  paymentAmountDZD?: number;

  // Audit metadata
  createdBy: string;
  createdByEmployeeId?: string;
  createdAt: string;
  updatedAt?: string;
  issuedAt?: string;
  cancelledAt?: string;
  cancelReason?: string;
}

export interface DocumentCompanySettings {
  /** Revision counter kept by the server; sent back with a change so that a stale one is refused. */
  rev?: number;
  companyName: string;
  logoDataUrl?: string;
  address: string;
  phone: string;
  email: string;
  rc: string;
  nif: string;
  nis: string;
  ai: string;
  bankName: string;
  rib: string;
  defaultTvaRate: number;
  enableTimbre: boolean;
  timbreRatePercent: number;
  timbreMinDZD: number;
  timbreMaxDZD: number;
  customFooterText: string;
  bankDetailsText: string;
  generalTerms: string;
  prefixes: Record<CommercialDocType, string>;
  counters: Record<string, number>; // e.g. { "bl_2026": 1, "proforma_2026": 1 }
}
