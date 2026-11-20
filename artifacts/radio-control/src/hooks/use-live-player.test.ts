import test from 'node:test';
import assert from 'node:assert/strict';
import { liveReconnectDelayMs } from './use-live-player';

test('a long completed stream reconnects immediately at the known relay boundary', () => {
  assert.equal(liveReconnectDelayMs(0, true), 100);
  assert.equal(liveReconnectDelayMs(5, true), 100);
});

test('short errors keep bounded exponential backoff', () => {
  assert.equal(liveReconnectDelayMs(0), 1_000);
  assert.equal(liveReconnectDelayMs(2), 4_000);
  assert.equal(liveReconnectDelayMs(99), 30_000);
});
