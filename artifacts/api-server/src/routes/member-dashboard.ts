import { Router, type IRouter } from "express";
import { and, count, desc, eq, gt, isNull, ne, sql } from "drizzle-orm";
import { db, qtoneCreatorsTable as creators, qtoneFollowsTable as follows,
  qtoneMessagesTable as messages, qtoneCreatorSessionsTable as sessions } from "@workspace/db";
import { GetMemberDashboardQueryParams, GetMemberDashboardResponse, DownloadMemberReceiptParams } from "@workspace/api-zod";
import { getQtoneUserId, requireQtoneAuth, isQtoneSameOriginRequest } from "../lib/qtone-auth";
import { resolvePlatformMarket } from "../lib/platform-market";
import { activeCreatorPageAccessExpiresAt } from "../lib/creator-page-access";
import { memberTransactionPage, memberTransactionsSql, isConfirmedMemberPayment,
  makeMemberPaymentReceipt, type MemberTransactionRow } from "../lib/member-dashboard";
import { monetixReceiptNumber } from "../lib/monetix-receipt-numbers";

const router: IRouter = Router();
router.get("/qtone/member/dashboard", requireQtoneAuth, async (req, res): Promise<void> => {
  if (!isQtoneSameOriginRequest(req)) { res.sendStatus(403); return; }
  const parsed = GetMemberDashboardQueryParams.safeParse(req.query);
  if (!parsed.success) { res.status(400).json({ error: "Check the activity page." }); return; }
  const userId = (await getQtoneUserId(req))!, market = resolvePlatformMarket(req);
  const [activity, followed, own, unread, active, expiry] = await Promise.all([
    memberTransactionPage(userId, market, parsed.data.offset ?? 0, parsed.data.limit ?? 25),
    db.select({ id: creators.id, handle: creators.handle, displayName: creators.displayName, avatarUrl: creators.avatarUrl })
      .from(follows).innerJoin(creators, eq(creators.id, follows.creatorId)).where(and(
        eq(follows.followerUserId, userId), eq(creators.status, "active"),
        market === "qtone" ? eq(creators.countryCode, "RW") : ne(creators.countryCode, "RW"),
      )).orderBy(desc(follows.createdAt)),
    db.select({ handle: creators.handle }).from(creators).where(and(eq(creators.userId, userId),
      market === "qtone" ? eq(creators.countryCode, "RW") : ne(creators.countryCode, "RW"))).limit(1),
    db.select({ n: count() }).from(messages).where(and(eq(messages.recipientUserId, userId), isNull(messages.readAt))),
    db.select({ n: count() }).from(sessions).where(and(eq(sessions.userId, userId), isNull(sessions.revokedAt), gt(sessions.expiresAt, new Date()))),
    activeCreatorPageAccessExpiresAt(userId, market),
  ]);
  res.setHeader("Cache-Control", "private, no-store");
  res.json(GetMemberDashboardResponse.parse({
    market, accessExpiresAt: expiry?.toISOString() ?? null, creatorHandle: own[0]?.handle ?? null,
    transactions: activity.rows.map(row => ({
      ...row, amount: Number(row.amount), createdAt: new Date(row.createdAt).toISOString(),
      expiresAt: row.expiresAt ? new Date(row.expiresAt).toISOString() : null,
      receiptUrl: isConfirmedMemberPayment(row.status) ? row.kind === "utility"
        ? `/api/qtone/utilities/orders/${row.id}/receipt.pdf`
        : `/api/qtone/member/receipts/${row.kind}/${row.id}` : null,
      detailUrl: row.kind === "utility" ? `/utilities?orderId=${row.id}` : null,
    })),
    totalTransactions: activity.total, followedCreators: followed,
    unreadMessages: unread[0]?.n ?? 0, activeSessions: active[0]?.n ?? 0,
  }));
});

router.get("/qtone/member/receipts/:kind/:id", requireQtoneAuth, async (req, res): Promise<void> => {
  if (!isQtoneSameOriginRequest(req)) { res.sendStatus(403); return; }
  const params = DownloadMemberReceiptParams.safeParse(req.params);
  if (!params.success) { res.status(400).json({ error: "Invalid receipt." }); return; }
  const userId = (await getQtoneUserId(req))!, market = resolvePlatformMarket(req);
  const source = memberTransactionsSql(userId, market);
  const rows = await db.execute(sql`WITH activity AS (${source})
    SELECT id,kind,label,amount::float8,currency,method,status,reference,created_at AS "createdAt",
      expires_at AS "expiresAt" FROM activity WHERE id=${params.data.id} AND kind=${params.data.kind} LIMIT 1`);
  const row = rows.rows[0] as MemberTransactionRow | undefined;
  if (!row) { res.status(404).json({ error: "Receipt not found for this account and platform." }); return; }
  if (!isConfirmedMemberPayment(row.status)) { res.status(409).json({ error: "A receipt is available only after confirmed payment." }); return; }
  const monetixRwanda = market === "monetix" && row.currency.toUpperCase() === "RWF";
  const receiptNumber = monetixRwanda
    ? await monetixReceiptNumber(`${row.kind === "verification" ? "creator-fee" : row.kind}:${row.id}`)
    : undefined;
  const brand = monetixRwanda ? "BEPAY POCHI APP" : market.toUpperCase();
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Content-Disposition", `attachment; filename="${monetixRwanda
    ? `BEPAY-POCHI-${receiptNumber}` : `${market}-receipt-${row.id}`}.pdf"`);
  res.type("application/pdf").send(makeMemberPaymentReceipt(brand, row, receiptNumber));
});
export default router;
