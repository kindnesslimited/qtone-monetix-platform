import { Router, type IRouter, type Request } from "express";
import { and, count, eq } from "drizzle-orm";
import { db, qtoneCreatorsTable, qtoneAdminAuditTable } from "@workspace/db";
import {
  GetQtoneDirectoryResponse, ReviewQtoneDirectoryBody, VisitQtoneDirectoryBody,
} from "@workspace/api-zod";
import { ensureQtoneUser, getQtoneUserId, isQtoneAdmin, isQtoneSameOriginRequest, requireQtoneAuth } from "../lib/qtone-auth";
import { publicCreatorMarketFilter } from "../lib/monetix-broadcaster-profiles";
import { resolvePlatformMarket } from "../lib/platform-market";
import { approvedDirectoryLinks, reviewDirectoryLink, safeDirectoryUrl } from "../lib/creator-directory";
import { activeCreatorPageAccessExpiresAt } from "../lib/creator-page-access";
import { getQtonePreviewState } from "../lib/qtone-preview";
import { directoryEligibility, recordDirectoryReferral } from "../lib/qtone-directory-referrals";

const router: IRouter = Router();

async function directoryCreator(req: Request) {
  const [creator] = await db.select().from(qtoneCreatorsTable).where(and(
    eq(qtoneCreatorsTable.handle, String(req.params.handle).toLowerCase()),
    eq(qtoneCreatorsTable.status, "active"),
    await publicCreatorMarketFilter(resolvePlatformMarket(req)),
  )).limit(1);
  return creator;
}

function publicLinkStatus(link: (typeof qtoneCreatorsTable.$inferSelect)["socialLinks"][number]) {
  return approvedDirectoryLinks([link]).some(publicLink => publicLink.url === link.url)
    ? "approved" as const
    : link.directoryReview?.status ?? "pending" as const;
}

router.get("/qtone/directory/:handle", async (req, res): Promise<void> => {
  const creator = await directoryCreator(req);
  if (!creator) { res.status(404).json({ error: "Creator unavailable." }); return; }
  const userId = await getQtoneUserId(req);
  const admin = !!userId && await isQtoneAdmin(req);
  const canManage = !!userId && (creator.userId === userId || admin);
  const [referrals] = canManage ? await db.select({ total: count() }).from(qtoneAdminAuditTable).where(and(
    eq(qtoneAdminAuditTable.entityType, "creator_directory_referral"),
    eq(qtoneAdminAuditTable.entityId, creator.id),
  )) : [];
  res.setHeader("Cache-Control", "private, no-store");
  res.json(GetQtoneDirectoryResponse.parse({
    canManage, canReview: admin, referralCount: Number(referrals?.total ?? 0),
    links: canManage ? creator.socialLinks.map(link => ({
      platform: link.platform, url: link.url, status: publicLinkStatus(link),
      evidence: link.directoryReview?.evidence, note: link.directoryReview?.note,
      approvedUrl: link.directoryReview?.approvedUrl,
    })) : approvedDirectoryLinks(creator.socialLinks).map(link => ({ ...link, status: "approved" })),
  }));
});

router.post("/qtone/directory/:handle", requireQtoneAuth, async (req, res): Promise<void> => {
  if (!isQtoneSameOriginRequest(req)) { res.status(403).json({ error: "Open this page from QTONE or Monetix." }); return; }
  const parsed = ReviewQtoneDirectoryBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: "Choose a link and enter an ownership note or review reason." }); return; }
  const creator = await directoryCreator(req);
  if (!creator) { res.status(404).json({ error: "Creator unavailable." }); return; }
  const userId = (await getQtoneUserId(req))!;
  const admin = await isQtoneAdmin(req);
  const { platform, url, action, note } = parsed.data;
  if ((action !== "submit" && !admin) || (action === "submit" && creator.userId !== userId && !admin)) {
    res.status(403).json({ error: "Owner or administrator access required." }); return;
  }
  if ((action === "submit" || action === "approve") && !safeDirectoryUrl(platform, url)) {
    res.status(400).json({ error: "Use the provider's HTTPS public link." }); return;
  }
  const updated = await db.transaction(async tx => {
    const [locked] = await tx.select().from(qtoneCreatorsTable).where(eq(qtoneCreatorsTable.id, creator.id)).for("update");
    const link = locked?.socialLinks.find(item => item.platform === platform && item.url === url);
    if (!link) return false;
    const before = link.directoryReview ?? { status: "pending" as const };
    link.directoryReview = reviewDirectoryLink(link, action, note).directoryReview;
    await tx.update(qtoneCreatorsTable).set({ socialLinks: locked.socialLinks, updatedAt: new Date() }).where(eq(qtoneCreatorsTable.id, creator.id));
    await tx.insert(qtoneAdminAuditTable).values({
      actorId: userId, action: `directory_${action}`, entityType: "creator_directory_review",
      entityId: creator.id, beforeState: { platform, url, ...before },
      afterState: { platform, url, ...link.directoryReview }, note,
    });
    return true;
  });
  if (!updated) { res.status(409).json({ error: "This link changed. Reload before reviewing it." }); return; }
  const fresh = await directoryCreator(req);
  const [referrals] = await db.select({ total: count() }).from(qtoneAdminAuditTable).where(and(
    eq(qtoneAdminAuditTable.entityType, "creator_directory_referral"),
    eq(qtoneAdminAuditTable.entityId, creator.id),
  ));
  res.json(GetQtoneDirectoryResponse.parse({
    canManage: true, canReview: admin, referralCount: Number(referrals?.total ?? 0),
    links: fresh!.socialLinks.map(link => ({
      platform: link.platform, url: link.url, status: publicLinkStatus(link),
      evidence: link.directoryReview?.evidence, note: link.directoryReview?.note,
      approvedUrl: link.directoryReview?.approvedUrl,
    })),
  }));
});

router.post("/qtone/directory/:handle/visit", async (req, res): Promise<void> => {
  if (!isQtoneSameOriginRequest(req)) { res.status(403).json({ error: "Open this page from QTONE or Monetix." }); return; }
  const parsed = VisitQtoneDirectoryBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: "Invalid destination." }); return; }
  const creator = await directoryCreator(req);
  const link = creator && approvedDirectoryLinks(creator.socialLinks).find(item =>
    item.platform === parsed.data.platform && item.url === parsed.data.url);
  if (!creator || !link) { res.status(404).json({ error: "This link is no longer approved. Reload the profile." }); return; }
  const userId = await getQtoneUserId(req);
  const admin = userId ? await isQtoneAdmin(req) : false;
  const paid = !!userId && !!await activeCreatorPageAccessExpiresAt(userId, resolvePlatformMarket(req));
  if (!userId && !getQtonePreviewState(req)?.canPlay) { res.status(401).json({ error: "Sign in to open creator links." }); return; }
  if (userId && !admin && creator!.userId !== userId &&
    !getQtonePreviewState(req)?.canPlay &&
    !paid) {
    res.status(403).json({ error: "Creator access is required to open this link." }); return;
  }
  try {
    if (userId) await ensureQtoneUser(userId);
    await db.transaction(async tx => {
      const [latest] = await tx.select().from(qtoneCreatorsTable).where(eq(qtoneCreatorsTable.id, creator.id)).for("update");
      if (!latest || latest.status !== "active" || !approvedDirectoryLinks(latest.socialLinks).some(x => x.platform === link.platform && x.url === link.url)) {
        throw new Error("Destination approval changed");
      }
      await recordDirectoryReferral(tx, {
        eventId: parsed.data.eventId, memberId: userId ?? null, creatorId: creator.id,
        platform: link.platform, url: link.url, market: resolvePlatformMarket(req),
        reason: directoryEligibility({
          member: !!userId, admin, self: latest.userId === userId, paid,
          bot: /bot|crawler|spider|headless|curl|wget/i.test(req.get("user-agent") ?? ""), platform: link.platform,
        }),
      });
    });
    // No client-supplied redirect; destination is loaded from the approved record.
    res.json({ url: link.url });
  } catch (error) {
    req.log.error({ err: error }, "Unable to record creator referral");
    if (error instanceof Error && ["Referral reference already used", "Destination approval changed"].includes(error.message)) {
      res.status(409).json({ error: "This link or visit reference changed. Refresh the creator page and retry." }); return;
    }
    res.status(503).json({ error: "Visit could not be recorded. Please retry." });
  }
});

export default router;
