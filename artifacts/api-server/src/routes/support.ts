import { createHash, randomBytes } from "node:crypto";
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { getAuth } from "@clerk/express";
import { Router, type IRouter, type Request, type Response } from "express";
import {
  GetAdminSupportConversationParams,
  GetAdminSupportConversationResponse,
  GetSupportConversationResponse,
  ListAdminSupportConversationsResponse,
  ReplyAdminSupportConversationBody,
  ReplyAdminSupportConversationParams,
  ReplyAdminSupportConversationResponse,
  SendSupportMessageBody,
  SendSupportMessageResponse,
  StartSupportConversationBody,
  StartSupportConversationResponse,
  UpdateAdminSupportConversationBody,
  UpdateAdminSupportConversationParams,
  UpdateAdminSupportConversationResponse,
} from "@workspace/api-zod";
import {
  db,
  supportConversationsTable,
  supportMessagesTable,
} from "@workspace/db";
import { notifyMonetixAdmin } from "../lib/email-notifications";
import { requireAdmin } from "../middlewares/requireAdmin";

const router: IRouter = Router();
const SUPPORT_COOKIE = "monetix_support";
const MESSAGE_WINDOW_MS = 60_000;
const messageBuckets = new Map<string, { count: number; expiresAt: number }>();

function hashToken(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function readSupportToken(req: Request): string | null {
  const cookieHeader = req.headers.cookie ?? "";
  for (const part of cookieHeader.split(";")) {
    const [name, ...value] = part.trim().split("=");
    if (name !== SUPPORT_COOKIE) continue;
    try {
      return decodeURIComponent(value.join("="));
    } catch {
      return null;
    }
  }
  return null;
}

function setSupportCookie(res: Response, token: string): void {
  res.cookie(SUPPORT_COOKIE, token, {
    httpOnly: true,
    secure: true,
    sameSite: "strict",
    path: "/api/support",
    maxAge: 1000 * 60 * 60 * 24 * 90,
  });
}

function sameOrigin(req: Request): boolean {
  const origin = req.get("origin");
  if (!origin) return req.get("sec-fetch-site") !== "cross-site";
  try {
    return new URL(origin).host === req.get("host");
  } catch {
    return false;
  }
}

function allowMessage(key: string, limit: number): boolean {
  const now = Date.now();
  if (messageBuckets.size > 5000) {
    for (const [bucketKey, bucket] of messageBuckets) {
      if (bucket.expiresAt <= now) messageBuckets.delete(bucketKey);
    }
  }
  const existing = messageBuckets.get(key);
  if (!existing || existing.expiresAt <= now) {
    messageBuckets.set(key, { count: 1, expiresAt: now + MESSAGE_WINDOW_MS });
    return true;
  }
  if (existing.count >= limit) return false;
  existing.count += 1;
  return true;
}

async function currentConversation(req: Request) {
  const token = readSupportToken(req);
  if (!token) return null;
  const [conversation] = await db.select().from(supportConversationsTable)
    .where(eq(supportConversationsTable.tokenHash, hashToken(token)))
    .limit(1);
  return conversation ?? null;
}

async function loadConversationState(conversationId: string) {
  const [conversation] = await db.select().from(supportConversationsTable)
    .where(eq(supportConversationsTable.id, conversationId))
    .limit(1);
  if (!conversation) return { conversation: null, messages: [] };
  const messages = await db.select().from(supportMessagesTable)
    .where(eq(supportMessagesTable.conversationId, conversationId))
    .orderBy(supportMessagesTable.createdAt);
  return { conversation, messages };
}

async function notifyAboutVisitorMessage(contactName: string, contactEmail: string, message: string): Promise<void> {
  await notifyMonetixAdmin(
    `New Monetix support message from ${contactName}`,
    [
      "A visitor sent a message in the Monetix website chat.",
      `From: ${contactName}`,
      `Reply email: ${contactEmail}`,
      "",
      message.slice(0, 1200),
      "",
      "Sign in to the Monetix admin workspace and open Support to reply.",
    ].join("\n"),
  );
}

router.get("/support/conversation", async (req, res): Promise<void> => {
  res.setHeader("Cache-Control", "no-store");
  const conversation = await currentConversation(req);
  if (!conversation) {
    res.json(GetSupportConversationResponse.parse({ conversation: null, messages: [] }));
    return;
  }
  await db.update(supportMessagesTable).set({ readAt: new Date() }).where(and(
    eq(supportMessagesTable.conversationId, conversation.id),
    eq(supportMessagesTable.sender, "admin"),
    isNull(supportMessagesTable.readAt),
  ));
  const state = await loadConversationState(conversation.id);
  res.json(GetSupportConversationResponse.parse(state));
});

router.post("/support/conversation", async (req, res): Promise<void> => {
  if (!sameOrigin(req)) {
    res.status(403).json({ error: "Request origin was not accepted." });
    return;
  }
  if (!allowMessage(`support-start:${req.ip}`, 5)) {
    res.status(429).json({ error: "Too many chat requests. Please try again later." });
    return;
  }
  const parsed = StartSupportConversationBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const token = randomBytes(32).toString("base64url");
  const now = new Date();
  const email = parsed.data.contactEmail.trim().toLowerCase();
  const [conversation] = await db.transaction(async (tx) => {
    const [savedConversation] = await tx.insert(supportConversationsTable).values({
      contactName: parsed.data.contactName.trim(),
      contactEmail: email,
      tokenHash: hashToken(token),
      lastMessageAt: now,
    }).returning();
    await tx.insert(supportMessagesTable).values({
      conversationId: savedConversation.id,
      sender: "visitor",
      body: parsed.data.message.trim(),
      createdAt: now,
    });
    return [savedConversation];
  });
  setSupportCookie(res, token);
  const state = await loadConversationState(conversation.id);
  try {
    await notifyAboutVisitorMessage(conversation.contactName, conversation.contactEmail, parsed.data.message.trim());
  } catch (error) {
    req.log.error({ err: error }, "Support chat saved, but the email alert failed");
  }
  res.status(201).json(StartSupportConversationResponse.parse(state));
});

router.post("/support/conversation/messages", async (req, res): Promise<void> => {
  if (!sameOrigin(req)) {
    res.status(403).json({ error: "Request origin was not accepted." });
    return;
  }
  const parsed = SendSupportMessageBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const conversation = await currentConversation(req);
  if (!conversation) {
    res.status(401).json({ error: "Start a new chat to send a message." });
    return;
  }
  if (!allowMessage(`support-message:${conversation.id}`, 12)) {
    res.status(429).json({ error: "Please wait a moment before sending another message." });
    return;
  }
  const now = new Date();
  const [message] = await db.transaction(async (tx) => {
    const [saved] = await tx.insert(supportMessagesTable).values({
      conversationId: conversation.id,
      sender: "visitor",
      body: parsed.data.message.trim(),
      createdAt: now,
    }).returning();
    await tx.update(supportConversationsTable)
      .set({ lastMessageAt: now, status: "open" })
      .where(eq(supportConversationsTable.id, conversation.id));
    return [saved];
  });
  try {
    await notifyAboutVisitorMessage(conversation.contactName, conversation.contactEmail, parsed.data.message.trim());
  } catch (error) {
    req.log.error({ err: error }, "Support chat message saved, but the email alert failed");
  }
  res.status(201).json(SendSupportMessageResponse.parse(message));
});

router.get("/radio/admin/support/conversations", requireAdmin, async (_req, res): Promise<void> => {
  res.setHeader("Cache-Control", "no-store");
  const conversations = await db.select().from(supportConversationsTable)
    .orderBy(desc(supportConversationsTable.lastMessageAt))
    .limit(300);
  if (!conversations.length) {
    res.json(ListAdminSupportConversationsResponse.parse([]));
    return;
  }
  const ids = conversations.map((item) => item.id);
  const [recentMessages, unreadRows] = await Promise.all([
    db.select({
      conversationId: supportMessagesTable.conversationId,
      body: supportMessagesTable.body,
      createdAt: supportMessagesTable.createdAt,
    }).from(supportMessagesTable)
      .where(inArray(supportMessagesTable.conversationId, ids))
      .orderBy(desc(supportMessagesTable.createdAt))
      .limit(1000),
    db.select({
      conversationId: supportMessagesTable.conversationId,
      unreadCount: sql<number>`count(*)::int`,
    }).from(supportMessagesTable)
      .where(and(
        inArray(supportMessagesTable.conversationId, ids),
        eq(supportMessagesTable.sender, "visitor"),
        isNull(supportMessagesTable.readAt),
      ))
      .groupBy(supportMessagesTable.conversationId),
  ]);
  const latest = new Map<string, string>();
  for (const message of recentMessages) {
    if (!latest.has(message.conversationId)) latest.set(message.conversationId, message.body);
  }
  const unread = new Map(unreadRows.map((row) => [row.conversationId, Number(row.unreadCount)]));
  res.json(ListAdminSupportConversationsResponse.parse(conversations.map((conversation) => ({
    ...conversation,
    lastMessage: latest.get(conversation.id) ?? null,
    unreadCount: unread.get(conversation.id) ?? 0,
  }))));
});

router.get("/radio/admin/support/conversations/:id", requireAdmin, async (req, res): Promise<void> => {
  res.setHeader("Cache-Control", "no-store");
  const params = GetAdminSupportConversationParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const [conversation] = await db.select().from(supportConversationsTable)
    .where(eq(supportConversationsTable.id, params.data.id))
    .limit(1);
  if (!conversation) {
    res.status(404).json({ error: "Conversation not found." });
    return;
  }
  await db.update(supportMessagesTable).set({ readAt: new Date() }).where(and(
    eq(supportMessagesTable.conversationId, conversation.id),
    eq(supportMessagesTable.sender, "visitor"),
    isNull(supportMessagesTable.readAt),
  ));
  const state = await loadConversationState(conversation.id);
  res.json(GetAdminSupportConversationResponse.parse(state));
});

router.post("/radio/admin/support/conversations/:id/messages", requireAdmin, async (req, res): Promise<void> => {
  const params = ReplyAdminSupportConversationParams.safeParse(req.params);
  const parsed = ReplyAdminSupportConversationBody.safeParse(req.body);
  if (!params.success || !parsed.success) {
    res.status(400).json({ error: "Enter a valid conversation and reply." });
    return;
  }
  const [conversation] = await db.select().from(supportConversationsTable)
    .where(eq(supportConversationsTable.id, params.data.id))
    .limit(1);
  if (!conversation) {
    res.status(404).json({ error: "Conversation not found." });
    return;
  }
  if (conversation.status !== "open") {
    res.status(409).json({ error: "This conversation is closed." });
    return;
  }
  const now = new Date();
  const [message] = await db.transaction(async (tx) => {
    const [saved] = await tx.insert(supportMessagesTable).values({
      conversationId: conversation.id,
      sender: "admin",
      senderId: getAuth(req).userId ?? null,
      body: parsed.data.message.trim(),
      createdAt: now,
    }).returning();
    await tx.update(supportConversationsTable)
      .set({ lastMessageAt: now })
      .where(eq(supportConversationsTable.id, conversation.id));
    return [saved];
  });
  res.status(201).json(ReplyAdminSupportConversationResponse.parse(message));
});

router.patch("/radio/admin/support/conversations/:id", requireAdmin, async (req, res): Promise<void> => {
  const params = UpdateAdminSupportConversationParams.safeParse(req.params);
  const parsed = UpdateAdminSupportConversationBody.safeParse(req.body);
  if (!params.success || !parsed.success) {
    res.status(400).json({ error: "Choose open or closed for this conversation." });
    return;
  }
  const [conversation] = await db.update(supportConversationsTable)
    .set({ status: parsed.data.status })
    .where(eq(supportConversationsTable.id, params.data.id))
    .returning();
  if (!conversation) {
    res.status(404).json({ error: "Conversation not found." });
    return;
  }
  const [lastMessage] = await db.select({ body: supportMessagesTable.body })
    .from(supportMessagesTable)
    .where(eq(supportMessagesTable.conversationId, conversation.id))
    .orderBy(desc(supportMessagesTable.createdAt))
    .limit(1);
  const [unread] = await db.select({ value: sql<number>`count(*)::int` })
    .from(supportMessagesTable)
    .where(and(
      eq(supportMessagesTable.conversationId, conversation.id),
      eq(supportMessagesTable.sender, "visitor"),
      isNull(supportMessagesTable.readAt),
    ));
  res.json(UpdateAdminSupportConversationResponse.parse({
    ...conversation,
    lastMessage: lastMessage?.body ?? null,
    unreadCount: Number(unread?.value ?? 0),
  }));
});

export default router;
