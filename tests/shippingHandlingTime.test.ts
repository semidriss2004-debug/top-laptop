import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildShippingEntry,
  DIGITAL_HANDLING_DAYS,
  PHYSICAL_HANDLING_DAYS,
} from '../src/utils/seo';

const rate = { '@type': 'MonetaryAmount', value: 500, currency: 'DZD' };

test('physical shipping entries tell Google how long the shop needs before shipping', () => {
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
  assert.ok(PHYSICAL_HANDLING_DAYS.min >= 1, 'items bought on order are never ready the same day');
});

test('digital entries use the shorter digital handling time', () => {
  const entry = buildShippingEntry('Livraison numérique', rate, 0, 0, DIGITAL_HANDLING_DAYS) as {
    deliveryTime: { handlingTime: { minValue: number; maxValue: number } };
  };
  assert.equal(entry.deliveryTime.handlingTime.minValue, DIGITAL_HANDLING_DAYS.min);
  assert.equal(entry.deliveryTime.handlingTime.maxValue, DIGITAL_HANDLING_DAYS.max);
});
