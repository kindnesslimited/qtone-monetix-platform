import { Router, type IRouter } from "express";
import { and, count, desc, eq, ilike, isNull, ne, or, sql } from "drizzle-orm";
import {
  db, qtoneUsersTable as users, qtoneCreatorsTable as creators,
  qtoneMemberProfilesTable as profiles, qtoneAccountRemovalsTable as removals,
  qtoneCreatorSessionsTable as sessions, qtoneContentTable as content, qtoneAdminAuditTable as audits,
  qtoneMembershipOrdersTable as memberOrders, qtoneMembershipAllocationsTable as allocations,
} from "@workspace/db";
import { GetQtoneAdminAccountsQueryParams, GetQtoneAdminAccountsResponse,
  DeleteQtoneAdminAccountBody, DeleteQtoneAdminAccountParams } from "@workspace/api-zod";
import { getQtoneUserId, getVerifiedQtoneEmail, isQtoneSameOriginRequest, requireQtoneAdmin } from "../lib/qtone-auth";
import { resolvePlatformMarket } from "../lib/platform-market";
import { checkWhatsappOtpTemplate } from "../lib/qtone-whatsapp-otp";

const router: IRouter = Router();
const marketWhere = (qtone: boolean) => qtone
  ? or(eq(creators.countryCode, "RW"), and(isNull(creators.id), eq(users.countryCode, "RW")))
  : or(ne(creators.countryCode, "RW"), and(isNull(creators.id), ne(users.countryCode, "RW")));

router.post("/qtone/admin/accounts/whatsapp-template", requireQtoneAdmin, async (req, res) => {
  if (!isQtoneSameOriginRequest(req)) { res.status(403).json({ error: "Open this action from the app." }); return; }
  try {
    const result = await checkWhatsappOtpTemplate();
    await db.insert(audits).values({
      actorId: (await getQtoneUserId(req))!, action: "whatsapp_otp_template_prepared", entityType: "communications",
      entityId: result.name, beforeState: {}, afterState: result, note: "Administrator requested the authentication template.",
    });
    res.json(result);
  } catch {
    res.status(503).json({ error: "The approved WhatsApp OTP template is unavailable. Use SMS until it is restored." });
  }
});
router.get("/qtone/admin/membership-allocations", requireQtoneAdmin, async (req, res) => {
  if (resolvePlatformMarket(req) !== "qtone") { res.status(404).json({ error: "Rwanda memberships only." }); return; }
  const rows = await db.select({
    orderId: memberOrders.id, beneficiary: allocations.beneficiary, amountRwf: allocations.amountRwf,
    status: allocations.status, receiptReference: allocations.receiptReference, paidAt: memberOrders.paidAt,
    method: memberOrders.method, currency: memberOrders.currency,
  }).from(allocations).innerJoin(memberOrders, eq(memberOrders.id, allocations.orderId))
    .where(eq(memberOrders.status, "paid")).orderBy(desc(memberOrders.paidAt)).limit(150);
  res.setHeader("Cache-Control", "private, no-store");
  res.json({ items: rows.map(row => ({ ...row, paidAt: row.paidAt?.toISOString() ?? null })) });
});

router.get("/qtone/admin/accounts", requireQtoneAdmin, async (req, res) => {
  const parsed = GetQtoneAdminAccountsQueryParams.safeParse(req.query);
  if (!parsed.success) { res.status(400).json({ error: "Check the account search." }); return; }
  const { q, accountType = "members", offset = 0, limit = 25 } = parsed.data;
  const search = q?.replace(/^@/, "").trim();
  const market = resolvePlatformMarket(req);
  const roleFilter = accountType === "members" ? eq(users.role, "viewer") : eq(users.role, "creator");
  const accessExpiry = market === "qtone" ? sql<Date | null>`(
    SELECT max(p.access_expires_at) FROM (
      SELECT access_expires_at FROM qtone_utility_orders
        WHERE user_id=${users.clerkUserId} AND status='delivered' AND payment_status='succeeded'
      UNION ALL
      SELECT access_expires_at FROM qtone_membership_orders
        WHERE user_id=${users.clerkUserId} AND status='paid'
    ) p WHERE p.access_expires_at > now()
  )` : sql<Date | null>`(
    SELECT max(p.access_expires_at) FROM (
      SELECT access_expires_at FROM monetix_card_passes
        WHERE user_id=${users.clerkUserId} AND status='paid'
      UNION ALL
      SELECT access_expires_at FROM monetix_mobile_passes
        WHERE user_id=${users.clerkUserId} AND status='paid'
    ) p WHERE p.access_expires_at > now()
  )`;
  const where = and(marketWhere(market === "qtone"), roleFilter, search ? or(
    ilike(users.username, `%${search}%`), ilike(profiles.displayName, `%${search}%`),
    ilike(creators.displayName, `%${search}%`), ilike(creators.handle, `%${search}%`),
  ) : undefined);
  const rows = await db.select({
    id: users.clerkUserId, username: users.username, role: users.role,
    displayName: sql<string | null>`coalesce(nullif(${profiles.displayName}, ''), ${creators.displayName})`,
    countryCode: users.countryCode, creatorId: creators.id, accessExpiresAt: accessExpiry,
    createdAt: users.createdAt, deletedAt: removals.deletedAt,
    phoneVerified: sql<boolean>`exists(select 1 from qtone_creator_identities i where i.user_id=${users.clerkUserId} and i.method='phone')`,
    phoneHint: sql<string | null>`(select '•••• ' || right(c.identifier,4) from qtone_auth_challenges c join qtone_creator_identities i on c.identifier_hash=i.identity_hash and c.method=i.method where i.user_id=${users.clerkUserId} and i.method='phone' and c.status='verified' order by c.created_at desc limit 1)`,
    emailHint: sql<string | null>`(select left(c.identifier,1) || '***@' || split_part(c.identifier,'@',2) from qtone_auth_challenges c join qtone_creator_identities i on c.identifier_hash=i.identity_hash and c.method=i.method where i.user_id=${users.clerkUserId} and i.method='email' and c.status='verified' order by c.created_at desc limit 1)`,
  }).from(users).leftJoin(creators, eq(creators.userId, users.clerkUserId))
    .leftJoin(profiles, eq(profiles.userId, users.clerkUserId))
    .leftJoin(removals, eq(removals.userId, users.clerkUserId))
    .where(where).orderBy(desc(users.createdAt)).limit(limit).offset(offset);
  const [total] = await db.select({ value: count() }).from(users)
    .leftJoin(creators, eq(creators.userId, users.clerkUserId))
    .leftJoin(profiles, eq(profiles.userId, users.clerkUserId)).where(where);
  res.setHeader("Cache-Control", "private, no-store");
  res.json(GetQtoneAdminAccountsResponse.parse({
    items: rows.map(row => ({ ...row, status: row.deletedAt ? "deleted" : "active",
      createdAt: row.createdAt.toISOString(), deletedAt: row.deletedAt?.toISOString() ?? null })),
    total: total?.value ?? 0,
  }));
});

router.delete("/qtone/admin/accounts/:userId", requireQtoneAdmin, async (req, res) => {
  if (!isQtoneSameOriginRequest(req)) { res.status(403).json({ error: "Open this action from the app." }); return; }
  const params = DeleteQtoneAdminAccountParams.safeParse(req.params);
  const body = DeleteQtoneAdminAccountBody.safeParse(req.body);
  if (!params.success || !body.success || body.data.reason.trim().length < 4) {
    res.status(400).json({ error: "Enter DELETE and a reason of at least four characters." }); return;
  }
  const userId = params.data.userId, actorId = (await getQtoneUserId(req))!;
  if (userId === actorId) { res.status(403).json({ error: "You cannot delete your own administrator account." }); return; }
  if (resolvePlatformMarket(req) === "qtone") {
    const shared = await db.execute(sql`SELECT 1 WHERE
      EXISTS(SELECT 1 FROM monetix_card_passes WHERE user_id=${userId}) OR
      EXISTS(SELECT 1 FROM monetix_mobile_passes WHERE user_id=${userId}) OR
      EXISTS(SELECT 1 FROM qtone_creators WHERE user_id=${userId} AND country_code<>'RW')`);
    if (shared.rows.length) {
      res.status(409).json({ error: "This account also has Monetix records. QTONE deletion is blocked to protect its Monetix access and radio." }); return;
    }
  }
  const email = await getVerifiedQtoneEmail(userId);
  const protectedEmails = new Set([process.env.QTONE_ADMIN_EMAILS ?? "", process.env.MONETIX_ADMIN_EMAILS ?? ""]
    .flatMap(value => value.split(",")).map(value => value.trim().toLowerCase()).filter(Boolean));
  if ((email && protectedEmails.has(email.toLowerCase())) || (!email && userId.startsWith("user_"))) {
    res.status(403).json({ error: "Administrator accounts and accounts whose administrator status cannot be verified cannot be deleted here." }); return;
  }
  const result = await db.transaction(async tx => {
    const [target] = await tx.select({ id: users.clerkUserId }).from(users)
      .leftJoin(creators, eq(creators.userId, users.clerkUserId))
      .where(and(eq(users.clerkUserId, userId), marketWhere(resolvePlatformMarket(req) === "qtone"))).limit(1);
    if (!target) return null;
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`account-delete:${userId}`}))`);
    const [previous] = await tx.select().from(removals).where(eq(removals.userId, userId)).limit(1);
    if (previous) return previous;
    const [removed] = await tx.insert(removals).values({ userId, actorId, reason: body.data.reason.trim() }).returning();
    await tx.update(sessions).set({ revokedAt: removed.deletedAt }).where(eq(sessions.userId, userId));
    const affected = await tx.update(creators).set({ status: "permanently_blocked", updatedAt: removed.deletedAt })
      .where(eq(creators.userId, userId)).returning({ id: creators.id });
    for (const creator of affected) await tx.update(content).set({ status: "suspended", updatedAt: removed.deletedAt })
      .where(eq(content.creatorId, creator.id));
    await tx.insert(audits).values({
      actorId, action: "account_deleted", entityType: "member", entityId: userId,
      beforeState: { status: "active" },
      afterState: { status: "deleted", deletedAt: removed.deletedAt, retainedFinancialRecords: true,
        ip: req.ip ?? "unknown", creatorIds: affected.map(c => c.id) },
      note: body.data.reason.trim(),
    });
    return removed;
  });
  if (!result) { res.status(404).json({ error: "Account not found in this market." }); return; }
  res.json({ userId, deletedAt: result.deletedAt.toISOString(), retainedFinancialRecords: true });
});
export default router;
