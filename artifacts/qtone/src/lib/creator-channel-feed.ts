export type ChannelPost = {
  sourcePlatform?: string | null;
};

/**
 * Keep a creator's native QTONE work first on every linked platform view,
 * followed only by imported posts for the selected platform.
 */
export function prioritizeCreatorChannelPosts<T extends ChannelPost>(
  posts: readonly T[],
  platform: string,
): T[] {
  if (platform === "all") return [...posts];
  return [
    ...posts.filter(post => !post.sourcePlatform),
    ...posts.filter(post => post.sourcePlatform === platform),
  ];
}
