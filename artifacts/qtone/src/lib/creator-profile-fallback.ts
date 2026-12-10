import type { CreatorVideoContentRow } from '@/components/CreatorVideoFeed';

type DirectoryCreator = {
  id: string;
  handle: string;
  displayName: string;
  primaryCategory: string;
  avatarUrl: string | null;
  latestContentId: string | null;
};

export function creatorsWithoutPublishedPosts(creators: readonly DirectoryCreator[]): CreatorVideoContentRow[] {
  const seen = new Set<string>();
  return creators.flatMap(creator => {
    const handle = creator.handle.toLowerCase();
    if (creator.latestContentId || seen.has(handle)) return [];
    seen.add(handle);
    return [{
      id: `creator-profile:${creator.id}`,
      creatorName: creator.displayName,
      creatorHandle: handle,
      title: `${creator.displayName} profile`,
      description: creator.primaryCategory,
      category: creator.primaryCategory,
      contentType: 'profile',
      thumbnailUrl: creator.avatarUrl,
      sourcePlatform: null,
      sourceUrl: null,
      isCreatorProfile: true,
    }];
  });
}
