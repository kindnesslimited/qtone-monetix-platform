import { createCipheriv, createHash, createHmac, randomBytes, createDecipheriv } from "node:crypto";
import { Router, type IRouter, type RequestHandler } from "express";
import { and, or, eq, desc, count, gte, isNull, sql } from "drizzle-orm";
import { ReplitConnectors } from "@replit/connectors-sdk";
import {
  db, qtoneCreatorsTable, qtoneContentTable, qtoneFollowsTable,
  qtoneCommentsTable, qtoneReactionsTable, qtoneMessagesTable,
  qtoneWhatsAppSubscriptionsTable, qtoneWhatsAppAnnouncementDeliveriesTable,
} from "@workspace/db";
import {
  SetQtoneSocialContentBody, SetQtoneSocialCreatorBody,
  AddQtoneCommentBody, SendQtoneMessageBody,
  SetQtoneWhatsAppSubscriptionBody, GetQtoneWhatsAppSubscriptionResponse,
  NotifyQtoneWhatsAppSubscribersParams, NotifyQtoneWhatsAppSubscribersResponse,
} from "@workspace/api-zod";
import { getQtoneUserId, getQtoneCreatorForUser, requireQtoneAuth, isQtoneAdmin } from "../lib/qtone-auth";
import { WHATSAPP_WABA_ID, WHATSAPP_SENDER_PHONE_ID } from "../lib/qtone-whatsapp-config";

const router: IRouter = Router();
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const handlePattern = /^[a-z0-9_]{2,50}$/i;
const WHATSAPP_TEMPLATE_NAME = "qtone_creator_news";
const safe = (handler: RequestHandler): RequestHandler => async (req, res, next) => {
  try { await handler(req, res, next); }
  catch (error) {
    req.log.error({ err: error }, "QTONE social request failed");
    res.status(503).json({ error: "This action could not be completed. Please retry." });
  }
};
const activeMember: RequestHandler = safe(async (req, res, next) => {
  const userId = (await getQtoneUserId(req))!;
  const profile = await getQtoneCreatorForUser(userId);
  if (profile && profile.status !== "active") {
    res.status(403).json({ error: "Your profile is restricted. Contact QTONE support." });
    return;
  }
  next();
});

async function publicContent(contentId: string) {
  if (!uuid.test(contentId)) return null;
  const [row] = await db.select({ content: qtoneContentTable, creator: qtoneCreatorsTable })
    .from(qtoneContentTable)
    .innerJoin(qtoneCreatorsTable, eq(qtoneContentTable.creatorId, qtoneCreatorsTable.id))
    .where(and(eq(qtoneContentTable.id, contentId), eq(qtoneContentTable.status, "published"), eq(qtoneCreatorsTable.status, "active")))
    .limit(1);
  return row ?? null;
}
async function activeCreator(handle: string) {
  if (!handlePattern.test(handle)) return null;
  const [creator] = await db.select().from(qtoneCreatorsTable)
    .where(and(eq(qtoneCreatorsTable.handle, handle.toLowerCase()), eq(qtoneCreatorsTable.status, "active"))).limit(1);
  return creator ?? null;
}
async function engagement(contentId: string, userId: string | null, ownerId: string) {
  const [likes] = await db.select({ n: count() }).from(qtoneReactionsTable)
    .where(and(eq(qtoneReactionsTable.contentId, contentId), eq(qtoneReactionsTable.kind, "like")));
  const mine = userId ? await db.select().from(qtoneReactionsTable)
    .where(and(eq(qtoneReactionsTable.contentId, contentId), eq(qtoneReactionsTable.userId, userId))) : [];
  const comments = await db.select({ comment: qtoneCommentsTable, author: qtoneCreatorsTable })
    .from(qtoneCommentsTable).leftJoin(qtoneCreatorsTable, eq(qtoneCommentsTable.userId, qtoneCreatorsTable.userId))
    .where(eq(qtoneCommentsTable.contentId, contentId)).orderBy(desc(qtoneCommentsTable.createdAt)).limit(100);
  return {
    likes: Number(likes?.n ?? 0), liked: mine.some(r => r.kind === "like"), saved: mine.some(r => r.kind === "save"),
    comments: comments.filter(r => !r.author || r.author.status === "active").map(({ comment, author }) => ({
      id: comment.id, body: comment.body, authorHandle: author?.handle ?? null,
      authorName: author?.displayName ?? "QTONE member", createdAt: comment.createdAt.toISOString(),
      canDelete: Boolean(userId && (userId === comment.userId || userId === ownerId)),
    })),
  };
}
async function followerState(creatorId: string, userId: string | null) {
  const [followers] = await db.select({ n: count() }).from(qtoneFollowsTable).where(eq(qtoneFollowsTable.creatorId, creatorId));
  const mine = userId ? await db.select().from(qtoneFollowsTable)
    .where(and(eq(qtoneFollowsTable.creatorId, creatorId), eq(qtoneFollowsTable.followerUserId, userId))).limit(1) : [];
  return { followers: Number(followers?.n ?? 0), following: mine.length > 0 };
}

function whatsappSecret(): string {
  const value = process.env.SESSION_SECRET;
  if (!value || value.length < 32) throw new Error("WhatsApp subscription storage is not configured.");
  return value;
}
function phoneDigest(phone: string): string {
  return createHmac("sha256", whatsappSecret()).update(`qtone-whatsapp:${phone}`).digest("hex");
}
function encryptPhone(phone: string): string {
  const iv = randomBytes(12);
  const key = createHash("sha256").update(`qtone-whatsapp:${whatsappSecret()}`).digest();
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(phone, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), encrypted].map(part => part.toString("base64url")).join(".");
}
function decryptPhone(value: string): string {
  const [ivText, tagText, dataText] = value.split(".");
  if (!ivText || !tagText || !dataText) throw new Error("Stored WhatsApp number is invalid.");
  const key = createHash("sha256").update(`qtone-whatsapp:${whatsappSecret()}`).digest();
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(ivText, "base64url"));
  decipher.setAuthTag(Buffer.from(tagText, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(dataText, "base64url")), decipher.final()]).toString("utf8");
}
function normalizeWhatsAppPhone(value: string): string | null {
  const normalized = value.trim().replace(/[\s().-]/g, "");
  return /^\+[1-9]\d{7,14}$/.test(normalized) ? normalized : null;
}
async function whatsappSubscriptionState(creatorId: string, userId: string) {
  const [subscription] = await db.select()
    .from(qtoneWhatsAppSubscriptionsTable)
    .where(and(
      eq(qtoneWhatsAppSubscriptionsTable.creatorId, creatorId),
      eq(qtoneWhatsAppSubscriptionsTable.subscriberUserId, userId),
    )).limit(1);
  let lastFour: string | null = null;
  if (subscription && !subscription.unsubscribedAt) {
    try { lastFour = decryptPhone(subscription.phoneCiphertext).slice(-4); }
    catch { lastFour = null; }
  }
  return { active: Boolean(subscription && !subscription.unsubscribedAt), lastFour };
}

router.get("/qtone/social/content/:contentId", safe(async (req, res) => {
  const row = await publicContent(String(req.params.contentId));
  if (!row) { res.status(404).json({ error: "Post not found." }); return; }
  res.setHeader("Cache-Control", "private, no-store");
  res.json(await engagement(row.content.id, (await getQtoneUserId(req)) ?? null, row.creator.userId));
}));
router.put("/qtone/social/content/:contentId", requireQtoneAuth, activeMember, safe(async (req, res) => {
  const body = SetQtoneSocialContentBody.safeParse(req.body);
  const row = await publicContent(String(req.params.contentId));
  if (!row || !body.success) { res.status(row ? 400 : 404).json({ error: row ? "Invalid reaction." : "Post not found." }); return; }
  const userId = (await getQtoneUserId(req))!;
  const values = { userId, contentId: row.content.id, kind: body.data.kind };
  if (body.data.active) await db.insert(qtoneReactionsTable).values(values).onConflictDoNothing();
  else await db.delete(qtoneReactionsTable).where(and(
    eq(qtoneReactionsTable.userId, userId), eq(qtoneReactionsTable.contentId, row.content.id), eq(qtoneReactionsTable.kind, body.data.kind),
  ));
  res.json(await engagement(row.content.id, userId, row.creator.userId));
}));
router.post("/qtone/social/content/:contentId/comments", requireQtoneAuth, activeMember, safe(async (req, res) => {
  const body = AddQtoneCommentBody.safeParse(req.body);
  const row = await publicContent(String(req.params.contentId));
  if (!row || !body.success || !body.data.body.trim()) { res.status(row ? 400 : 404).json({ error: row ? "Write a comment first." : "Post not found." }); return; }
  const userId = (await getQtoneUserId(req))!;
  const [recent] = await db.select({ n: count() }).from(qtoneCommentsTable)
    .where(and(eq(qtoneCommentsTable.userId, userId), gte(qtoneCommentsTable.createdAt, new Date(Date.now() - 60_000))));
  if (recent.n >= 10) { res.status(429).json({ error: "Please wait before posting more comments." }); return; }
  await db.insert(qtoneCommentsTable).values({ userId, contentId: row.content.id, body: body.data.body.trim() });
  res.status(201).json(await engagement(row.content.id, userId, row.creator.userId));
}));
router.delete("/qtone/social/comments/:commentId", requireQtoneAuth, activeMember, safe(async (req, res) => {
  const id = String(req.params.commentId);
  if (!uuid.test(id)) { res.status(404).json({ error: "Comment not found." }); return; }
  const [comment] = await db.select().from(qtoneCommentsTable).where(eq(qtoneCommentsTable.id, id)).limit(1);
  if (!comment) { res.status(404).json({ error: "Comment not found." }); return; }
  const userId = (await getQtoneUserId(req))!;
  const post = await publicContent(comment.contentId);
  if (userId !== comment.userId && userId !== post?.creator.userId && !await isQtoneAdmin(req)) {
    res.status(403).json({ error: "You cannot remove this comment." }); return;
  }
  await db.delete(qtoneCommentsTable).where(eq(qtoneCommentsTable.id, id));
  res.json({ ok: true });
}));
router.get("/qtone/social/creators/:handle", safe(async (req, res) => {
  const creator = await activeCreator(String(req.params.handle));
  if (!creator) { res.status(404).json({ error: "Profile not found." }); return; }
  res.setHeader("Cache-Control", "private, no-store");
  res.json(await followerState(creator.id, (await getQtoneUserId(req)) ?? null));
}));
router.put("/qtone/social/creators/:handle", requireQtoneAuth, activeMember, safe(async (req, res) => {
  const body = SetQtoneSocialCreatorBody.safeParse(req.body);
  const creator = await activeCreator(String(req.params.handle));
  if (!body.success || !creator) { res.status(creator ? 400 : 404).json({ error: creator ? "Invalid follow request." : "Profile not found." }); return; }
  const userId = (await getQtoneUserId(req))!;
  if (creator.userId === userId) { res.status(400).json({ error: "You cannot follow your own profile." }); return; }
  if (body.data.active) await db.insert(qtoneFollowsTable).values({ followerUserId: userId, creatorId: creator.id }).onConflictDoNothing();
  else {
    await db.delete(qtoneFollowsTable).where(and(eq(qtoneFollowsTable.followerUserId, userId), eq(qtoneFollowsTable.creatorId, creator.id)));
    await db.update(qtoneWhatsAppSubscriptionsTable)
      .set({ unsubscribedAt: new Date(), updatedAt: new Date() })
      .where(and(
        eq(qtoneWhatsAppSubscriptionsTable.subscriberUserId, userId),
        eq(qtoneWhatsAppSubscriptionsTable.creatorId, creator.id),
        isNull(qtoneWhatsAppSubscriptionsTable.unsubscribedAt),
      ));
  }
  res.json(await followerState(creator.id, userId));
}));

router.get("/qtone/social/creators/:handle/whatsapp-subscription", requireQtoneAuth, activeMember, safe(async (req, res) => {
  const creator = await activeCreator(String(req.params.handle));
  if (!creator) { res.status(404).json({ error: "Profile not found." }); return; }
  const userId = (await getQtoneUserId(req))!;
  res.setHeader("Cache-Control", "private, no-store");
  res.json(GetQtoneWhatsAppSubscriptionResponse.parse(await whatsappSubscriptionState(creator.id, userId)));
}));

router.put("/qtone/social/creators/:handle/whatsapp-subscription", requireQtoneAuth, activeMember, safe(async (req, res) => {
  const body = SetQtoneWhatsAppSubscriptionBody.safeParse(req.body);
  const creator = await activeCreator(String(req.params.handle));
  if (!creator) { res.status(404).json({ error: "Profile not found." }); return; }
  if (!body.success) { res.status(400).json({ error: "Choose whether to enable or stop WhatsApp updates." }); return; }
  const userId = (await getQtoneUserId(req))!;
  if (creator.userId === userId) { res.status(400).json({ error: "You cannot subscribe to your own updates." }); return; }
  if (!body.data.active) {
    await db.update(qtoneWhatsAppSubscriptionsTable)
      .set({ unsubscribedAt: new Date(), updatedAt: new Date() })
      .where(and(
        eq(qtoneWhatsAppSubscriptionsTable.creatorId, creator.id),
        eq(qtoneWhatsAppSubscriptionsTable.subscriberUserId, userId),
        isNull(qtoneWhatsAppSubscriptionsTable.unsubscribedAt),
      ));
  } else {
    const phone = normalizeWhatsAppPhone(body.data.phoneNumber ?? "");
    if (!phone) { res.status(400).json({ error: "Enter a WhatsApp number in international format, such as +250788000000." }); return; }
    const [follow] = await db.select().from(qtoneFollowsTable)
      .where(and(eq(qtoneFollowsTable.creatorId, creator.id), eq(qtoneFollowsTable.followerUserId, userId))).limit(1);
    if (!follow) { res.status(400).json({ error: "Follow this creator before enabling WhatsApp updates." }); return; }
    await db.insert(qtoneWhatsAppSubscriptionsTable).values({
      creatorId: creator.id,
      subscriberUserId: userId,
      phoneCiphertext: encryptPhone(phone),
      phoneHash: phoneDigest(phone),
      consentedAt: new Date(),
      unsubscribedAt: null,
    }).onConflictDoUpdate({
      target: [qtoneWhatsAppSubscriptionsTable.creatorId, qtoneWhatsAppSubscriptionsTable.subscriberUserId],
      set: {
        phoneCiphertext: encryptPhone(phone),
        phoneHash: phoneDigest(phone),
        consentedAt: new Date(),
        unsubscribedAt: null,
        updatedAt: new Date(),
      },
    });
  }
  res.setHeader("Cache-Control", "private, no-store");
  res.json(GetQtoneWhatsAppSubscriptionResponse.parse(await whatsappSubscriptionState(creator.id, userId)));
}));

router.post("/qtone/me/content/:contentId/whatsapp-notifications", requireQtoneAuth, activeMember, safe(async (req, res) => {
  const params = NotifyQtoneWhatsAppSubscribersParams.safeParse(req.params);
  if (!params.success) { res.status(400).json({ error: "Choose a valid QTONE post." }); return; }
  const userId = (await getQtoneUserId(req))!;
  const creator = await getQtoneCreatorForUser(userId);
  if (!creator || creator.status !== "active") { res.status(403).json({ error: "An active creator profile is required." }); return; }
  const [content] = await db.select().from(qtoneContentTable)
    .where(and(
      eq(qtoneContentTable.id, params.data.contentId),
      eq(qtoneContentTable.creatorId, creator.id),
      eq(qtoneContentTable.status, "published"),
      eq(qtoneContentTable.contentType, "text"),
    )).limit(1);
  if (!content) { res.status(404).json({ error: "Only your published text updates can be announced." }); return; }

  let templateStatus: "pending" | "approved" | "unavailable" = "unavailable";
  try {
    const response = await new ReplitConnectors().proxy(
      "whatsapp-business",
      `/v26.0/${WHATSAPP_WABA_ID}/message_templates?name=${WHATSAPP_TEMPLATE_NAME}`,
      { method: "GET" },
    );
    if (response.status === 401 || response.status === 403) {
      res.status(503).json({ error: "WhatsApp is disconnected. The administrator must replace the expired WhatsApp Business token in Integrations before notifications can be sent." });
      return;
    }
    const result = await response.json() as { data?: Array<{ name?: string; status?: string }> };
    const template = result.data?.find(item => item.name === WHATSAPP_TEMPLATE_NAME);
    templateStatus = template?.status === "APPROVED" ? "approved" : template ? "pending" : "unavailable";
  } catch (error) {
    req.log.warn({ err: error }, "QTONE WhatsApp template status could not be checked");
  }
  if (templateStatus !== "approved") {
    res.json(NotifyQtoneWhatsAppSubscribersResponse.parse({
      templateStatus, accepted: 0, failed: 0, remaining: 0,
    }));
    return;
  }

  const subscriptions = await db.select({ id: qtoneWhatsAppSubscriptionsTable.id })
    .from(qtoneWhatsAppSubscriptionsTable)
    .innerJoin(qtoneFollowsTable, and(
      eq(qtoneFollowsTable.creatorId, qtoneWhatsAppSubscriptionsTable.creatorId),
      eq(qtoneFollowsTable.followerUserId, qtoneWhatsAppSubscriptionsTable.subscriberUserId),
    ))
    .where(and(
      eq(qtoneWhatsAppSubscriptionsTable.creatorId, creator.id),
      isNull(qtoneWhatsAppSubscriptionsTable.unsubscribedAt),
    ));
  if (subscriptions.length) {
    await db.insert(qtoneWhatsAppAnnouncementDeliveriesTable).values(subscriptions.map(subscription => ({
      contentId: content.id, subscriptionId: subscription.id,
    }))).onConflictDoNothing();
  }
  const pending = await db.select({
    deliveryId: qtoneWhatsAppAnnouncementDeliveriesTable.id,
    subscriptionId: qtoneWhatsAppSubscriptionsTable.id,
    phoneCiphertext: qtoneWhatsAppSubscriptionsTable.phoneCiphertext,
  }).from(qtoneWhatsAppAnnouncementDeliveriesTable)
    .innerJoin(qtoneWhatsAppSubscriptionsTable, eq(qtoneWhatsAppAnnouncementDeliveriesTable.subscriptionId, qtoneWhatsAppSubscriptionsTable.id))
    .innerJoin(qtoneFollowsTable, and(
      eq(qtoneFollowsTable.creatorId, qtoneWhatsAppSubscriptionsTable.creatorId),
      eq(qtoneFollowsTable.followerUserId, qtoneWhatsAppSubscriptionsTable.subscriberUserId),
    ))
    .where(and(
      eq(qtoneWhatsAppAnnouncementDeliveriesTable.contentId, content.id),
      eq(qtoneWhatsAppAnnouncementDeliveriesTable.status, "pending"),
      isNull(qtoneWhatsAppSubscriptionsTable.unsubscribedAt),
    ))
    .orderBy(qtoneWhatsAppAnnouncementDeliveriesTable.createdAt)
    .limit(25);

  let accepted = 0;
  let failed = 0;
  for (const recipient of pending) {
    try {
      const phone = decryptPhone(recipient.phoneCiphertext);
      const response = await new ReplitConnectors().proxy(
        "whatsapp-business",
        `/v26.0/${WHATSAPP_SENDER_PHONE_ID}/messages`,
        {
          method: "POST",
          body: {
            messaging_product: "whatsapp",
            to: phone,
            type: "template",
            template: {
              name: WHATSAPP_TEMPLATE_NAME,
              language: { code: "en" },
              components: [{ type: "body", parameters: [
                { type: "text", text: creator.displayName },
                { type: "text", text: content.title },
              ] }],
            },
          },
        },
      );
      const result = await response.json() as { messages?: Array<{ id?: string }>; error?: { code?: number } };
      if (!response.ok || !result.messages?.[0]?.id) {
        failed += 1;
        await db.update(qtoneWhatsAppAnnouncementDeliveriesTable)
          .set({ status: "failed", failureCode: String(result.error?.code ?? response.status), updatedAt: new Date() })
          .where(eq(qtoneWhatsAppAnnouncementDeliveriesTable.id, recipient.deliveryId));
      } else {
        accepted += 1;
        await db.update(qtoneWhatsAppAnnouncementDeliveriesTable)
          .set({ status: "accepted", providerMessageId: result.messages[0].id, updatedAt: new Date() })
          .where(eq(qtoneWhatsAppAnnouncementDeliveriesTable.id, recipient.deliveryId));
      }
    } catch (error) {
      failed += 1;
      req.log.warn({ err: error, deliveryId: recipient.deliveryId }, "QTONE WhatsApp notification send failed");
      await db.update(qtoneWhatsAppAnnouncementDeliveriesTable)
        .set({ status: "failed", failureCode: "send_error", updatedAt: new Date() })
        .where(eq(qtoneWhatsAppAnnouncementDeliveriesTable.id, recipient.deliveryId));
    }
  }
  const [remainingRow] = await db.select({ total: count() }).from(qtoneWhatsAppAnnouncementDeliveriesTable)
    .where(and(
      eq(qtoneWhatsAppAnnouncementDeliveriesTable.contentId, content.id),
      eq(qtoneWhatsAppAnnouncementDeliveriesTable.status, "pending"),
    ));
  res.json(NotifyQtoneWhatsAppSubscribersResponse.parse({
    templateStatus, accepted, failed, remaining: Number(remainingRow?.total ?? 0),
  }));
}));

router.get("/qtone/me/messages", requireQtoneAuth, activeMember, safe(async (req, res) => {
  const userId = (await getQtoneUserId(req))!;
  const profile = await getQtoneCreatorForUser(userId);
  res.setHeader("Cache-Control", "private, no-store");
  if (!profile) { res.json({ conversations: [], messages: [], myHandle: null }); return; }
  const peerHandle = typeof req.query.peer === "string" ? req.query.peer : "";
  const peer = peerHandle ? await activeCreator(peerHandle) : null;
  if (peerHandle && !peer) { res.status(404).json({ error: "This member is unavailable." }); return; }
  const rows = await db.select().from(qtoneMessagesTable)
    .where(or(eq(qtoneMessagesTable.senderUserId, userId), eq(qtoneMessagesTable.recipientUserId, userId)))
    .orderBy(desc(qtoneMessagesTable.createdAt)).limit(500);
  const profiles = await db.select().from(qtoneCreatorsTable).where(eq(qtoneCreatorsTable.status, "active"));
  const people = new Map(profiles.map(p => [p.userId, p]));
  const conversations = new Map<string, { handle: string; displayName: string; avatarUrl: string | null; lastBody: string; updatedAt: string; unread: number }>();
  for (const row of rows) {
    const otherId = row.senderUserId === userId ? row.recipientUserId : row.senderUserId;
    const other = people.get(otherId);
    if (!other) continue;
    const current = conversations.get(otherId);
    const unread = row.recipientUserId === userId && !row.readAt ? 1 : 0;
    if (current) current.unread += unread;
    else conversations.set(otherId, { handle: other.handle, displayName: other.displayName, avatarUrl: other.avatarUrl, lastBody: row.body, updatedAt: row.createdAt.toISOString(), unread });
  }
  const messages = peer ? await db.select().from(qtoneMessagesTable).where(or(
    and(eq(qtoneMessagesTable.senderUserId, userId), eq(qtoneMessagesTable.recipientUserId, peer.userId)),
    and(eq(qtoneMessagesTable.senderUserId, peer.userId), eq(qtoneMessagesTable.recipientUserId, userId)),
  )).orderBy(desc(qtoneMessagesTable.createdAt)).limit(100) : [];
  // Reading is explicit when opening a peer thread; never exposes other people's threads.
  if (peer) await db.update(qtoneMessagesTable).set({ readAt: new Date() }).where(and(
    eq(qtoneMessagesTable.senderUserId, peer.userId), eq(qtoneMessagesTable.recipientUserId, userId), isNull(qtoneMessagesTable.readAt),
  ));
  res.json({
    myHandle: profile.handle, conversations: [...conversations.values()],
    messages: messages.reverse().map(m => ({ id: m.id, body: m.body, senderHandle: m.senderUserId === userId ? profile.handle : peer!.handle, createdAt: m.createdAt.toISOString(), mine: m.senderUserId === userId })),
  });
}));
router.post("/qtone/me/messages", requireQtoneAuth, activeMember, safe(async (req, res) => {
  const userId = (await getQtoneUserId(req))!;
  const profile = await getQtoneCreatorForUser(userId);
  if (!profile) { res.status(403).json({ error: "Create your public QTONE profile before sending messages." }); return; }
  const body = SendQtoneMessageBody.safeParse(req.body);
  if (!body.success || !body.data.body.trim()) { res.status(400).json({ error: "Enter a recipient and a message." }); return; }
  const peer = await activeCreator(body.data.recipientHandle);
  if (!peer) { res.status(404).json({ error: "This member is unavailable." }); return; }
  if (peer.userId === userId) { res.status(400).json({ error: "Choose another member." }); return; }
  const [recent] = await db.select({ n: count() }).from(qtoneMessagesTable)
    .where(and(eq(qtoneMessagesTable.senderUserId, userId), gte(qtoneMessagesTable.createdAt, new Date(Date.now() - 60_000))));
  if (recent.n >= 20) { res.status(429).json({ error: "Please wait before sending more messages." }); return; }
  await db.insert(qtoneMessagesTable).values({ senderUserId: userId, recipientUserId: peer.userId, body: body.data.body.trim() });
  res.status(201).json({ ok: true });
}));
export default router;
