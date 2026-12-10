import assert from 'node:assert/strict';
import test from 'node:test';
import { announceCreatorPickerOpen, creatorNavigationLabel, mergeDiscoveryCreators, OPEN_CREATOR_PICKER_EVENT } from './creator-navigation';

test('creator navigation uses Qcreators for QTONE and preserves Monetix naming', () => {
  assert.equal(creatorNavigationLabel('QTONE'), 'Qcreators');
  assert.equal(creatorNavigationLabel('MONETIX'), 'Monetix Creators');
});

test('mobile Qcreators activation requests the centered creator selector to open', () => {
  let received: Event | undefined;
  announceCreatorPickerOpen(event => { received = event; });
  assert.equal(received?.type, OPEN_CREATOR_PICKER_EVENT);
});

test('creator selection merges top, latest, and featured in order without duplicate handles', () => {
  const creator = (id: string, handle: string) => ({
    id, handle, displayName: handle, avatarUrl: null, primaryCategory: 'Music', followers: 0,
    qualifiedVisits: 0, likes: 0, comments: 0, score: 0, latestContentId: null, latestContentTitle: null,
  });
  const merged = mergeDiscoveryCreators(
    [creator('1', 'first'), creator('2', 'second')],
    [creator('2-copy', 'SECOND'), creator('3', 'third')],
    [creator('4', 'fourth')],
  );
  assert.deepEqual(merged.map(item => item.handle), ['first', 'second', 'third', 'fourth']);
});
