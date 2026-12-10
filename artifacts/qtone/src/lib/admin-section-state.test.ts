import assert from 'node:assert/strict';
import test from 'node:test';
import { adminSectionIssue, adminSectionSources, initialAdminSection } from './admin-section-state';

test('administrator links support Payments and reject unknown sections', () => {
  assert.equal(initialAdminSection('?platform=monetix&section=payments'), 'payments');
  assert.equal(initialAdminSection('?section=accounts'), 'accounts');
  assert.equal(initialAdminSection('?creator=example'), 'creators');
  assert.equal(initialAdminSection('?section=invalid'), 'overview');
});

test('cashback and other independent sections do not depend on creator or overview requests', () => {
  for (const monetix of [true, false]) {
    for (const section of ['payments', 'content', 'social', 'events', 'earnings', 'communications', 'accounts'] as const) {
      assert.deepEqual(adminSectionSources(section, monetix), []);
    }
  }
  assert.deepEqual(adminSectionSources('markets', true), []);
  assert.deepEqual(adminSectionSources('markets', false), ['rules']);
});

test('failed overview requests leave Payments accessible and retain a scoped retry', () => {
  let retries = 0;
  const failed = { isError: true, isLoading: false, error: { status: 503 }, refetch: () => { retries++; } };
  const queries = { dashboard: failed, creators: failed, queue: failed, audit: failed, rules: failed };
  assert.equal(adminSectionIssue('payments', true, queries), null);
  const issue = adminSectionIssue('overview', true, queries)!;
  assert.equal(issue.kind, 'error');
  assert.match(issue.label, /Administrator overview.*HTTP 503.*Other administrator sections/);
  issue.retry();
  assert.equal(retries, 2);
});

test('loading is scoped and diagnostics never render private error payloads', () => {
  const loading = { isError: false, isLoading: true, error: null as unknown, refetch: () => {} };
  const queries = { dashboard: loading, creators: loading, queue: loading, audit: loading, rules: loading };
  assert.equal(adminSectionIssue('payments', true, queries), null);
  assert.equal(adminSectionIssue('overview', true, queries)?.kind, 'loading');
  queries.creators = { ...loading, isError: true, error: { status: 403, message: 'private response' } };
  const issue = adminSectionIssue('creators', true, queries)!;
  assert.equal(issue.kind, 'error');
  assert.match(issue.label, /Creator accounts.*HTTP 403/);
  assert.doesNotMatch(issue.label, /private response/);
});
