import assert from 'node:assert/strict';
import test from 'node:test';
import { getListingState } from '../src/utils/productRouteState';

test('without a real catalogue the listing waits, then says it could not load', () => {
  const missing = { isCatalogueMissing: true, isSlow: false } as const;
  assert.equal(getListingState({ ...missing, catalogStatus: 'loading' }), 'loading');
  assert.equal(getListingState({ ...missing, catalogStatus: 'unavailable' }), 'unavailable');
  assert.equal(getListingState({ ...missing, catalogStatus: 'loading', isSlow: true }), 'unavailable');
});

test('products saved from an earlier visit stay visible when the store cannot be reached', () => {
  assert.equal(
    getListingState({ isCatalogueMissing: false, catalogStatus: 'unavailable', isSlow: true }),
    'products'
  );
});
