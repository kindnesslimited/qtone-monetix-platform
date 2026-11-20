import assert from 'node:assert/strict';
import test from 'node:test';
import { qtoneDomainRedirectTarget } from './qtone-domain-redirect.js';

test('QTONE domain root opens the QTONE artifact directly', () => {
  assert.equal(qtoneDomainRedirectTarget('qtone.info', '/'), '/qtone/');
  assert.equal(qtoneDomainRedirectTarget('www.qtone.info', '/'), '/qtone/');
});

test('legacy QTONE login paths map to the current sign-in route', () => {
  assert.equal(qtoneDomainRedirectTarget('qtone.info', '/login'), '/qtone/sign-in');
  assert.equal(qtoneDomainRedirectTarget('qtone.info', '/creator-login'), '/qtone/sign-in');
});

test('other QTONE paths preserve search and hash without Monetix preview mode', () => {
  assert.equal(
    qtoneDomainRedirectTarget('qtone.info', '/events', '?country=RW&platform=monetix', '#calendar'),
    '/qtone/events?country=RW#calendar',
  );
});

test('other hosts and already-mounted QTONE paths are unchanged', () => {
  assert.equal(qtoneDomainRedirectTarget('monetix.it', '/'), null);
  assert.equal(qtoneDomainRedirectTarget('qtone.info', '/qtone/sign-in'), null);
});
