/**
 * A creator feed leads with that creator's posts, then joins the shared stream
 * once the creator-specific pages are exhausted. IDs remain unique as pages merge.
 */
export function creatorFirstFeed<T extends { id: string }>(
  ownPosts: readonly T[],
  sharedPosts: readonly T[],
  creatorHasMore: boolean,
): T[] {
  const ordered = creatorHasMore ? [...ownPosts] : [...ownPosts, ...sharedPosts];
  const seen = new Set<string>();
  return ordered.filter(post => {
    if (seen.has(post.id)) return false;
    seen.add(post.id);
    return true;
  });
}
