import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_CATEGORIES } from '../src/data/defaultCategories.ts';
import type { Product } from '../src/types';
import { categoriesWithProducts, groupProducts, joinNames, pickStage, warrantyLabel } from '../src/utils/storefront.ts';

const product = (id: string, category: string, extra: Partial<Product> = {}) =>
  ({ id, name: id, category, priceDZD: 100, stock: 5, images: ['x.webp'], ...extra }) as Product;

test('empty categories are hidden and come back with their first product', () => {
  const ids = (products: Product[]) => categoriesWithProducts(DEFAULT_CATEGORIES, products).map((c) => c.id);
  assert.deepEqual(ids([product('a', 'accessories')]), ['accessories']);
  assert.deepEqual(ids([product('a', 'accessories'), product('l', 'laptops')]), ['laptops', 'accessories']);
  assert.deepEqual(ids([]), []);
});

test('accessories are named by kind and laptops lead once they exist', () => {
  const accessories = [
    product('Clavier Havit KB903L', 'accessories'),
    product('Vidéoprojecteur Smartbarry HT6 – Data Show', 'accessories'),
    product('Manette sans fil pour PS4', 'accessories'),
    product('Casque Havit H2002D', 'accessories'),
    product('Câble HDMI', 'accessories'),
  ];
  const names = (products: Product[]) => groupProducts(DEFAULT_CATEGORIES, products).map((g) => g.nameFr);
  assert.deepEqual(names(accessories), ['Vidéoprojecteurs', 'Manettes', 'Claviers', 'Casques', 'Accessoires']);
  assert.equal(names([...accessories, product('ThinkPad', 'laptops')])[0], 'PC Portables');
});

test('the stage shows one product per group before repeating one', () => {
  const groups = groupProducts(DEFAULT_CATEGORIES, [
    product('Clavier 1', 'accessories'),
    product('Clavier 2', 'accessories'),
    product('p-out', 'printers', { stock: 0 }),
    product('p-in', 'printers'),
    product('no-photo', 'desktops', { images: [] }),
  ]);
  assert.deepEqual(pickStage(groups).map((i) => i.product.id), ['Clavier 1', 'p-in', 'Clavier 2', 'p-out']);
  assert.equal(pickStage(groups, 2).length, 2);
});

test('names are joined in both languages', () => {
  assert.equal(joinNames(['أجهزة عرض', 'مانيتات', 'سماعات'], 'ar'), 'أجهزة عرض، مانيتات وسماعات');
  assert.equal(joinNames(['Manettes', 'PC Portables', 'Claviers'], 'fr'), 'Manettes, PC Portables et claviers');
  assert.equal(joinNames([], 'fr'), '');
});

test('warranty is never claimed when it is not set', () => {
  assert.equal(warrantyLabel(0, 'ar'), '');
  assert.equal(warrantyLabel(undefined, 'fr'), '');
  assert.equal(warrantyLabel(6, 'ar'), 'ضمان 6 أشهر');
  assert.equal(warrantyLabel(12, 'ar'), 'ضمان 12 شهرًا');
});
