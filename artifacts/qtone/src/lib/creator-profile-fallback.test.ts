import assert from 'node:assert/strict';
import test from 'node:test';
import { creatorsWithoutPublishedPosts } from './creator-profile-fallback';

test('profile cards are created only for active creators without published posts', () => {
  const creators = [
    { id: '1', handle: 'has-posts', displayName: 'Has Posts', primaryCategory: 'Music', avatarUrl: '/one.jpg', latestContentId: 'post-1' },
    { id: '2', handle: 'no-posts', displayName: 'No Posts', primaryCategory: 'Arts', avatarUrl: '/two.jpg', latestContentId: null },
    { id: '2-copy', handle: 'NO-POSTS', displayName: 'No Posts Duplicate', primaryCategory: 'Arts', avatarUrl: '/two.jpg', latestContentId: null },
  ];
  const rows = creatorsWithoutPublishedPosts(creators);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].id, 'creator-profile:2');
  assert.equal(rows[0].contentType, 'profile');
  assert.equal(rows[0].thumbnailUrl, '/two.jpg');
  assert.equal(rows[0].isCreatorProfile, true);
});
