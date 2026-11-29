import { Language, Product, ProductCategory } from '../types';

const COMPUTER_CATEGORIES = new Set<ProductCategory>([
  'laptops',
  'gaming',
  'professional',
  'business',
  'desktops',
]);

const ACCESSORY_POOL_CATEGORIES = new Set<ProductCategory>([
  'accessories',
  'laptop_bags_cases',
  'software_digital',
  'components',
]);

export function getCategoryLabel(category: ProductCategory, language: Language): string {
  const labels: Record<ProductCategory, { fr: string; ar: string }> = {
    laptops: { fr: 'PC Portables', ar: 'أجهزة محمولة' },
    gaming: { fr: 'Gaming & e-Sport', ar: 'أجهزة الألعاب Gaming' },
    professional: { fr: 'Créateurs & Pro', ar: 'صناع المحتوى والمحترفين' },
    business: { fr: 'Bureautique & Pro', ar: 'الأعمال والمكاتب' },
    desktops: { fr: 'PC de Bureau', ar: 'أجهزة مكتبية' },
    accessories: { fr: 'Accessoires', ar: 'إكسسوارات وملحقات' },
    components: { fr: 'Composants', ar: 'مكونات وقطع غيار' },
    printers: { fr: 'Imprimantes', ar: 'طابعات وماسحات' },
    software_digital: { fr: 'Logiciels & Licences', ar: 'برامج ورخص أصلية' },
    laptop_bags_cases: { fr: 'Sacs & Bagagerie PC', ar: 'حقائب وحماية الحاسوب' },
  };
  return labels[category]?.[language] || category;
}

function extractScreenInches(screenSize?: string): number | null {
  if (!screenSize) return null;
  const match = screenSize.match(/(\d{2}(?:\.\d)?)/);
  if (!match) return null;
  const val = parseFloat(match[1]);
  return val >= 11 && val <= 19 ? val : null;
}

function isBagCompatibleWithScreen(bag: Product, mainInches: number | null): boolean {
  if (!mainInches || !bag.bagDetails?.compatibleSizes?.length) return false;
  return bag.bagDetails.compatibleSizes.some((sz) => {
    const num = parseFloat(sz);
    return !Number.isNaN(num) && Math.abs(num - mainInches) <= 1.0;
  });
}

/**
 * Resolves upsell accessories for the Product Landing Page using hybrid priority:
 * 1. Manual Selection First: resolves `mainProduct.recommendedAccessoryIds` from `allProducts`,
 *    filtering out self-references, deleted IDs, and unavailable/out-of-stock items.
 * 2. Automatic Fallback: if `recommendedAccessoryIds` is empty/omitted or none of the linked IDs
 *    are currently valid & available, falls back to `getSmartAccessories`.
 */
export function resolveProductAccessories(
  mainProduct: Product,
  allProducts: Product[],
  autoMaxCount = 4
): { accessories: Product[]; isManual: boolean } {
  const manualIds = Array.isArray(mainProduct.recommendedAccessoryIds)
    ? mainProduct.recommendedAccessoryIds
    : [];

  if (manualIds.length > 0) {
    const seen = new Set<string>();
    const manualResolved: Product[] = [];

    for (const rawId of manualIds) {
      const id = typeof rawId === 'string' ? rawId.trim() : '';
      if (!id || id === mainProduct.id || seen.has(id)) continue;
      seen.add(id);

      const match = allProducts.find((p) => p.id === id);
      if (match && match.stock > 0 && match.status !== 'out_of_stock') {
        manualResolved.push(match);
      }
    }

    if (manualResolved.length > 0) {
      return { accessories: manualResolved, isManual: true };
    }
  }

  return {
    accessories: getSmartAccessories(mainProduct, allProducts, autoMaxCount),
    isManual: false,
  };
}

/**
 * Automatically selects up to `maxCount` smart, relevant accessory upsells
 * based on the viewed product's category, screen size, brand, and use case.
 */
export function getSmartAccessories(
  mainProduct: Product,
  allProducts: Product[],
  maxCount = 4
): Product[] {
  const available = allProducts.filter(
    (p) => p.id !== mainProduct.id && p.stock > 0 && p.status !== 'out_of_stock'
  );
  if (available.length === 0) return [];

  const isMainComputer = COMPUTER_CATEGORIES.has(mainProduct.category);
  const mainInches = extractScreenInches(mainProduct.screenSize);

  const scored = available
    .filter((candidate) => {
      // Never suggest a 300k+ DZD laptop as an "accessory" for a 3k DZD bag/software
      if (!isMainComputer && COMPUTER_CATEGORIES.has(candidate.category)) {
        return false;
      }
      if (isMainComputer) {
        return ACCESSORY_POOL_CATEGORIES.has(candidate.category) || candidate.priceDZD <= mainProduct.priceDZD * 0.35;
      }
      return ACCESSORY_POOL_CATEGORIES.has(candidate.category);
    })
    .map((candidate) => {
      let score = 0;

      if (isMainComputer) {
        // 1. Hardware accessories (mice, headsets, cooling pads, hubs)
        if (candidate.category === 'accessories') score += 75;
        // 2. Laptop bags & sleeves (extra boost when compatible with screen size or gaming/business match)
        if (candidate.category === 'laptop_bags_cases') {
          score += 68;
          if (isBagCompatibleWithScreen(candidate, mainInches)) score += 30;
          if (
            mainProduct.category === 'gaming' &&
            candidate.bagDetails?.subcategory === 'backpack'
          ) {
            score += 18;
          }
          if (
            mainProduct.category === 'business' &&
            (candidate.bagDetails?.subcategory === 'shoulder_bag' ||
              candidate.bagDetails?.subcategory === 'sleeve')
          ) {
            score += 18;
          }
        }
        // 3. Software & digital licenses (Office, Windows Pro, Antivirus, AutoCAD for creators)
        if (candidate.category === 'software_digital') {
          score += 62;
          const sub = candidate.digitalDetails?.subcategory;
          if (sub === 'office_productivity' || sub === 'security_antivirus') score += 16;
          if (sub === 'operating_systems') score += 12;
          if (mainProduct.category === 'professional' && sub === 'engineering_design') score += 22;
        }
        // 4. Components (RAM/SSD upgrades)
        if (candidate.category === 'components') score += 55;
        // Brand affinity bonus (e.g., ASUS ROG laptop -> ASUS ROG backpack)
        if (candidate.brand !== 'Other' && candidate.brand === mainProduct.brand) score += 20;
      } else if (mainProduct.category === 'laptop_bags_cases') {
        // Viewing a bag -> suggest complementary sleeves/accessories/security software
        if (candidate.category === 'accessories') score += 80;
        if (
          candidate.category === 'laptop_bags_cases' &&
          candidate.bagDetails?.subcategory !== mainProduct.bagDetails?.subcategory
        ) {
          score += 65;
        }
        if (candidate.category === 'software_digital' && candidate.priceDZD <= 15000) score += 55;
      } else if (mainProduct.category === 'software_digital') {
        // Viewing software -> suggest complementary software (e.g., Windows -> Office + Antivirus) + accessories
        if (candidate.category === 'software_digital') {
          score += 75;
          if (
            candidate.digitalDetails?.subcategory !== mainProduct.digitalDetails?.subcategory
          ) {
            score += 20;
          }
        }
        if (candidate.category === 'accessories' || candidate.category === 'laptop_bags_cases') {
          score += 55;
        }
      } else {
        // Accessories / components / printers -> suggest complementary accessories & software
        if (candidate.category === 'accessories') score += 75;
        if (candidate.category === 'components') score += 60;
        if (candidate.category === 'laptop_bags_cases') score += 55;
        if (candidate.category === 'software_digital' && candidate.priceDZD <= 15000) score += 50;
      }

      if (candidate.originalPriceDZD && candidate.originalPriceDZD > candidate.priceDZD) {
        score += 6;
      }

      return { product: candidate, score };
    })
    .sort((a, b) => b.score - a.score);

  // Diversify across categories first so a laptop gets e.g. Bag + Office/Antivirus + Accessory
  const picked: Product[] = [];
  const seenCategories = new Set<ProductCategory>();

  for (const entry of scored) {
    if (picked.length >= maxCount) break;
    if (!seenCategories.has(entry.product.category)) {
      picked.push(entry.product);
      seenCategories.add(entry.product.category);
    }
  }

  for (const entry of scored) {
    if (picked.length >= maxCount) break;
    if (!picked.some((p) => p.id === entry.product.id)) {
      picked.push(entry.product);
    }
  }

  return picked;
}

/**
 * Dynamically selects related products for the bottom horizontal carousel,
 * prioritizing same category and similar price tier while excluding the current product.
 */
export function getRelatedProducts(
  mainProduct: Product,
  allProducts: Product[],
  maxCount = 8
): Product[] {
  const others = allProducts.filter((p) => p.id !== mainProduct.id);
  if (others.length === 0) return [];

  const isMainComputer = COMPUTER_CATEGORIES.has(mainProduct.category);
  const basePrice = Math.max(mainProduct.priceDZD, 10000);

  return others
    .map((candidate) => {
      let score = 0;
      if (candidate.category === mainProduct.category) {
        score += 100;
      } else if (isMainComputer && COMPUTER_CATEGORIES.has(candidate.category)) {
        score += 55;
      } else if (
        ACCESSORY_POOL_CATEGORIES.has(mainProduct.category) &&
        ACCESSORY_POOL_CATEGORIES.has(candidate.category)
      ) {
        score += 40;
      }

      if (candidate.brand !== 'Other' && candidate.brand === mainProduct.brand) {
        score += 18;
      }
      if (candidate.stock > 0) {
        score += 15;
      }

      const priceDiffRatio = Math.abs(candidate.priceDZD - mainProduct.priceDZD) / basePrice;
      score += Math.max(0, 30 * (1 - Math.min(priceDiffRatio, 1)));

      return { product: candidate, score };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, maxCount)
    .map((entry) => entry.product);
}
