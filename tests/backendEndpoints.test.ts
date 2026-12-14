import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveBackendEndpoints } from '../src/services/backendEndpoints';

const PROD_STORE = 'https://top-laptop-dz-store.netlify.app/.netlify/functions/store-data';
const PROD_CUST = 'https://top-laptop-dz-store.netlify.app/.netlify/functions/customers';

test('Live websites keep using the production backend (unchanged)', () => {
  for (const host of ['www.toplaptop.store', 'toplaptop.store', 'top-laptop.vercel.app']) {
    const e = resolveBackendEndpoints(host);
    assert.equal(e.mode, 'production');
    assert.equal(e.storeDataUrl, PROD_STORE);
    assert.equal(e.customersUrl, PROD_CUST);
  }
  const netlifyProd = resolveBackendEndpoints('top-laptop-dz-store.netlify.app');
  assert.equal(netlifyProd.storeDataUrl, PROD_STORE);
  assert.equal(netlifyProd.customersUrl, '/api/customers');
});

test('Netlify deploy previews use their own (preview-store) functions', () => {
  for (const host of ['deploy-preview-12--top-laptop-dz-store.netlify.app', 'stage0--top-laptop-dz-store.netlify.app']) {
    const e = resolveBackendEndpoints(host);
    assert.equal(e.mode, 'same-origin-preview');
    assert.equal(e.storeDataUrl, '/.netlify/functions/store-data');
    assert.equal(e.customersUrl, '/api/customers');
  }
});

test('Vercel previews and unknown hosts never reach production (fail closed)', () => {
  const vercelPreview = 'top-laptop-git-stage0-semidriss2004-debug.vercel.app';
  for (const host of [vercelPreview, 'unknown.example.com', '', 'top-laptop-dz-store.netlify.app.evil.com']) {
    const e = resolveBackendEndpoints(host);
    assert.equal(e.mode, 'disabled');
    assert.ok(!e.storeDataUrl.includes('netlify.app'));
    assert.ok(!e.customersUrl.includes('netlify.app'));
  }

  const configured = resolveBackendEndpoints(vercelPreview, 'https://stage0--top-laptop-dz-store.netlify.app/');
  assert.equal(configured.mode, 'configured-preview');
  assert.equal(configured.storeDataUrl, 'https://stage0--top-laptop-dz-store.netlify.app/.netlify/functions/store-data');
  assert.equal(configured.customersUrl, 'https://stage0--top-laptop-dz-store.netlify.app/.netlify/functions/customers');

  // Misconfiguration pointing a preview at production (or elsewhere) is refused
  for (const bad of ['https://top-laptop-dz-store.netlify.app', 'http://stage0--top-laptop-dz-store.netlify.app', 'https://evil--top-laptop-dz-store.netlify.app.evil.com', 'https://www.toplaptop.store']) {
    const e = resolveBackendEndpoints(vercelPreview, bad);
    assert.equal(e.mode, 'disabled', bad);
  }
});

test('Local development never reaches production', () => {
  const e = resolveBackendEndpoints('localhost');
  assert.equal(e.mode, 'local-dev');
  assert.ok(!e.storeDataUrl.includes('netlify.app'));
  assert.equal(e.customersUrl, '/api/customers');
  const withPreview = resolveBackendEndpoints('127.0.0.1', 'https://stage0--top-laptop-dz-store.netlify.app');
  assert.equal(withPreview.storeDataUrl, 'https://stage0--top-laptop-dz-store.netlify.app/.netlify/functions/store-data');
});
