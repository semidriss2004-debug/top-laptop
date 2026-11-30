import type { Product, ProductCategory } from '../types';

const SITE_ORIGIN = 'https://top-laptop.vercel.app';
const DEFAULT_TITLE = 'TOP LAPTOP | Laptops, Computers & Accessories in Algeria';
const DEFAULT_DESCRIPTION =
  'Shop laptops, desktop computers, components, printers and accessories in Algeria. Discover technology products at TOP LAPTOP with delivery across Algeria.';

function upsertMeta(attribute: 'name' | 'property', key: string, content: string): void {
  let element = document.head.querySelector<HTMLMetaElement>(`meta[${attribute}="${key}"]`);
  if (!element) {
    element = document.createElement('meta');
    element.setAttribute(attribute, key);
    document.head.appendChild(element);
  }
  element.content = content;
}

function upsertCanonical(url: string): void {
  let element = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!element) {
    element = document.createElement('link');
    element.rel = 'canonical';
    document.head.appendChild(element);
  }
  element.href = url;
}

function upsertJsonLd(id: string, value: Record<string, unknown> | null): void {
  const existing = document.getElementById(id);
  if (!value) {
    existing?.remove();
    return;
  }
  const script = existing instanceof HTMLScriptElement ? existing : document.createElement('script');
  script.id = id;
  script.type = 'application/ld+json';
  script.textContent = JSON.stringify(value);
  if (!existing) document.head.appendChild(script);
}

function absoluteUrl(path: string): string {
  return new URL(path, SITE_ORIGIN).toString();
}

function cleanDescription(value: string, fallback: string): string {
  const cleaned = value.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  return (cleaned || fallback).slice(0, 300);
}

const CATEGORY_DESCRIPTIONS: Record<ProductCategory, { en: string; fr: string; ar: string }> = {
  gaming: {
    en: 'Explore gaming laptops and performance computers at TOP LAPTOP Algeria.',
    fr: 'Découvrez les PC portables gaming et les ordinateurs performants chez TOP LAPTOP en Algérie.',
    ar: 'اكتشف حواسيب الألعاب والأجهزة عالية الأداء لدى TOP LAPTOP في الجزائر.',
  },
  professional: {
    en: 'Discover professional laptops and powerful computers for work at TOP LAPTOP Algeria.',
    fr: 'Découvrez les ordinateurs portables professionnels chez TOP LAPTOP en Algérie.',
    ar: 'اكتشف الحواسيب المحمولة الاحترافية للعمل لدى TOP LAPTOP في الجزائر.',
  },
  business: {
    en: 'Shop reliable business laptops and computers for your workplace at TOP LAPTOP Algeria.',
    fr: 'Trouvez des ordinateurs professionnels fiables chez TOP LAPTOP en Algérie.',
    ar: 'تسوق حواسيب الأعمال الموثوقة لدى TOP LAPTOP في الجزائر.',
  },
  laptops: {
    en: 'Browse laptops from leading brands at TOP LAPTOP, your computer store in Algeria.',
    fr: 'Parcourez les ordinateurs portables des grandes marques chez TOP LAPTOP en Algérie.',
    ar: 'تصفح الحواسيب المحمولة من أشهر العلامات لدى TOP LAPTOP في الجزائر.',
  },
  desktops: {
    en: 'Explore desktop computers and PC systems at TOP LAPTOP Algeria.',
    fr: 'Découvrez les ordinateurs de bureau et les PC chez TOP LAPTOP en Algérie.',
    ar: 'اكتشف أجهزة الكمبيوتر المكتبية لدى TOP LAPTOP في الجزائر.',
  },
  accessories: {
    en: 'Shop computer accessories and essential technology gear at TOP LAPTOP Algeria.',
    fr: 'Achetez des accessoires informatiques et équipements chez TOP LAPTOP en Algérie.',
    ar: 'تسوق ملحقات الكمبيوتر والتجهيزات التقنية لدى TOP LAPTOP في الجزائر.',
  },
  components: {
    en: 'Find PC components and computer hardware at TOP LAPTOP Algeria.',
    fr: 'Trouvez des composants et du matériel informatique chez TOP LAPTOP en Algérie.',
    ar: 'اعثر على مكونات الحاسوب وقطع الكمبيوتر لدى TOP LAPTOP في الجزائر.',
  },
  printers: {
    en: 'Discover printers and printing supplies at TOP LAPTOP Algeria.',
    fr: 'Découvrez les imprimantes et consommables chez TOP LAPTOP en Algérie.',
    ar: 'اكتشف الطابعات ومستلزماتها لدى TOP LAPTOP في الجزائر.',
  },
  software_digital: {
    en: 'Explore software and digital products at TOP LAPTOP Algeria.',
    fr: 'Découvrez les logiciels et produits numériques chez TOP LAPTOP en Algérie.',
    ar: 'اكتشف البرامج والمنتجات الرقمية لدى TOP LAPTOP في الجزائر.',
  },
  laptop_bags_cases: {
    en: 'Shop laptop bags, backpacks and protective cases at TOP LAPTOP Algeria.',
    fr: 'Achetez des sacoches, sacs à dos et housses pour ordinateur chez TOP LAPTOP en Algérie.',
    ar: 'تسوق حقائب الحواسيب وحقائب الظهر وأغطية الحماية لدى TOP LAPTOP في الجزائر.',
  },
};

interface SeoInput {
  product: Product | null;
  category: ProductCategory | null;
  categoryLabel: string;
  language: 'fr' | 'ar';
  storeName?: string;
  storeDescription?: string;
}

export function updateSeoMetadata(input: SeoInput): void {
  const { product, category, categoryLabel, language, storeName } = input;
  const brandName = storeName?.trim() || 'TOP LAPTOP';
  const isArabic = language === 'ar';
  const locale = isArabic ? 'ar_DZ' : 'fr_DZ';

  let title = DEFAULT_TITLE;
  let description = DEFAULT_DESCRIPTION;
  let path = '/';
  let image = absoluteUrl('/logo.svg');
  let pageType = 'website';
  let structuredData: Record<string, unknown>[] = [];

  if (product) {
    path = `/product/${encodeURIComponent(product.id)}`;
    // Keep the canonical product URL aligned with the public slug used by the storefront.
    const slug = product.name
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || encodeURIComponent(product.id);
    path = `/product/${slug}`;
    title = `${product.name} | ${brandName} Algeria`;
    description = cleanDescription(
      isArabic ? product.description?.ar || product.description?.fr || '' : product.description?.fr || product.description?.ar || '',
      `${product.name} available at ${brandName}, your computer and technology store in Algeria.`,
    );
    image = product.images?.[0] || image;
    pageType = 'product';

    const productSchema: Record<string, unknown> = {
      '@context': 'https://schema.org',
      '@type': 'Product',
      name: product.name,
      description,
      sku: product.sku || product.id,
      image: (product.images || []).filter(Boolean),
      brand: { '@type': 'Brand', name: product.brand },
      category: product.category,
      offers: {
        '@type': 'Offer',
        url: absoluteUrl(path),
        priceCurrency: 'DZD',
        price: Number(product.priceDZD).toFixed(2),
        availability: product.stock > 0 && product.status === 'available'
          ? 'https://schema.org/InStock'
          : product.status === 'preorder'
            ? 'https://schema.org/PreOrder'
            : 'https://schema.org/OutOfStock',
        itemCondition: product.condition === 'new'
          ? 'https://schema.org/NewCondition'
          : 'https://schema.org/UsedCondition',
        seller: { '@type': 'Organization', name: brandName, url: SITE_ORIGIN },
      },
    };
    structuredData.push(productSchema);
  } else if (category) {
    path = `/category/${encodeURIComponent(category)}`;
    const categoryCopy = CATEGORY_DESCRIPTIONS[category];
    description = isArabic ? categoryCopy.ar : isArabic ? categoryCopy.ar : categoryCopy.fr;
    if (!isArabic && language !== 'fr') description = categoryCopy.en;
    title = `${categoryLabel} | ${brandName} Algeria`;
    structuredData.push({
      '@context': 'https://schema.org',
      '@type': 'CollectionPage',
      name: title,
      description,
      url: absoluteUrl(path),
      isPartOf: { '@type': 'WebSite', name: brandName, url: SITE_ORIGIN },
    });
  } else {
    structuredData.push(
      {
        '@context': 'https://schema.org',
        '@type': 'Organization',
        name: brandName,
        url: SITE_ORIGIN,
        logo: absoluteUrl('/logo.svg'),
        description: DEFAULT_DESCRIPTION,
        areaServed: { '@type': 'Country', name: 'Algeria' },
      },
      {
        '@context': 'https://schema.org',
        '@type': 'WebSite',
        name: brandName,
        url: SITE_ORIGIN,
        inLanguage: ['fr-DZ', 'ar-DZ'],
      },
    );
  }

  const canonical = absoluteUrl(path);
  const breadcrumbItems = [{ name: brandName, item: absoluteUrl('/') }];
  if (category) breadcrumbItems.push({ name: categoryLabel, item: absoluteUrl(path) });
  if (product) {
    breadcrumbItems.push({
      name: product.name,
      item: canonical,
    });
  }
  structuredData.push({
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: breadcrumbItems.map((item, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: item.name,
      item: item.item,
    })),
  });

  document.title = title;
  document.documentElement.lang = isArabic ? 'ar' : 'fr';
  document.documentElement.dir = isArabic ? 'rtl' : 'ltr';
  upsertMeta('name', 'description', description);
  upsertMeta('name', 'robots', 'index,follow,max-image-preview:large,max-snippet:-1,max-video-preview:-1');
  upsertMeta('name', 'googlebot', 'index,follow,max-image-preview:large');
  upsertMeta('property', 'og:type', pageType);
  upsertMeta('property', 'og:site_name', brandName);
  upsertMeta('property', 'og:title', title);
  upsertMeta('property', 'og:description', description);
  upsertMeta('property', 'og:url', canonical);
  upsertMeta('property', 'og:image', image.startsWith('http') ? image : absoluteUrl(image));
  upsertMeta('property', 'og:locale', locale);
  upsertMeta('name', 'twitter:card', 'summary_large_image');
  upsertMeta('name', 'twitter:title', title);
  upsertMeta('name', 'twitter:description', description);
  upsertMeta('name', 'twitter:image', image.startsWith('http') ? image : absoluteUrl(image));
  upsertCanonical(canonical);
  upsertJsonLd('top-laptop-seo-jsonld', {
    '@context': 'https://schema.org',
    '@graph': structuredData,
  });
}
