import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_CATEGORIES } from '../src/data/defaultCategories.ts';
import type { Product } from '../src/types';
import { categoriesWithProducts, joinNames, pickStageProducts, warrantyLabel } from '../src/utils/storefront.ts';

const product = (id: string, category: string, extra: Partial<Product> = {}) =>
  ({ id, name: id, category, priceDZD: 100, stock: 5, images: ['x.webp'], ...extra }) as Product;

test('empty categories are hidden and come back with their first product', () => {
  const ids = (products: Product[]) => categoriesWithProducts(DEFAULT_CATEGORIES, products).map((c) => c.id);
  assert.deepEqual(ids([product('a', 'accessories')]), ['accessories']);
  assert.deepEqual(ids([product('a', 'accessories'), product('l', 'laptops')]), ['laptops', 'accessories']);
  assert.deepEqual(ids([]), []);
});

test('the stage shows one product per category before repeating one', () => {
  const products = [
    product('a1', 'accessories'),
    product('a2', 'accessories'),
    product('p-out', 'printers', { stock: 0 }),
    product('p-in', 'printers'),
    product('no-photo', 'desktops', { images: [] }),
  ];
  const cats = categoriesWithProducts(DEFAULT_CATEGORIES, products);
  assert.deepEqual(pickStageProducts(cats, products).map((p) => p.id), ['a1', 'p-in', 'a2', 'p-out']);
  assert.equal(pickStageProducts(cats, products, 2).length, 2);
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
