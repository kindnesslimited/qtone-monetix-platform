import test from 'node:test';
import assert from 'node:assert/strict';
import { recoverMonetixWebhook } from './monetix-stripe-webhook-recovery';

const url = 'https://monetix.it/api/monetix/card/webhook';
const saved = { stripeAccountId: 'acct_approved_fixture', endpointId: 'we_deleted_fixture' };
function fixture(failure?: unknown, overrides: Record<string, unknown> = {}) {
  const created: Array<{ body: any; options: any }> = [];
  const updated: unknown[] = [];
  const endpoints = {
    retrieve: async () => { if (failure) throw failure; return { id: saved.endpointId, status: 'enabled', url, enabled_events: ['*'], ...overrides }; },
    create: async (body: any, options: any) => { created.push({ body, options }); return { id: 'we_replacement_fixture', secret: 'synthetic_test_secret' }; },
    update: async (...args: unknown[]) => { updated.push(args); return {}; },
  } as unknown as Parameters<typeof recoverMonetixWebhook>[0];
  return { endpoints, created, updated };
}
test('only an explicit missing-resource 404 recreates the approved callback', async () => {
  const f = fixture({ code: 'resource_missing', statusCode: 404 });
  const result = await recoverMonetixWebhook(f.endpoints, saved, saved.stripeAccountId, url);
  assert.deepEqual(result, { endpointId: 'we_replacement_fixture', secret: 'synthetic_test_secret' });
  assert.equal(f.created.length, 1);
  assert.equal(f.created[0].body.url, url);
  assert.equal(f.created[0].body.metadata.product, 'monetix_card_access');
});
test('transient failures and permission errors never create duplicate webhooks', async () => {
  for (const failure of [{ code: 'api_error', statusCode: 500 }, { code: 'permission_error', statusCode: 403 }, new Error('Network error')]) {
    const f = fixture(failure);
    await assert.rejects(recoverMonetixWebhook(f.endpoints, saved, saved.stripeAccountId, url));
    assert.equal(f.created.length, 0);
  }
});
test('disabled, foreign-account and wrong-address callbacks are not silently replaced', async () => {
  for (const [account, overrides] of [
    ['acct_other_fixture', {}], [saved.stripeAccountId, { status: 'disabled' }],
    [saved.stripeAccountId, { url: 'https://example.com/other-product' }],
  ] as const) {
    const f = fixture(undefined, overrides);
    await assert.rejects(recoverMonetixWebhook(f.endpoints, saved, account, url));
    assert.equal(f.created.length, 0);
    assert.equal(f.updated.length, 0);
  }
});
test('healthy callbacks stay unchanged and missing event subscriptions are additive', async () => {
  const healthy = fixture();
  assert.equal(await recoverMonetixWebhook(healthy.endpoints, saved, saved.stripeAccountId, url), null);
  assert.equal(healthy.created.length + healthy.updated.length, 0);
  const partial = fixture(undefined, { enabled_events: ['customer.created'] });
  await recoverMonetixWebhook(partial.endpoints, saved, saved.stripeAccountId, url);
  assert.equal(partial.updated.length, 1);
  assert.ok(JSON.stringify(partial.updated).includes('customer.created'));
  assert.ok(JSON.stringify(partial.updated).includes('checkout.session.completed'));
});
test('replacement creation is idempotent and does not replay the deleted endpoint creation key', async () => {
  const f = fixture({ code: 'resource_missing', statusCode: 404 });
  await recoverMonetixWebhook(f.endpoints, saved, saved.stripeAccountId, url);
  await recoverMonetixWebhook(f.endpoints, saved, saved.stripeAccountId, url);
  await recoverMonetixWebhook(f.endpoints, undefined, saved.stripeAccountId, url);
  assert.equal(f.created[0].options.idempotencyKey, f.created[1].options.idempotencyKey);
  assert.notEqual(f.created[0].options.idempotencyKey, f.created[2].options.idempotencyKey);
});
test('a copied own-workspace development mapping creates a separate production callback without enabling dev', async () => {
  const f = fixture(undefined, {
    url: 'https://fixture-workspace-00-host.archer.replit.dev/api/monetix/card/webhook',
    status: 'disabled', metadata: { product: 'monetix_card_access' },
  });
  const result = await recoverMonetixWebhook(f.endpoints, saved, saved.stripeAccountId, url, 'fixture-workspace');
  assert.ok(result);
  assert.equal(f.created.length, 1);
  assert.equal(f.created[0].body.url, url);
  assert.equal(f.updated.length, 0, 'the disabled development endpoint must remain untouched');
});
test('an exact approved legacy endpoint can be replaced without reactivating the disabled endpoint', async () => {
  const legacyUrl = 'https://e103d750-65bd-45e8-90ae-8e5111dec6db-00-2uoudsrbehzk9.archer.replit.dev/api/monetix/card/webhook';
  const f = fixture(undefined, {
    url: legacyUrl, status: 'disabled', metadata: { product: 'monetix_card_access' },
  });
  const result = await recoverMonetixWebhook(f.endpoints, saved, saved.stripeAccountId, url, undefined, {
    endpointId: saved.endpointId, url: legacyUrl,
  });
  assert.ok(result);
  assert.equal(f.created.length, 1);
  assert.equal(f.created[0].body.url, url);
  assert.equal(f.updated.length, 0, 'the disabled legacy endpoint must remain untouched');
});
test('the approved legacy migration does not accept a different endpoint id', async () => {
  const legacyUrl = 'https://e103d750-65bd-45e8-90ae-8e5111dec6db-00-2uoudsrbehzk9.archer.replit.dev/api/monetix/card/webhook';
  const f = fixture(undefined, {
    url: legacyUrl, status: 'disabled', metadata: { product: 'monetix_card_access' },
  });
  await assert.rejects(recoverMonetixWebhook(f.endpoints, saved, saved.stripeAccountId, url, undefined, {
    endpointId: 'we_other_endpoint', url: legacyUrl,
  }));
  assert.equal(f.created.length, 0);
  assert.equal(f.updated.length, 0);
});
test('development mapping repair requires the same workspace, exact callback path and product tag', async () => {
  for (const overrides of [
    { url: 'https://other-workspace-00.archer.replit.dev/api/monetix/card/webhook', metadata: { product: 'monetix_card_access' } },
    { url: 'https://fixture-workspace-00.archer.replit.dev/api/another-product', metadata: { product: 'monetix_card_access' } },
    { url: 'https://fixture-workspace-00.archer.replit.dev/api/monetix/card/webhook', metadata: { product: 'other' } },
  ]) {
    const f = fixture(undefined, overrides);
    await assert.rejects(recoverMonetixWebhook(f.endpoints, saved, saved.stripeAccountId, url, 'fixture-workspace'));
    assert.equal(f.created.length, 0);
    assert.equal(f.updated.length, 0);
  }
});
