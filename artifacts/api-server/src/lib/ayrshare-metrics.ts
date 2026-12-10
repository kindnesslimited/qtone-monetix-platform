export type SocialMetricSnapshot = {
  viewCount: number | null;
  impressionCount: number | null;
  reachCount: number | null;
  likeCount: number | null;
  commentCount: number | null;
  shareCount: number | null;
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function metricNumber(...values: unknown[]): number | null {
  for (const value of values) if (typeof value === "number" && Number.isFinite(value) && value >= 0) return Math.floor(value);
  return null;
}

/** Extract platform metrics without treating impressions as playback views. */
export function socialMetricsFor(value: unknown): SocialMetricSnapshot | null {
  const root = asRecord(value);
  if (!root) return null;
  const metrics = asRecord(root.analytics) ?? root;
  const publicMetrics = asRecord(metrics.publicMetrics);
  const organicMetrics = asRecord(metrics.organicMetrics);
  const video = asRecord(metrics.video);
  return {
    viewCount: metricNumber(metrics.viewsCount, metrics.videoViews, metrics.totalVideoViews, metrics.playsCount, metrics.views, metrics.viewCount),
    impressionCount: metricNumber(metrics.impressionCount, metrics.impressions, metrics.impressionsCount, publicMetrics?.impressionCount, organicMetrics?.impressionCount),
    reachCount: metricNumber(metrics.reachCount, metrics.reach, metrics.uniqueImpressionsCount),
    likeCount: metricNumber(metrics.likeCount, metrics.likesCount, metrics.likes, publicMetrics?.likeCount, organicMetrics?.likeCount),
    commentCount: metricNumber(metrics.commentsCount, metrics.commentCount, metrics.totalComments, publicMetrics?.replyCount, organicMetrics?.replyCount),
    shareCount: metricNumber(metrics.shareCount, metrics.sharesCount, metrics.shares, metrics.retweetCount, publicMetrics?.retweetCount, video?.shares),
  };
}
