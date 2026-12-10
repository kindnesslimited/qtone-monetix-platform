import assert from 'node:assert/strict';
import test from 'node:test';
import { creatorFirstFeed } from './creator-feed-order';

test('creator feed keeps matching posts first before continuing into the shared stream', () => {
  const own = [{ id: 'own-1' }, { id: 'own-2' }];
  const shared = [{ id: 'other-1' }, { id: 'own-2' }, { id: 'other-2' }];
  assert.deepEqual(creatorFirstFeed(own, shared, false).map(post => post.id), [
    'own-1', 'own-2', 'other-1', 'other-2',
  ]);
});

test('shared posts wait until creator-specific pagination is exhausted', () => {
  assert.deepEqual(
    creatorFirstFeed([{ id: 'own-1' }], [{ id: 'other-1' }], true).map(post => post.id),
    ['own-1'],
  );
});
