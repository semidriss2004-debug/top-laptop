import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildShippingEntry,
  DIGITAL_HANDLING_DAYS,
  PHYSICAL_HANDLING_DAYS,
  toOpenGraphAvailability,
  toSchemaAvailability,
} from '../src/utils/seo';

const rate = { '@type': 'MonetaryAmount', value: 500, currency: 'DZD' };

test('physical shipping entries tell Google the handling time and stay within 72 hours', () => {
  const entry = buildShippingEntry('Livraison à domicile', rate, 1, 3) as {
    deliveryTime: { handlingTime: Record<string, unknown>; transitTime: Record<string, unknown> };
  };
  assert.deepEqual(entry.deliveryTime.handlingTime, {
    '@type': 'QuantitativeValue',
    minValue: PHYSICAL_HANDLING_DAYS.min,
    maxValue: PHYSICAL_HANDLING_DAYS.max,
    unitCode: 'DAY',
  });
  assert.equal(entry.deliveryTime.transitTime.minValue, 1);
  assert.equal(entry.deliveryTime.transitTime.maxValue, 3);
  const totalMaxDays = PHYSICAL_HANDLING_DAYS.max + (entry.deliveryTime.transitTime.maxValue as number);
  assert.ok(totalMaxDays <= 3, 'handling plus transit stays within the promised 72 hours');
});

test('digital entries use the digital handling time', () => {
  const entry = buildShippingEntry('Livraison numérique', rate, 0, 0, DIGITAL_HANDLING_DAYS) as {
    deliveryTime: { handlingTime: { minValue: number; maxValue: number } };
  };
  assert.equal(entry.deliveryTime.handlingTime.minValue, DIGITAL_HANDLING_DAYS.min);
  assert.equal(entry.deliveryTime.handlingTime.maxValue, DIGITAL_HANDLING_DAYS.max);
});

test('a product with zero stock is still offered as available', () => {
  const product = { stock: 0, status: 'available' as const };
  assert.equal(toSchemaAvailability(product), 'https://schema.org/InStock');
  assert.equal(toOpenGraphAvailability(product), 'in stock');
});

test('only a discontinued product is reported as no longer sold', () => {
  const product = { stock: 0, status: 'available' as const, discontinued: true };
  assert.equal(toSchemaAvailability(product), 'https://schema.org/Discontinued');
  assert.equal(toOpenGraphAvailability(product), 'out of stock');
  assert.equal(toSchemaAvailability({ stock: 0, status: 'preorder' as const }), 'https://schema.org/PreOrder');
});
