import type {
  DeliveryCompany,
  Language,
  Product,
  ProductCategory,
  StoreSettings,
} from '../types';
import { getEffectiveSiteConfig } from '../config/siteConfig';
import { getCategoryLabel } from './productRecommendations';
import { buildProductSlug } from './productRouting';
import { brandLabel } from './productClaims';
import { isOrderable } from './stockAvailability';

export const SITE_ORIGIN = 'https://www.toplaptop.store';

const INDEXABLE_ROBOTS = 'index,follow,max-image-preview:large,max-snippet:-1,max-video-preview:-1';

const DEFAULT_TITLES: Record<Language, (brand: string) => string> = {
  fr: (brand) => `${brand} | Ordinateurs Portables, Composants & Accessoires en Algérie`,
  ar: (brand) => `${brand} | أجهزة الكمبيوتر المحمولة، المكونات والملحقات في الجزائر`,
};

const DEFAULT_DESCRIPTIONS: Record<Language, (brand: string) => string> = {
  fr: (brand) =>
    `Catalogue d'ordinateurs portables, PC de bureau, composants, imprimantes, logiciels et accessoires informatiques chez ${brand} en Algérie.`,
  ar: (brand) =>
    `كتالوج أجهزة الكمبيوتر المحمولة والمكتبية ومكونات الحاسوب والطابعات والبرامج والملحقات التقنية لدى ${brand} في الجزائر.`,
};

const CATEGORY_SEO_COPY: Record<
  ProductCategory,
  {
    titleFr: string;
    titleAr: string;
    descFr: string;
    descAr: string;
  }
> = {
  gaming: {
    titleFr: 'PC Portables Gaming & e-Sport',
    titleAr: 'حواسيب الألعاب المحمولة Gaming',
    descFr:
      'Consultez les ordinateurs portables gaming et configurations dédiées au jeu disponibles dans le catalogue.',
    descAr:
      'تصفح أجهزة الكمبيوتر المحمولة المخصصة للألعاب المتوفرة في الكتالوج مع المواصفات والأسعار.',
  },
  professional: {
    titleFr: 'PC Portables Créateurs & Stations de Travail',
    titleAr: 'حواسيب محمولة لصناع المحتوى والعمل الاحترافي',
    descFr:
      'Découvrez les ordinateurs portables et stations de travail destinés à la création, au montage et aux usages professionnels.',
    descAr:
      'استعرض الحواسيب المحمولة ومحطات العمل الموجهة للتصميم والمونتاج والاستخدام المهني.',
  },
  business: {
    titleFr: 'PC Portables Bureautique & Entreprise',
    titleAr: 'حواسيب الأعمال والمكاتب المحمولة',
    descFr:
      'Parcourez les ordinateurs portables conçus pour la bureautique, les études et le travail en entreprise.',
    descAr:
      'تصفح الحواسيب المحمولة المخصصة للأعمال المكتبية والدراسة والشركات المتوفرة في المتجر.',
  },
  laptops: {
    titleFr: 'Ordinateurs Portables',
    titleAr: 'أجهزة الكمبيوتر المحمولة',
    descFr:
      'Catalogue des ordinateurs portables disponibles avec fiches techniques détaillées, états et tarifs en DZD.',
    descAr:
      'قائمة الحواسيب المحمولة المتوفرة في المتجر مع البطاقات التقنية وحالة الجهاز والأسعار بالدينار.',
  },
  desktops: {
    titleFr: 'PC de Bureau & Unités Centrales',
    titleAr: 'أجهزة الكمبيوتر المكتبية والوحدات المركزية',
    descFr:
      'Découvrez les ordinateurs de bureau et unités centrales disponibles pour le travail ou la maison.',
    descAr:
      'اكتشف أجهزة الحاسوب المكتبية والوحدات المركزية المتوفرة للمكاتب والاستخدام المنزلي.',
  },
  accessories: {
    titleFr: 'Accessoires & Périphériques Informatiques',
    titleAr: 'ملحقات وإكسسوارات الكمبيوتر',
    descFr:
      'Consultez les accessoires informatiques et périphériques PC disponibles en catalogue.',
    descAr:
      'تصفح إكسسوارات الحاسوب والملحقات الطرفية المتوفرة حالياً في الكتالوج.',
  },
  components: {
    titleFr: 'Composants PC, Mémoire RAM & Stockage SSD',
    titleAr: 'مكونات الحاسوب، الذاكرة وأقراص التخزين',
    descFr:
      'Retrouvez les composants informatiques, mémoires vives et solutions de stockage disponibles.',
    descAr:
      'اعثر على قطع ومكونات الحاسوب وذواكر الوصول العشوائي ووحدات التخزين المتوفرة.',
  },
  printers: {
    titleFr: 'Imprimantes & Scanners',
    titleAr: 'الطابعات والماسحات الضوئية',
    descFr:
      'Parcourez les imprimantes, appareils multifonctions et équipements d’impression du catalogue.',
    descAr:
      'استعرض الطابعات والأجهزة متعددة الوظائف والماسحات الضوئية المتاحة في المتجر.',
  },
  software_digital: {
    titleFr: 'Logiciels & Produits Numériques',
    titleAr: 'البرامج والمنتجات الرقمية',
    descFr:
      'Consultez les logiciels professionnels, systèmes d’exploitation et outils numériques proposés au catalogue.',
    descAr:
      'اطلع على البرامج وأنظمة التشغيل والأدوات الرقمية المعروضة في الكتالوج.',
  },
  laptop_bags_cases: {
    titleFr: 'Sacs à Dos, Sacoches & Housses pour PC Portable',
    titleAr: 'حقائب الظهر وحقائب اليد وأغلفة الحواسيب المحمولة',
    descFr:
      'Découvrez les sacs à dos, sacoches et housses de transport pour ordinateurs portables de différentes tailles.',
    descAr:
      'تصفح حقائب الظهر وحقائب الكتف وأغلفة الحماية المخصصة للحواسيب المحمولة بمختلف المقاسات.',
  },
};

function upsertMeta(attribute: 'name' | 'property', key: string, content: string): void {
  let element = document.head.querySelector<HTMLMetaElement>(`meta[${attribute}="${key}"]`);
  if (!element) {
    element = document.createElement('meta');
    element.setAttribute(attribute, key);
    document.head.appendChild(element);
  }
  if (element.content !== content) {
    element.content = content;
  }
}

function removeMeta(attribute: 'name' | 'property', key: string): void {
  const element = document.head.querySelector<HTMLMetaElement>(`meta[${attribute}="${key}"]`);
  element?.remove();
}

function upsertCanonical(url: string): void {
  let element = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!element) {
    element = document.createElement('link');
    element.rel = 'canonical';
    document.head.appendChild(element);
  }
  if (element.href !== url) {
    element.href = url;
  }
}

function upsertJsonLd(id: string, value: Record<string, unknown> | null): void {
  const existing = document.getElementById(id);
  if (!value) {
    existing?.remove();
    return;
  }
  const serialized = JSON.stringify(value);
  const script = existing instanceof HTMLScriptElement ? existing : document.createElement('script');
  script.id = id;
  script.type = 'application/ld+json';
  if (script.textContent !== serialized) {
    script.textContent = serialized;
  }
  if (!existing) document.head.appendChild(script);
}

function absoluteUrl(path: string): string {
  return new URL(path, SITE_ORIGIN).toString();
}

/**
 * Image addresses Google and social networks can open. Photos uploaded in the
 * admin panel are stored inside the product itself, so they get a real address
 * served by the store: /product-image/<product id>/<photo number>.
 */
function resolvePublicImageUrls(images?: string[], productId?: string): string[] {
  if (!Array.isArray(images)) return [];
  const urls: string[] = [];
  images.forEach((img, index) => {
    if (typeof img !== 'string' || img.trim().length === 0) return;
    if (img.startsWith('data:')) {
      if (productId && /^data:image\/(webp|jpeg|jpg|png|gif|avif);base64,/i.test(img)) {
        urls.push(absoluteUrl(`/product-image/${encodeURIComponent(productId)}/${index}`));
      }
      return;
    }
    urls.push(img.startsWith('http://') || img.startsWith('https://') ? img : absoluteUrl(img));
  });
  return urls;
}

function truncateClean(text: string, maxLen = 165): string {
  const cleaned = text.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  if (cleaned.length <= maxLen) return cleaned;
  const sliced = cleaned.slice(0, maxLen - 1);
  const lastSpace = sliced.lastIndexOf(' ');
  return `${(lastSpace > 90 ? sliced.slice(0, lastSpace) : sliced).trim()}…`;
}

function buildUniqueProductDescription(product: Product, language: Language, brandName: string): string {
  const isAr = language === 'ar';
  const rawDesc =
    (isAr
      ? product.description?.ar || product.description?.fr
      : product.description?.fr || product.description?.ar) || '';
  const priceText = `${Number(product.priceDZD).toLocaleString('fr-DZ')} ${isAr ? 'دج' : 'DZD'}`;

  const realSpecs: string[] = [];
  if (product.isDigital && product.digitalDetails) {
    if (product.digitalDetails.licenseType) realSpecs.push(product.digitalDetails.licenseType);
    if (product.digitalDetails.duration) realSpecs.push(product.digitalDetails.duration);
  } else if (product.category === 'laptop_bags_cases' && product.bagDetails) {
    if (product.bagDetails.compatibleSizes?.length) {
      realSpecs.push(product.bagDetails.compatibleSizes.join('/'));
    }
    if (product.bagDetails.material) realSpecs.push(product.bagDetails.material);
  } else {
    if (product.processor) realSpecs.push(product.processor);
    if (product.ram) realSpecs.push(product.ram);
    if (product.storage) realSpecs.push(product.storage);
    if (product.gpu) realSpecs.push(product.gpu);
  }

  const specsSummary = realSpecs.filter(Boolean).slice(0, 3).join(' • ');
  const trimmedDesc = rawDesc.trim();
  const hasDistinctDescription =
    Boolean(trimmedDesc) && trimmedDesc.toLowerCase() !== product.name.trim().toLowerCase();

  if (isAr) {
    const parts = [
      `${product.name}${specsSummary ? ` (${specsSummary})` : ''}`,
      `${priceText} لدى ${brandName}`,
    ];
    if (hasDistinctDescription) {
      parts.push(trimmedDesc);
    }
    return truncateClean(parts.join(' — '), 165);
  }

  const parts = [
    `${product.name}${specsSummary ? ` (${specsSummary})` : ''}`,
    `${priceText} chez ${brandName}`,
  ];
  if (hasDistinctDescription) {
    parts.push(trimmedDesc);
  }
  return truncateClean(parts.join(' — '), 165);
}

function buildUniqueProductTitle(product: Product, language: Language, brandName: string): string {
  const shortSpec =
    product.processor ||
    product.digitalDetails?.licenseType ||
    (product.bagDetails?.compatibleSizes?.length ? product.bagDetails.compatibleSizes.join('/') : '');
  const includeSpec =
    Boolean(shortSpec) &&
    !product.name.toLowerCase().includes(shortSpec.toLowerCase()) &&
    product.name.length + shortSpec.length < 52;

  const suffix = language === 'ar' ? `${brandName} الجزائر` : brandName;
  return includeSpec
    ? `${product.name} (${shortSpec}) | ${suffix}`
    : `${product.name} | ${suffix}`;
}

/**
 * Every product that can be ordered is offered as available, whatever its stock
 * count, because zero stock never blocks an order (see isOrderable). Only a
 * discontinued product is reported as no longer sold.
 */
export function toSchemaAvailability(product: Pick<Product, 'stock' | 'status' | 'discontinued'>): string {
  if (!isOrderable(product)) return 'https://schema.org/Discontinued';
  if (product.status === 'preorder') return 'https://schema.org/PreOrder';
  return 'https://schema.org/InStock';
}

export function toOpenGraphAvailability(product: Pick<Product, 'stock' | 'status' | 'discontinued'>): string {
  if (!isOrderable(product)) return 'out of stock';
  if (product.status === 'preorder') return 'preorder';
  return 'in stock';
}

const DEFAULT_HOME_DELIVERY_FEE_DZD = 800;

/**
 * Builds the defective/damaged-only 48-hour MerchantReturnPolicy matching store terms.
 */
function buildMerchantReturnPolicy(): Record<string, unknown> {
  return {
    '@type': 'MerchantReturnPolicy',
    applicableCountry: 'DZ',
    returnPolicyCategory: 'https://schema.org/MerchantReturnFiniteReturnWindow',
    merchantReturnDays: 2,
    itemCondition: 'https://schema.org/DamagedCondition',
    returnMethod: ['https://schema.org/ReturnByMail', 'https://schema.org/ReturnInStore'],
    returnFees: 'https://schema.org/FreeReturn',
  };
}

/**
 * Formats a MonetaryAmount node using exact min/max bounds when rates vary across wilayas.
 */
function buildMonetaryAmountRange(prices: number[], fallbackValue: number): Record<string, unknown> {
  if (prices.length === 0) {
    return {
      '@type': 'MonetaryAmount',
      value: fallbackValue,
      currency: 'DZD',
    };
  }
  const minValue = Math.min(...prices);
  const maxValue = Math.max(...prices);
  if (minValue === maxValue) {
    return {
      '@type': 'MonetaryAmount',
      value: minValue,
      currency: 'DZD',
    };
  }
  return {
    '@type': 'MonetaryAmount',
    minValue,
    maxValue,
    currency: 'DZD',
  };
}

/**
 * Collects supported positive shipping prices in DZD for an active delivery mode across Algeria.
 */
function collectActiveDeliveryPrices(
  deliveryCompanies: DeliveryCompany[] | undefined,
  method: 'home' | 'stopdesk'
): number[] {
  if (!Array.isArray(deliveryCompanies) || deliveryCompanies.length === 0) return [];
  const prices: number[] = [];
  for (const company of deliveryCompanies) {
    if (!company.isActive) continue;
    const supportsMethod =
      method === 'home' ? company.supportsHomeDelivery : company.supportsStopDesk;
    if (!supportsMethod || !company.wilayaPricing) continue;
    for (const pricing of Object.values(company.wilayaPricing)) {
      if (!pricing?.isSupported) continue;
      const fee = method === 'home' ? pricing.homePriceDZD : pricing.stopDeskPriceDZD;
      if (Number.isFinite(fee) && fee > 0) {
        prices.push(fee);
      }
    }
  }
  return prices;
}

/**
 * Days before an order is handed to the carrier, read by Google as
 * offers.shippingDetails.deliveryTime.handlingTime. Orders leave the same day,
 * so handling plus transit (1 to 3 days) stays within the promised 12 to 72 hours.
 */
export const PHYSICAL_HANDLING_DAYS = { min: 0, max: 0 } as const;
export const DIGITAL_HANDLING_DAYS = { min: 0, max: 0 } as const;

export function buildShippingEntry(
  shippingLabel: string,
  shippingRate: Record<string, unknown>,
  transitMinDays: number,
  transitMaxDays: number,
  handlingDays: { min: number; max: number } = PHYSICAL_HANDLING_DAYS
): Record<string, unknown> {
  return {
    '@type': 'OfferShippingDetails',
    shippingLabel,
    shippingRate,
    shippingDestination: {
      '@type': 'DefinedRegion',
      addressCountry: 'DZ',
    },
    deliveryTime: {
      '@type': 'ShippingDeliveryTime',
      handlingTime: {
        '@type': 'QuantitativeValue',
        minValue: handlingDays.min,
        maxValue: handlingDays.max,
        unitCode: 'DAY',
      },
      transitTime: {
        '@type': 'QuantitativeValue',
        minValue: transitMinDays,
        maxValue: transitMaxDays,
        unitCode: 'DAY',
      },
    },
  };
}

/**
 * Builds OfferShippingDetails strictly from digital delivery UI or live DZ checkout carrier rates.
 */
function buildOfferShippingDetails(
  product: Product,
  deliveryCompanies?: DeliveryCompany[],
  settings?: Partial<StoreSettings> | null
): Record<string, unknown>[] {
  if (product.isDigital) {
    return [
      buildShippingEntry(
        'Livraison numérique (Email / WhatsApp)',
        buildMonetaryAmountRange([], 0),
        0,
        0,
        DIGITAL_HANDLING_DAYS
      ),
    ];
  }

  const configuredFlatFee = Number(settings?.flatDeliveryFeeDZD);
  const fallbackHomeFee =
    Number.isFinite(configuredFlatFee) && configuredFlatFee > 0
      ? configuredFlatFee
      : DEFAULT_HOME_DELIVERY_FEE_DZD;

  const homePrices = collectActiveDeliveryPrices(deliveryCompanies, 'home');
  const details: Record<string, unknown>[] = [
    buildShippingEntry(
      'Livraison à domicile',
      buildMonetaryAmountRange(homePrices, fallbackHomeFee),
      1,
      3
    ),
  ];

  const deskPrices = collectActiveDeliveryPrices(deliveryCompanies, 'stopdesk');
  if (deskPrices.length > 0) {
    details.push(
      buildShippingEntry(
        'Point Relais (Stop Desk)',
        buildMonetaryAmountRange(deskPrices, deskPrices[0]),
        1,
        3
      )
    );
  }

  return details;
}

export interface SeoInput {
  product: Product | null;
  allProducts: Product[];
  category: ProductCategory | null;
  categoryLabel: string;
  language: Language;
  settings?: Partial<StoreSettings> | null;
  deliveryCompanies?: DeliveryCompany[];
  /** A plain text page (returns, terms, privacy). */
  page?: { title: string; description: string; path: string; noindex: boolean } | null;
  isNotFound?: boolean;
  isAdminView?: boolean;
  isPrivateOverlay?: boolean;
}

export interface SeoMetaTag {
  attribute: 'name' | 'property';
  key: string;
  /** null removes the tag. */
  content: string | null;
}

export interface SeoHead {
  title: string;
  lang: 'ar' | 'fr';
  dir: 'rtl' | 'ltr';
  canonical: string;
  metas: SeoMetaTag[];
  jsonLd: Record<string, unknown> | null;
}

/**
 * Works out every head tag of a page without touching the document, so the
 * browser and the server (netlify/functions/product-page.mts) give the same tags.
 */
export function buildSeoHead(input: SeoInput): SeoHead {
  const {
    product,
    allProducts,
    category,
    categoryLabel,
    language,
    settings,
    deliveryCompanies,
    page = null,
    isNotFound = false,
    isAdminView = false,
    isPrivateOverlay = false,
  } = input;

  const siteConfig = getEffectiveSiteConfig(settings);
  const brandName = siteConfig.storeName?.trim() || 'TOP LAPTOP';
  const isArabic = language === 'ar';
  const locale = isArabic ? 'ar_DZ' : 'fr_DZ';
  const alternateLocale = isArabic ? 'fr_DZ' : 'ar_DZ';

  const defaultLogoUrl = absoluteUrl('/brand-logo.png');
  let title = DEFAULT_TITLES[language](brandName);
  let description = DEFAULT_DESCRIPTIONS[language](brandName);
  let path = '/';
  let ogImage = defaultLogoUrl;
  let ogImageAlt = brandName;
  let pageType: 'website' | 'product' = 'website';

  const storeId = `${SITE_ORIGIN}/#store`;
  const websiteId = `${SITE_ORIGIN}/#website`;

  const sameAsLinks = [
    siteConfig.facebook,
    siteConfig.instagram,
    siteConfig.tiktok,
    siteConfig.youtube,
    siteConfig.linkedin,
  ].filter((url): url is string => Boolean(url && /^https?:\/\//i.test(url)));

  const storeSchemaNode: Record<string, unknown> = {
    '@type': 'OnlineStore',
    '@id': storeId,
    name: brandName,
    url: `${SITE_ORIGIN}/`,
    logo: defaultLogoUrl,
    image: defaultLogoUrl,
    description: DEFAULT_DESCRIPTIONS[language](brandName),
    currenciesAccepted: 'DZD',
    areaServed: {
      '@type': 'Country',
      name: 'Algeria',
    },
    ...(siteConfig.phone ? { telephone: siteConfig.phone } : {}),
    ...(siteConfig.email ? { email: siteConfig.email } : {}),
    ...(siteConfig.address
      ? {
          address: {
            '@type': 'PostalAddress',
            streetAddress: siteConfig.address,
            addressCountry: 'DZ',
          },
        }
      : {}),
    ...(sameAsLinks.length > 0 ? { sameAs: sameAsLinks } : {}),
  };

  const graphNodes: Record<string, unknown>[] = [storeSchemaNode];
  const metas: SeoMetaTag[] = [];
  const setMeta = (attribute: 'name' | 'property', key: string, content: string | null) => {
    metas.push({ attribute, key, content });
  };

  if (product) {
    const slug = buildProductSlug(product, allProducts);
    path = `/product/${slug}`;
    title = buildUniqueProductTitle(product, language, brandName);
    description = buildUniqueProductDescription(product, language, brandName);
    const productPublicImages = resolvePublicImageUrls(product.images, product.id);
    ogImage = productPublicImages[0] || defaultLogoUrl;
    ogImageAlt = product.name;
    pageType = 'product';

    const brand = brandLabel(product);
    const canonicalUrl = absoluteUrl(path);
    const prodCatLabel = getCategoryLabel(product.category, language);

    const productNode: Record<string, unknown> = {
      '@type': 'Product',
      '@id': `${canonicalUrl}#product`,
      name: product.name,
      description,
      sku: product.sku || product.id,
      mpn: product.sku || product.id,
      ...(product.barcode && isValidGtin13(product.barcode.trim())
        ? { gtin13: product.barcode.trim() }
        : {}),
      ...(productPublicImages.length > 0 ? { image: productPublicImages } : {}),
      ...(brand ? { brand: { '@type': 'Brand', name: brand } } : {}),
      category: prodCatLabel,
      itemCondition:
        product.condition === 'new'
          ? 'https://schema.org/NewCondition'
          : 'https://schema.org/UsedCondition',
      offers: {
        '@type': 'Offer',
        url: canonicalUrl,
        priceCurrency: 'DZD',
        price: Number(product.priceDZD),
        availability: toSchemaAvailability(product),
        itemCondition:
          product.condition === 'new'
            ? 'https://schema.org/NewCondition'
            : 'https://schema.org/UsedCondition',
        seller: { '@id': storeId },
        hasMerchantReturnPolicy: buildMerchantReturnPolicy(),
        shippingDetails: buildOfferShippingDetails(product, deliveryCompanies, settings),
      },
    };

    graphNodes.push(productNode);
    graphNodes.push({
      '@type': 'BreadcrumbList',
      itemListElement: [
        {
          '@type': 'ListItem',
          position: 1,
          name: brandName,
          item: absoluteUrl('/'),
        },
        {
          '@type': 'ListItem',
          position: 2,
          name: prodCatLabel,
          item: absoluteUrl(`/category/${encodeURIComponent(product.category)}`),
        },
        {
          '@type': 'ListItem',
          position: 3,
          name: product.name,
          item: canonicalUrl,
        },
      ],
    });

    setMeta('property', 'product:price:amount', String(Number(product.priceDZD)));
    setMeta('property', 'product:price:currency', 'DZD');
    setMeta(
      'property',
      'product:availability',
      toOpenGraphAvailability(product)
    );
    setMeta('property', 'product:condition', product.condition === 'new' ? 'new' : 'used');
    setMeta('property', 'product:brand', brand);
  } else {
    setMeta('property', 'product:price:amount', null);
    setMeta('property', 'product:price:currency', null);
    setMeta('property', 'product:availability', null);
    setMeta('property', 'product:condition', null);
    setMeta('property', 'product:brand', null);

    if (isNotFound) {
      title = isArabic
        ? `الصفحة أو المنتج غير موجود | ${brandName}`
        : `Page ou produit introuvable | ${brandName}`;
      description = DEFAULT_DESCRIPTIONS[language](brandName);
      path = '/';
    } else if (category) {
      path = `/category/${encodeURIComponent(category)}`;
      const copy = CATEGORY_SEO_COPY[category];
      const catProducts = allProducts.filter((p) => p.category === category);
      const countNoteFr =
        catProducts.length > 0 ? ` (${catProducts.length} produit(s) au catalogue)` : '';
      const countNoteAr =
        catProducts.length > 0 ? ` (${catProducts.length} منتج في الكتالوج)` : '';

      title = isArabic
        ? `${copy?.titleAr || categoryLabel} | ${brandName}`
        : `${copy?.titleFr || categoryLabel} | ${brandName}`;
      description = truncateClean(
        isArabic
          ? `${copy?.descAr || categoryLabel}${countNoteAr}`
          : `${copy?.descFr || categoryLabel}${countNoteFr}`,
        165
      );

      const firstCatImg = resolvePublicImageUrls(catProducts[0]?.images, catProducts[0]?.id)[0];
      if (firstCatImg) {
        ogImage = firstCatImg;
        ogImageAlt = categoryLabel;
      }

      const catCanonical = absoluteUrl(path);
      graphNodes.push({
        '@type': 'CollectionPage',
        '@id': `${catCanonical}#collection`,
        name: title,
        description,
        url: catCanonical,
        inLanguage: isArabic ? 'ar-DZ' : 'fr-DZ',
        isPartOf: { '@id': websiteId },
        ...(catProducts.length > 0
          ? {
              mainEntity: {
                '@type': 'ItemList',
                numberOfItems: catProducts.length,
                itemListElement: catProducts.slice(0, 24).map((item, idx) => ({
                  '@type': 'ListItem',
                  position: idx + 1,
                  name: item.name,
                  url: absoluteUrl(`/product/${buildProductSlug(item, allProducts)}`),
                })),
              },
            }
          : {}),
      });

      graphNodes.push({
        '@type': 'BreadcrumbList',
        itemListElement: [
          {
            '@type': 'ListItem',
            position: 1,
            name: brandName,
            item: absoluteUrl('/'),
          },
          {
            '@type': 'ListItem',
            position: 2,
            name: categoryLabel,
            item: catCanonical,
          },
        ],
      });
    } else {
      path = '/';
      graphNodes.push(
        {
          '@type': 'WebSite',
          '@id': websiteId,
          name: brandName,
          url: `${SITE_ORIGIN}/`,
          publisher: { '@id': storeId },
          inLanguage: ['fr-DZ', 'ar-DZ'],
        },
        {
          '@type': 'BreadcrumbList',
          itemListElement: [
            {
              '@type': 'ListItem',
              position: 1,
              name: brandName,
              item: absoluteUrl('/'),
            },
          ],
        }
      );
    }
  }

  if (page && !product && !isNotFound) {
    title = `${page.title} | ${brandName}`;
    description = page.description;
    path = page.path;
  }

  const canonical = absoluteUrl(path);
  const hidden = isNotFound || Boolean(page?.noindex);
  const robotsPolicy = isAdminView || isPrivateOverlay
    ? 'noindex,nofollow'
    : hidden
    ? 'noindex,follow'
    : INDEXABLE_ROBOTS;

  setMeta('name', 'description', description);
  setMeta('name', 'robots', robotsPolicy);
  setMeta(
    'name',
    'googlebot',
    isAdminView || isPrivateOverlay || hidden ? robotsPolicy : 'index,follow,max-image-preview:large'
  );

  // Open Graph
  setMeta('property', 'og:type', pageType);
  setMeta('property', 'og:site_name', brandName);
  setMeta('property', 'og:title', title);
  setMeta('property', 'og:description', description);
  setMeta('property', 'og:url', canonical);
  setMeta('property', 'og:image', ogImage);
  setMeta('property', 'og:image:alt', ogImageAlt);
  setMeta('property', 'og:locale', locale);
  setMeta('property', 'og:locale:alternate', alternateLocale);

  // Twitter Cards
  setMeta('name', 'twitter:card', 'summary_large_image');
  setMeta('name', 'twitter:title', title);
  setMeta('name', 'twitter:description', description);
  setMeta('name', 'twitter:image', ogImage);
  setMeta('name', 'twitter:image:alt', ogImageAlt);

  return {
    title,
    lang: isArabic ? 'ar' : 'fr',
    dir: isArabic ? 'rtl' : 'ltr',
    canonical,
    metas,
    jsonLd: isAdminView
      ? null
      : {
          '@context': 'https://schema.org',
          '@graph': graphNodes,
        },
  };
}

export function updateSeoMetadata(input: SeoInput): void {
  if (typeof document === 'undefined') return;

  const head = buildSeoHead(input);
  if (document.title !== head.title) {
    document.title = head.title;
  }
  if (document.documentElement.lang !== head.lang) {
    document.documentElement.lang = head.lang;
  }
  if (document.documentElement.dir !== head.dir) {
    document.documentElement.dir = head.dir;
  }
  for (const meta of head.metas) {
    if (meta.content === null) removeMeta(meta.attribute, meta.key);
    else upsertMeta(meta.attribute, meta.key, meta.content);
  }
  upsertCanonical(head.canonical);
  upsertJsonLd('top-laptop-seo-jsonld', head.jsonLd);
}

/**
 * While a product is still loading (or the store data could not be read), the
 * page keeps its own address as canonical and stays indexable. It must never
 * point to the home page or say "not found" before the catalogue has answered.
 */
export function markProductPagePending(routeParam: string): void {
  if (typeof document === 'undefined') return;
  const url = absoluteUrl(`/product/${encodeURIComponent(routeParam)}`);
  upsertCanonical(url);
  upsertMeta('property', 'og:url', url);
  upsertMeta('name', 'robots', INDEXABLE_ROBOTS);
  upsertMeta('name', 'googlebot', 'index,follow,max-image-preview:large');
}

/** A 13-digit barcode whose last digit matches the standard GTIN check digit. */
export function isValidGtin13(code: string): boolean {
  if (!/^\d{13}$/.test(code)) return false;
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(code[i]) * (i % 2 === 0 ? 1 : 3);
  return (10 - (sum % 10)) % 10 === Number(code[12]);
}
