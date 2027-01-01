import assert from 'node:assert/strict';
import test from 'node:test';
import { INITIAL_69_WILAYAS } from '../src/data/wilayas69';
import { officialWilayaCode, withOfficialWilayas } from '../src/data/wilayas';
import { getEffectiveSiteConfig } from '../src/config/siteConfig';
import { brandLabel, needsResolutionNote, statesResolution, warrantyLabel } from '../src/utils/productClaims';
import { resolveProductAccessories } from '../src/utils/productRecommendations';
import { buildSeoHead } from '../src/utils/seo';
import type { Product } from '../src/types';

const product = (over: Partial<Product>): Product =>
  ({
    id: 'p1',
    name: 'Product',
    brand: 'Havit',
    category: 'accessories',
    priceDZD: 5000,
    stock: 5,
    images: [],
    description: { fr: '', ar: '' },
    ...over,
  }) as Product;

test('the wilaya list has 69 unique official numbers', () => {
  assert.deepEqual(INITIAL_69_WILAYAS.map((w) => w.code), Array.from({ length: 69 }, (_, i) => i + 1));
  assert.match(INITIAL_69_WILAYAS[58].nameFr, /Aflou/);
  assert.match(INITIAL_69_WILAYAS[67].nameFr, /Bou Sa/);
});

test('a wilaya picked in the old list keeps its place, not its wrong number', () => {
  assert.equal(officialWilayaCode(16, '16 - Alger'), 16);
  assert.equal(officialWilayaCode(65, '65 - El Eulma'), 19);
  assert.equal(officialWilayaCode(61, '61 - Ksar Chellala'), 64);
});

test('a saved list keeps its on/off choices on the official list', () => {
  const list = withOfficialWilayas([
    { code: 1, nameFr: '01 - Adrar', isActive: false },
    { code: 61, nameFr: '61 - Ksar Chellala', isActive: false },
  ]);
  assert.equal(list.length, 69);
  assert.deepEqual(list.filter((w) => w.isActive === false).map((w) => w.code), [1, 64]);
});

test('dead contacts saved in the store are hidden, working ones are shown', () => {
  const dead = getEffectiveSiteConfig({ contactEmail: 'contact@toplaptop-dz.com' });
  assert.equal(dead.email, '');
  const live = getEffectiveSiteConfig({ contactEmail: 'shop@example.com' });
  assert.equal(live.email, 'shop@example.com');
});

test('warranty text is hidden at zero and uses Arabic plurals', () => {
  assert.equal(warrantyLabel({ warrantyMonths: 0 }, 'ar'), null);
  assert.equal(warrantyLabel({ warrantyMonths: 2 }, 'ar'), 'شهران');
  assert.equal(warrantyLabel({ warrantyMonths: 6 }, 'ar'), '6 أشهر');
  assert.equal(warrantyLabel({ warrantyMonths: 12 }, 'ar'), '12 شهرًا');
  assert.equal(warrantyLabel({ warrantyMonths: 12 }, 'fr'), '12 mois');
});

test('"Other" is never shown as a brand', () => {
  assert.equal(brandLabel({ brand: 'Other' }), null);
  assert.equal(brandLabel({ brand: 'Havit' }), 'Havit');
});

test('only a projector advertised as 4K or 8K gets the resolution note', () => {
  assert.equal(needsResolutionNote(product({ name: 'Projecteur 8K' })), true);
  assert.equal(needsResolutionNote(product({ name: 'Projecteur portable' })), false);
  assert.equal(needsResolutionNote(product({ name: 'Webcam 4K' })), false);
});

test('the native resolution is asked for only when the page does not give it', () => {
  assert.equal(statesResolution(product({ name: 'Projecteur 8K 1920 × 1080' })), true);
  assert.equal(statesResolution(product({ name: 'Projecteur 8K' })), false);
});

test('an automatic suggestion costs at most half the product', () => {
  const main = product({ id: 'main', priceDZD: 3000 });
  const all = [main, product({ id: 'cheap', priceDZD: 1500 }), product({ id: 'dear', priceDZD: 2500 })];
  const ids = resolveProductAccessories(main, all, 4).accessories.map((p) => p.id);
  assert.ok(ids.includes('cheap'));
  assert.ok(!ids.includes('dear'));
});

test('a draft policy page stays out of search engines', () => {
  const head = buildSeoHead({
    product: null,
    allProducts: [],
    category: null,
    categoryLabel: '',
    language: 'fr',
    page: { title: 'Retours', description: 'd', path: '/politique/retours', noindex: true },
  });
  assert.match(head.canonical, /\/politique\/retours$/);
  assert.equal(head.metas.find((m) => m.key === 'robots')?.content, 'noindex,follow');
});
