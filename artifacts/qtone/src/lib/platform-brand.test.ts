import assert from 'node:assert/strict';
import { test } from 'node:test';
import { brandText, platformBrandFor } from './platform-brand';

test('each production domain has its own identity regardless of query parameters', () => {
  assert.equal(platformBrandFor('monetix.it').brandName, 'MONETIX');
  assert.equal(platformBrandFor('www.monetix.it').brandInitial, 'M');
  assert.equal(platformBrandFor('qtone.info', '?platform=monetix').brandName, 'QTONE');
  assert.equal(platformBrandFor('www.qtone.info').brandInitial, 'Q');
});

test('the shared development frame selects the requested presentation', () => {
  assert.equal(platformBrandFor('preview.replit.dev', '?platform=monetix').brandName, 'MONETIX');
  assert.equal(platformBrandFor('preview.replit.dev').brandName, 'QTONE');
  assert.equal(platformBrandFor('localhost', '?platform=monetix').brandDomain, 'monetix.it');
});

test('system copy uses Monetix, including legal headings and quoted brands', () => {
  assert.equal(brandText('STAY ON QTONE. All QTONE work here.', true), 'STAY ON MONETIX. All MONETIX work here.');
  assert.equal(brandText('Your Qtone account on https://qtone.info/privacy', true), 'Your MONETIX account on https://monetix.it/privacy');
  assert.equal(brandText('“QTONE,” QTONE’s logo', true), '“MONETIX,” MONETIX’s logo');
  assert.equal(brandText('mailto:contact@example.com?subject=QTONE%20account', true), 'mailto:contact@example.com?subject=MONETIX%20account');
});

test('QTONE copy, email addresses and internal protocol identifiers are preserved', () => {
  const copy = 'QTONE serves Rwanda. Visit qtone.info.';
  assert.equal(brandText(copy, false), copy);
  assert.equal(brandText('/api/qtone/discovery QTONE_UTILITY_KEY contact@qtone.info', true),
    '/api/qtone/discovery QTONE_UTILITY_KEY contact@qtone.info');
  assert.equal(brandText('QTONE@example.com', true), 'QTONE@example.com');
});

test('deletion-request email copy is branded before URL encoding', () => {
  const query = new URLSearchParams({
    subject: brandText('QTONE account and data deletion request', true),
    body: brandText('QTONE account email or handle:\nRequest: delete my QTONE account and associated data', true),
  });
  const decoded = new URLSearchParams(query.toString());
  assert.equal(decoded.get('subject'), 'MONETIX account and data deletion request');
  assert.equal(decoded.get('body'), 'MONETIX account email or handle:\nRequest: delete my MONETIX account and associated data');
});
