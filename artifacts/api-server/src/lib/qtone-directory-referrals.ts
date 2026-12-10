import { and, eq, gte, sql } from "drizzle-orm";
import { qtoneAdminAuditTable, qtoneViewEventsTable as views } from "@workspace/db";
import type { FinanceTx } from "./company-policy-service";
import { recordProfileOrChannelVisit } from "./qtone-channel-visit";
import { CLICK_REWARD_POLICY } from "./qtone-click-rewards";

export const LEGACY_CHANNEL_PLATFORMS = new Set(["youtube", "instagram", "facebook", "tiktok", "x", "snapchat"]);
export function directoryEligibility(input: { member: boolean; admin: boolean; self: boolean; bot: boolean; paid: boolean; platform: string }) {
  if (!input.member) return "anonymous";
  if (input.admin) return "administrator";
  if (input.self) return "self_visit";
  if (input.bot) return "automated_client";
  if (!input.paid) return "preview_not_paid_activity";
  if (!LEGACY_CHANNEL_PLATFORMS.has(input.platform)) return "no_existing_reward_policy";
  return "eligible_qtone_channel_visit";
}

export async function recordDirectoryReferral(tx: FinanceTx, input: {
  eventId: string; memberId: string | null; creatorId: string; platform: string;
  url: string; market: string; reason: string;
}) {
  const state = {
    memberId: input.memberId, creatorId: input.creatorId, platform: input.platform,
    url: input.url, reference: new URL(input.url).pathname, source: "creator_profile", market: input.market,
    measuredAt: new Date().toISOString(), verifiedExternalPlay: false, rewardEligible: false,
    verifiedQtoneLinkVisit: false, verificationReason: input.reason,
    eligibilityReason: input.reason,
  };
  const [inserted] = await tx.insert(qtoneAdminAuditTable).values({
    id: input.eventId, actorId: input.memberId ?? "anonymous", action: "directory_visit",
    entityType: "creator_directory_referral", entityId: input.creatorId, afterState: state,
  }).onConflictDoNothing().returning({ id: qtoneAdminAuditTable.id });
  if (!inserted) {
    const [previous] = await tx.select().from(qtoneAdminAuditTable).where(eq(qtoneAdminAuditTable.id, input.eventId)).limit(1);
    if (!previous || previous.entityType !== "creator_directory_referral" || previous.entityId !== input.creatorId ||
      previous.actorId !== (input.memberId ?? "anonymous") || previous.afterState?.url !== input.url) {
      throw new Error("Referral reference already used");
    }
    return;
  }
  let verifiedQtoneLinkVisit = false;
  let verificationReason = input.reason;
  if (input.memberId && ["eligible_qtone_channel_visit", "no_existing_reward_policy"].includes(input.reason)) {
    const target = `${input.creatorId}:${input.platform}`;
    // Same scope and lock as existing channel qualification, including legacy visits.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`qtone-view-30d:${input.memberId}:${target}`}))`);
    const since = new Date(Date.now() - CLICK_REWARD_POLICY.repeatWindowDays * 86_400_000);
    const [previousVisit] = await tx.select({ id: qtoneAdminAuditTable.id }).from(qtoneAdminAuditTable).where(and(
      eq(qtoneAdminAuditTable.entityType, "creator_directory_referral"),
      eq(qtoneAdminAuditTable.entityId, input.creatorId), eq(qtoneAdminAuditTable.actorId, input.memberId),
      gte(qtoneAdminAuditTable.createdAt, since),
      sql`${qtoneAdminAuditTable.afterState}->>'platform' = ${input.platform}`,
      sql`${qtoneAdminAuditTable.afterState}->>'verifiedQtoneLinkVisit' = 'true'`,
    )).limit(1);
    const [previousQualifiedVisit] = await tx.select({ id: views.id }).from(views).where(and(
      eq(views.viewerUserId, input.memberId), eq(views.targetType, "channel"),
      eq(views.targetId, target), eq(views.rewardQualified, true), gte(views.createdAt, since),
    )).limit(1);
    verifiedQtoneLinkVisit = !previousVisit && !previousQualifiedVisit;
    verificationReason = verifiedQtoneLinkVisit ? "verified_qtone_link_visit" : "repeat_within_30_days";
  }
  let rewardEligible = false;
  let eligibilityReason = input.reason;
  if (input.memberId && input.reason === "eligible_qtone_channel_visit") {
    const qualification = await recordProfileOrChannelVisit(tx, {
      userId: input.memberId, creatorId: input.creatorId, channel: input.platform, viewId: input.eventId,
    });
    rewardEligible = qualification.counted;
    eligibilityReason = qualification.counted ? "qualified_qtone_channel_visit" : "repeat_within_30_days";
  }
  await tx.update(qtoneAdminAuditTable).set({ afterState: {
    ...state, verifiedQtoneLinkVisit, verificationReason, rewardEligible, eligibilityReason,
  } }).where(eq(qtoneAdminAuditTable.id, input.eventId));
}
