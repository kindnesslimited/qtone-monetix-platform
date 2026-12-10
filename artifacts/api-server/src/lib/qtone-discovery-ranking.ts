/** Discovery scores never alter reward qualification or settled earnings. */
export const DEFAULT_DISCOVERY_RULES = {
  windowDays: 30,
  viewWeight: 1,
  likeWeight: 2,
  commentWeight: 3,
  followerWeight: 1,
  featuredHandles: [] as string[],
};

export function discoveryScore(
  metrics: { qualifiedVisits: number; likes: number; comments: number; followers: number },
  rules: typeof DEFAULT_DISCOVERY_RULES,
): number {
  return metrics.qualifiedVisits * rules.viewWeight + metrics.likes * rules.likeWeight
    + metrics.comments * rules.commentWeight + metrics.followers * rules.followerWeight;
}

export function validDiscoveryLink(value: string): boolean {
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase();
    return url.protocol === "https:" && !url.username && !url.password && !url.port
      && host.includes(".") && !host.endsWith(".local") && !host.endsWith(".internal")
      && !/^[\d.]+$/.test(host) && !host.includes(":");
  } catch { return false; }
}
