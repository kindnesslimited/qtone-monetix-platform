import { sql } from "drizzle-orm";
import { qtoneCreatorsTable as creators } from "@workspace/db";
import type { DEFAULT_DISCOVERY_RULES } from "./qtone-discovery-ranking";

/** Independent correlated metrics avoid multiplying counts through joins. */
export function creatorDiscoveryFields(rules: typeof DEFAULT_DISCOVERY_RULES, since: string) {
  // Direct column interpolation loses outer qualifiers in single-table selects.
  const outerId = sql.raw('"qtone_creators"."id"');
  const outerOwner = sql.raw('"qtone_creators"."user_id"');
  const visits = sql<number>`(select count(*)::int from qtone_view_events v where v.creator_id = ${outerId}
    and v.reward_qualified = true and v.viewer_user_id <> ${outerOwner}
    and v.target_type in ('creator','channel','content') and v.created_at >= ${since})`;
  const likes = sql<number>`(select count(*)::int from qtone_reactions r join qtone_content p on p.id = r.content_id
    where p.creator_id = ${outerId} and p.status = 'published' and r.kind = 'like'
    and r.user_id <> ${outerOwner} and r.created_at >= ${since})`;
  const comments = sql<number>`(select count(distinct (c.user_id,c.content_id))::int from qtone_comments c
    join qtone_content p on p.id = c.content_id where p.creator_id = ${outerId}
    and p.status = 'published' and c.user_id <> ${outerOwner} and c.created_at >= ${since})`;
  const followers = sql<number>`(select count(*)::int from qtone_follows f where f.creator_id = ${outerId}
    and f.follower_user_id <> ${outerOwner})`;
  const score = sql<number>`(${visits} * ${rules.viewWeight} + ${likes} * ${rules.likeWeight}
    + ${comments} * ${rules.commentWeight} + ${followers} * ${rules.followerWeight})`;
  return {
    id: creators.id, handle: creators.handle, displayName: creators.displayName, avatarUrl: creators.avatarUrl,
    primaryCategory: creators.primaryCategory, followers, qualifiedVisits: visits, likes, comments, score,
    latestContentId: sql<string | null>`(select p.id::text from qtone_content p where p.creator_id = ${outerId}
      and p.status = 'published' order by p.created_at desc, p.id desc limit 1)`,
    latestContentTitle: sql<string | null>`(select p.title from qtone_content p where p.creator_id = ${outerId}
      and p.status = 'published' order by p.created_at desc, p.id desc limit 1)`,
  };
}
