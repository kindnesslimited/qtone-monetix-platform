import { and, count, eq } from "drizzle-orm";
import {
  db,
  qtoneContentTable,
  qtoneCreatorsTable,
} from "@workspace/db";
import { approvedDirectoryLinks } from "./creator-directory";

export type QtoneCreatorRow = typeof qtoneCreatorsTable.$inferSelect;
export type QtoneContentRow = typeof qtoneContentTable.$inferSelect;

export async function toQtoneCreatorProfile(creator: QtoneCreatorRow, publicOnly = false) {
  const [published] = await db.select({ total: count() })
    .from(qtoneContentTable)
    .where(and(
      eq(qtoneContentTable.creatorId, creator.id),
      eq(qtoneContentTable.status, "published"),
    ));
  return {
    id: creator.id,
    handle: creator.handle,
    displayName: creator.displayName,
    bio: creator.bio,
    countryCode: creator.countryCode,
    primaryCategory: creator.primaryCategory,
    avatarUrl: creator.avatarUrl,
    socialLinks: publicOnly ? approvedDirectoryLinks(creator.socialLinks) : creator.socialLinks,
    status: creator.status,
    isVerified: creator.isVerified,
    publishedContentCount: Number(published?.total ?? 0),
    profileViews: creator.profileViews,
    createdAt: creator.createdAt,
  };
}

export function toQtoneManagedContent(content: QtoneContentRow) {
  return {
    id: content.id,
    title: content.title,
    description: content.description,
    category: content.category,
    contentType: content.contentType,
    mediaAssetId: content.mediaAssetId,
    thumbnailAssetId: content.thumbnailAssetId,
    sourcePlatform: content.sourcePlatform,
    sourceUrl: content.sourceUrl,
    sourcePublishedAt: content.sourcePublishedAt,
    status: content.status,
    views: content.views,
    qualifiedViews: content.qualifiedViews,
    moderationNote: content.moderationNote,
    createdAt: content.createdAt,
    updatedAt: content.updatedAt,
  };
}

export function toQtoneAdminCreator(creator: QtoneCreatorRow) {
  return {
    id: creator.id,
    handle: creator.handle,
    displayName: creator.displayName,
    bio: creator.bio,
    countryCode: creator.countryCode,
    primaryCategory: creator.primaryCategory,
    avatarUrl: creator.avatarUrl,
    socialLinks: creator.socialLinks,
    status: creator.status,
    isVerified: creator.isVerified,
    profileViews: creator.profileViews,
    createdAt: creator.createdAt,
  };
}

export function toQtonePublicContent(
  content: QtoneContentRow,
  creator: QtoneCreatorRow,
  thumbnailReady: boolean,
) {
  return {
    id: content.id,
    creatorHandle: creator.handle,
    creatorName: creator.displayName,
    title: content.title,
    description: content.description,
    category: content.category,
    contentType: content.contentType,
    thumbnailUrl: thumbnailReady && content.thumbnailAssetId
      ? `/api/qtone/media/${content.thumbnailAssetId}`
      : content.sourceThumbnailUrl,
    sourceUrl: content.sourceUrl,
    embedUrl: content.embedUrl,
    mediaAssetId: content.mediaAssetId,
    sourcePlatform: content.sourcePlatform,
    status: "published" as const,
    views: content.views,
    createdAt: content.createdAt,
  };
}
