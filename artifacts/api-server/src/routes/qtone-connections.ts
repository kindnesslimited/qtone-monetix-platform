import { createHmac } from "node:crypto";
import { and, desc, eq, gt, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { Router, type IRouter, type Request, type RequestHandler } from "express";
import {
  AddQtoneImportedPostParams,
  AddQtoneImportedPostResponse,
  DisconnectQtoneChannelParams,
  GetQtoneMyConnectionsResponse,
  ImportQtoneChannelPostsParams,
  ImportQtoneChannelPostsResponse,
  ListQtoneImportedPostsResponse,
  StartQtoneConnectionParams,
  StartQtoneConnectionResponse,
  ShareQtoneExternalPostBody,
  ShareQtoneAdminExternalPostParams,
} from "@workspace/api-zod";
import {
  db,
  qtoneAdminAuditTable,
  qtoneContentTable,
  qtoneCreatorsTable,
  qtoneImportedPostsTable,
  qtoneOAuthStatesTable,
  qtoneCreatorCommunicationPreferencesTable,
  qtoneCreatorPayoutVerificationsTable,
  qtoneSocialConnectionsTable,
  qtoneWhatsAppSubscriptionsTable,
  type QtoneSocialProvider,
} from "@workspace/db";
import { requireQtoneCreator, requireQtoneAdmin, getQtoneUserId } from "../lib/qtone-auth";
import { publicCreatorMarketFilter } from "../lib/monetix-broadcaster-profiles";
import { importPublicYoutubeFeed } from "../lib/qtone-youtube-feed";
import { toQtoneManagedContent } from "../lib/qtone-mappers";
import {
  callbackRedirect,
  callbackRedirectUri,
  decryptProviderSecret,
  encryptProviderSecret,
  exchangeAuthorizationCode,
  fetchProviderAccount,
  fetchProviderPosts,
  hashOAuthState,
  isProviderConfigured,
  makeAuthorizationUrl,
  makeOAuthCodeVerifier,
  makeOAuthState,
  providerApprovalNote,
  refreshProviderToken,
  SocialProviderAuthError,
} from "../lib/qtone-social-providers";
import {
  getInstagramWebhookVerifyToken,
  parseInstagramWebhookSummary,
  verifyInstagramHubToken,
  verifyInstagramWebhookSignature,
} from "../lib/qtone-instagram-webhook";
import {
  getWhatsAppWebhookVerifyToken,
  getWhatsAppOptOutPhones,
  parseWhatsAppWebhookSummary,
} from "../lib/qtone-whatsapp-webhook";
import { parseManagedMetaWebhookSummary } from "../lib/qtone-managed-meta-webhook";
import facebookConnectionsRouter from "./qtone-facebook-connections";
import { resolvePlatformMarket } from "../lib/platform-market";
import { FacebookAccessError } from "../lib/qtone-facebook";

const router: IRouter = Router();
router.use(facebookConnectionsRouter);
const youtubeImportTimes = new Map<string, number>();
router.get("/qtone/connections/managed-meta-account/callback", (req, res): void => {
  const mode = typeof req.query["hub.mode"] === "string" ? req.query["hub.mode"] : "";
  const suppliedToken = typeof req.query["hub.verify_token"] === "string"
    ? req.query["hub.verify_token"]
    : "";
  const challenge = typeof req.query["hub.challenge"] === "string"
    ? req.query["hub.challenge"]
    : "";
  const configuredToken = getInstagramWebhookVerifyToken();
  res.setHeader("Cache-Control", "no-store");
  if (!configuredToken) {
    res.status(503).type("text/plain").send("Webhook verification is not configured.");
    return;
  }
  if (
    mode !== "subscribe"
    || !challenge
    || challenge.length > 4096
    || !verifyInstagramHubToken(configuredToken, suppliedToken)
  ) {
    res.status(403).type("text/plain").send("Webhook verification failed.");
    return;
  }
  res.status(200).type("text/plain").send(challenge);
});

router.get("/qtone/connections/whatsapp/callback", (req, res): void => {
  const mode = typeof req.query["hub.mode"] === "string" ? req.query["hub.mode"] : "";
  const suppliedToken = typeof req.query["hub.verify_token"] === "string"
    ? req.query["hub.verify_token"]
    : "";
  const challenge = typeof req.query["hub.challenge"] === "string"
    ? req.query["hub.challenge"]
    : "";
  const configuredToken = getWhatsAppWebhookVerifyToken();
  res.setHeader("Cache-Control", "no-store");
  if (!configuredToken) {
    res.status(503).type("text/plain").send("Webhook verification is not configured.");
    return;
  }
  if (
    mode !== "subscribe"
    || !challenge
    || challenge.length > 4096
    || !verifyInstagramHubToken(configuredToken, suppliedToken)
  ) {
    res.status(403).type("text/plain").send("Webhook verification failed.");
    return;
  }
  res.status(200).type("text/plain").send(challenge);
});

const shareCreatorPublicPost: RequestHandler = async (req, res): Promise<void> => {
  const creator = res.locals.qtoneCreator as typeof qtoneCreatorsTable.$inferSelect;
  const body = ShareQtoneExternalPostBody.safeParse(req.body);
  if (!body.success) { res.status(400).json({ error: "Enter a title and a supported public post URL." }); return; }
  try {
    const url = new URL(body.data.url);
    if (url.protocol !== "https:" || url.username || url.password || url.port) throw new Error("Use an official HTTPS post URL.");
    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    let embedUrl: string | null = null;
    let provider: "youtube" | "instagram" | "tiktok" | "facebook" | "x" | null = null;
    let postId: string | null = null;
    if (host === "youtube.com" || host === "youtu.be") {
      provider = "youtube";
      postId = host === "youtu.be" ? url.pathname.slice(1) : url.searchParams.get("v") ?? url.pathname.match(/^\/(?:shorts|live)\/([\w-]+)/)?.[1] ?? null;
      if (postId && /^[\w-]{11}$/.test(postId)) embedUrl = `https://www.youtube-nocookie.com/embed/${postId}?rel=0`;
    } else if (host === "instagram.com") {
      provider = "instagram";
      const match = url.pathname.match(/^\/(p|reel|tv)\/([\w-]+)\/?$/);
      if (match) { postId = match[2]; embedUrl = `https://www.instagram.com/${match[1]}/${postId}/embed/`; }
    } else if (host === "tiktok.com") {
      provider = "tiktok";
      postId = url.pathname.match(/^\/@[^/]+\/video\/(\d+)\/?$/)?.[1] ?? null;
      if (postId) embedUrl = `https://www.tiktok.com/player/v1/${postId}`;
    } else if (host === "facebook.com" && (/\/(?:posts|videos|reel)\/[\w.]+/.test(url.pathname) || (url.pathname === "/watch/" && /^\d+$/.test(url.searchParams.get("v") ?? "")))) {
      provider = "facebook";
      postId = `facebook:${url.pathname}${url.search}`;
      const plugin = new URL(`https://www.facebook.com/plugins/${body.data.contentType === "video" ? "video" : "post"}.php`);
      plugin.searchParams.set("href", url.toString());
      plugin.searchParams.set("show_text", "false");
      embedUrl = plugin.toString();
    } else if (host === "x.com" || host === "twitter.com") {
      const match = url.pathname.match(/^\/[A-Za-z0-9_]+\/status\/(\d+)\/?$/);
      if (match) {
        provider = "x";
        postId = match[1];
        embedUrl = `https://platform.twitter.com/embed/Tweet.html?id=${postId}&dnt=true`;
      }
    }
    if (!embedUrl || !postId) { res.status(400).json({ error: "Use a specific public YouTube, Instagram, TikTok, Facebook, or X post URL—not a channel homepage. Snapchat and generic website imports require a supported provider API." }); return; }
    const post = await db.transaction(async tx => {
      // Serializes both linked-channel and direct-post imports for this profile.
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`qtone-youtube:${creator.id}`}))`);
      const [existing] = await tx.select().from(qtoneContentTable).where(and(
        eq(qtoneContentTable.creatorId, creator.id),
        or(eq(qtoneContentTable.sourceUrl, url.toString()),
          and(eq(qtoneContentTable.sourcePlatform, provider), eq(qtoneContentTable.sourcePostId, postId))),
      )).limit(1);
      if (existing) return existing;
      const [content] = await tx.insert(qtoneContentTable).values({
        creatorId: creator.id, title: body.data.title.trim(), category: creator.primaryCategory || "Social",
        description: "", contentType: body.data.contentType, sourcePlatform: provider,
        sourceUrl: url.toString(), sourcePostId: postId, embedUrl, status: "published",
        sourceThumbnailUrl: provider === "youtube" ? `https://i.ytimg.com/vi/${postId}/hqdefault.jpg` : null,
      }).returning();
      return content;
    });
    if (res.locals.adminCreatorEdit) {
      await db.insert(qtoneAdminAuditTable).values({
        actorId: await getQtoneUserId(req) ?? "unknown", action: "creator_post_admin_added",
        entityType: "content", entityId: post.id, beforeState: {},
        afterState: { creatorId: creator.id, sourcePlatform: post.sourcePlatform },
        note: "Administrator added an eligible public post to this creator",
      });
    }
    res.status(201).json(toQtoneManagedContent(post));
  } catch (error) {
    req.log.warn({ err: error }, "External public post could not be shared");
    res.status(400).json({ error: "This public post could not be shared. Check its URL." });
  }
};
router.post("/qtone/me/shared-post", requireQtoneCreator, shareCreatorPublicPost);
router.post("/qtone/admin/creators/:creatorId/shared-post", requireQtoneAdmin, async (req, res, next): Promise<void> => {
  const params = ShareQtoneAdminExternalPostParams.safeParse(req.params);
  if (!params.success) { res.status(400).json({ error: "Invalid creator." }); return; }
  const [creator] = await db.select().from(qtoneCreatorsTable).where(and(
    eq(qtoneCreatorsTable.id, params.data.creatorId),
    await publicCreatorMarketFilter(resolvePlatformMarket(req)),
  )).limit(1);
  if (!creator) { res.status(404).json({ error: "Creator not found." }); return; }
  if (creator.status !== "active") { res.status(409).json({ error: "Restore this creator before publishing content." }); return; }
  res.locals.qtoneCreator = creator;
  res.locals.adminCreatorEdit = true;
  next();
}, shareCreatorPublicPost);
router.post("/qtone/me/youtube-import", requireQtoneCreator, async (req, res): Promise<void> => {
  const creator = res.locals.qtoneCreator as typeof qtoneCreatorsTable.$inferSelect;
  if ((youtubeImportTimes.get(creator.id) ?? 0) > Date.now() - 60_000) {
    res.status(429).json({ error: "Wait one minute before refreshing this channel." });
    return;
  }
  if (youtubeImportTimes.size > 5000) youtubeImportTimes.clear();
  youtubeImportTimes.set(creator.id, Date.now());
  try { res.json(await importPublicYoutubeFeed(creator)); }
  catch (error) {
    req.log.warn({ err: error, creatorId: creator.id }, "Public YouTube import unavailable");
    res.status(422).json({ error: error instanceof Error ? error.message : "YouTube channel could not be imported." });
  }
});
const PROVIDERS: QtoneSocialProvider[] = ["youtube", "instagram", "tiktok", "facebook", "x", "snapchat"];
const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;
const MIN_IMPORT_INTERVAL_MS = 60 * 1000;

function asProvider(value: unknown): QtoneSocialProvider | null {
  return typeof value === "string" && PROVIDERS.includes(value as QtoneSocialProvider)
    ? value as QtoneSocialProvider
    : null;
}

function toImportedPost(post: typeof qtoneImportedPostsTable.$inferSelect) {
  return {
    id: post.id,
    connectionId: post.connectionId,
    provider: post.provider,
    title: post.title,
    description: post.description,
    contentType: post.contentType,
    sourceUrl: post.sourceUrl,
    thumbnailUrl: post.thumbnailUrl,
    publishedAt: post.publishedAt,
    state: post.state,
    importedAt: post.importedAt,
  };
}

router.get("/qtone/me/connections", requireQtoneCreator, async (req, res): Promise<void> => {
  const creator = res.locals.qtoneCreator as typeof qtoneCreatorsTable.$inferSelect;
  try {
    const accounts = await db.select().from(qtoneSocialConnectionsTable)
      .where(eq(qtoneSocialConnectionsTable.creatorId, creator.id))
      .orderBy(desc(qtoneSocialConnectionsTable.createdAt))
      .limit(60);
    const response = {
      providers: PROVIDERS.map((provider) => ({
        provider,
        configured: isProviderConfigured(provider),
        approvalNote: providerApprovalNote(provider),
        redirectUri: callbackRedirectUri(provider),
        accounts: accounts
          .filter((account) => account.provider === provider)
          .map((account) => ({
            id: account.id,
            provider: account.provider,
            username: account.username,
            displayName: account.displayName,
            profileUrl: account.profileUrl,
            avatarUrl: account.avatarUrl,
            status: account.status === "select_page" && (!account.expiresAt || account.expiresAt.getTime() <= Date.now())
              ? "reconnect_required" : account.status,
            createdAt: account.createdAt,
            lastImportedAt: account.lastImportedAt,
          })),
      })),
    };
    res.setHeader("Cache-Control", "private, no-store");
    res.json(GetQtoneMyConnectionsResponse.parse(response));
  } catch (error) {
    req.log.error({ err: error }, "Unable to load QTONE channel connections");
    res.status(503).json({ error: "Channel connection status could not be loaded." });
  }
});

router.post("/qtone/me/connections/:provider/start", requireQtoneCreator, async (req, res): Promise<void> => {
  const path = StartQtoneConnectionParams.safeParse(req.params);
  const provider = path.success ? asProvider(path.data.provider) : null;
  if (!provider) {
    res.status(400).json({ error: "Choose a supported social platform." });
    return;
  }
  if (!isProviderConfigured(provider)) {
    res.status(409).json({ error: provider === "instagram"
      ? "Instagram Login needs its own Instagram App ID and secret configured by the QTONE administrator."
      : "This provider's developer app is not configured yet." });
    return;
  }
  const creator = res.locals.qtoneCreator as typeof qtoneCreatorsTable.$inferSelect;
  const userId = creator.userId;
  try {
    const state = makeOAuthState();
    const codeVerifier = provider === "x" ? makeOAuthCodeVerifier() : null;
    await db.delete(qtoneOAuthStatesTable)
      .where(lt(qtoneOAuthStatesTable.expiresAt, new Date()));
    await db.insert(qtoneOAuthStatesTable).values({
      userId,
      provider,
      stateHash: hashOAuthState(state),
      codeVerifierCiphertext: codeVerifier ? encryptProviderSecret(codeVerifier) : null,
      expiresAt: new Date(Date.now() + OAUTH_STATE_TTL_MS),
    });
    res.setHeader("Cache-Control", "no-store");
    res.json(StartQtoneConnectionResponse.parse({
      authorizationUrl: makeAuthorizationUrl(provider, state, codeVerifier ?? undefined),
      redirectUri: callbackRedirectUri(provider),
    }));
  } catch (error) {
    req.log.error({ err: error, provider }, "Unable to start QTONE social connection");
    res.status(503).json({ error: "The provider connection could not be started." });
  }
});

router.get("/qtone/connections/:provider/callback", async (req, res): Promise<void> => {
  const provider = asProvider(req.params.provider);
  const hasHubChallenge = ["hub.mode", "hub.verify_token", "hub.challenge"]
    .some((key) => Object.hasOwn(req.query, key));
  if (provider === "instagram" && hasHubChallenge) {
    const mode = typeof req.query["hub.mode"] === "string" ? req.query["hub.mode"] : "";
    const suppliedToken = typeof req.query["hub.verify_token"] === "string"
      ? req.query["hub.verify_token"]
      : "";
    const challenge = typeof req.query["hub.challenge"] === "string"
      ? req.query["hub.challenge"]
      : "";
    const configuredToken = getInstagramWebhookVerifyToken();
    res.setHeader("Cache-Control", "no-store");
    if (!configuredToken) {
      res.status(503).type("text/plain").send("Webhook verification is not configured.");
      return;
    }
    if (
      mode !== "subscribe" ||
      !challenge ||
      challenge.length > 4096 ||
      !verifyInstagramHubToken(configuredToken, suppliedToken)
    ) {
      res.status(403).type("text/plain").send("Webhook verification failed.");
      return;
    }
    res.status(200).type("text/plain").send(challenge);
    return;
  }

  let returnMarket = resolvePlatformMarket(req);
  let instagramOwnerHandle: string | undefined;
  const studioRedirect = (result: string, connectionId?: string, creatorHandle?: string) =>
    callbackRedirect(
      provider ?? "youtube",
      result,
      connectionId,
      returnMarket,
      provider === "instagram" && creatorHandle
        ? `/creator/${encodeURIComponent(creatorHandle)}`
        : "/studio",
    );
  const stateValue = typeof req.query.state === "string" ? req.query.state : "";
  const code = typeof req.query.code === "string" ? req.query.code : "";
  const providerError = typeof req.query.error === "string" ? req.query.error : "";
  if (!provider || !stateValue || stateValue.length > 300) {
    res.redirect(302, studioRedirect("invalid"));
    return;
  }

  try {
    const now = new Date();
    const [oauthState] = await db.update(qtoneOAuthStatesTable)
      .set({ consumedAt: now })
      .where(and(
        eq(qtoneOAuthStatesTable.provider, provider),
        eq(qtoneOAuthStatesTable.stateHash, hashOAuthState(stateValue)),
        isNull(qtoneOAuthStatesTable.consumedAt),
        gt(qtoneOAuthStatesTable.expiresAt, now),
      ))
      .returning();
    if (!oauthState) {
      res.redirect(302, studioRedirect("expired"));
      return;
    }
    const [creator] = await db.select().from(qtoneCreatorsTable)
      .where(and(
        eq(qtoneCreatorsTable.userId, oauthState.userId),
        eq(qtoneCreatorsTable.status, "active"),
      ))
      .limit(1);
    if (!creator) {
      res.redirect(302, studioRedirect("creator_inactive"));
      return;
    }
    // The registered provider callback can be hosted on QTONE even when the
    // verified state belongs to a Monetix creator. Return to that creator's
    // canonical market, never to a client-supplied redirect URL.
    returnMarket = creator.countryCode.toUpperCase() === "RW" ? "qtone" : "monetix";
    if (provider === "instagram") instagramOwnerHandle = creator.handle;
    if (providerError || !code || code.length > 4096) {
      res.redirect(302, studioRedirect(
        providerError ? "cancelled" : "invalid",
        undefined,
        provider === "instagram" ? creator.handle : undefined,
      ));
      return;
    }
    const codeVerifier = oauthState.codeVerifierCiphertext
      ? decryptProviderSecret(oauthState.codeVerifierCiphertext)
      : undefined;
    const tokens = await exchangeAuthorizationCode(provider, code, codeVerifier);
    const snapchatLink = provider === "snapchat"
      ? creator.socialLinks.find((link) => link.platform === "snapchat")?.url
      : null;
    const account = await fetchProviderAccount(provider, tokens.accessToken, snapchatLink);
    const expiresAt = provider === "facebook"
      ? new Date(Date.now() + OAUTH_STATE_TTL_MS)
      : tokens.expiresIn ? new Date(Date.now() + tokens.expiresIn * 1000) : null;
    const connectionStatus = provider === "facebook" ? "select_page" as const : "active" as const;
    const [savedConnection] = await db.insert(qtoneSocialConnectionsTable)
      .values({
        creatorId: creator.id,
        provider,
        providerAccountId: account.providerAccountId,
        username: account.username,
        displayName: account.displayName,
        profileUrl: account.profileUrl,
        avatarUrl: account.avatarUrl,
        scopes: tokens.scopes.length ? tokens.scopes : account.scopes,
        accessTokenCiphertext: encryptProviderSecret(tokens.accessToken),
        refreshTokenCiphertext: tokens.refreshToken
          ? encryptProviderSecret(tokens.refreshToken)
          : null,
        expiresAt,
        status: connectionStatus,
      })
      .onConflictDoUpdate({
        target: [
          qtoneSocialConnectionsTable.creatorId,
          qtoneSocialConnectionsTable.provider,
          qtoneSocialConnectionsTable.providerAccountId,
        ],
        set: {
          username: account.username,
          displayName: account.displayName,
          profileUrl: account.profileUrl,
          avatarUrl: account.avatarUrl,
          scopes: tokens.scopes.length ? tokens.scopes : account.scopes,
          accessTokenCiphertext: encryptProviderSecret(tokens.accessToken),
          refreshTokenCiphertext: tokens.refreshToken
            ? encryptProviderSecret(tokens.refreshToken)
            : null,
          expiresAt,
          status: connectionStatus,
          updatedAt: new Date(),
        },
      })
      .returning({ id: qtoneSocialConnectionsTable.id });
    if (!savedConnection) throw new Error("The provider connection was not saved.");
    res.redirect(302, studioRedirect(
      provider === "facebook" ? "page_selection" : "connected",
      savedConnection.id,
      provider === "instagram" ? creator.handle : undefined,
    ));
  } catch (error) {
    req.log.error({ err: error, provider }, "QTONE provider authorization failed");
    res.redirect(302, studioRedirect("failed", undefined, instagramOwnerHandle));
  }
});

router.post("/qtone/connections/instagram/callback", async (req, res): Promise<void> => {
  const rawBody = Buffer.isBuffer(req.body) ? req.body : null;
  const appSecret = process.env.META_APP_SECRET;
  if (!rawBody) {
    res.status(400).json({ error: "Expected a raw JSON webhook request body." });
    return;
  }
  if (!appSecret) {
    res.status(503).json({ error: "Instagram webhook signature validation is not configured." });
    return;
  }
  if (!verifyInstagramWebhookSignature(rawBody, req.get("x-hub-signature-256"), appSecret)) {
    res.status(401).json({ error: "Invalid Instagram webhook signature." });
    return;
  }
  const summary = parseInstagramWebhookSummary(rawBody);
  if (!summary) {
    res.status(400).json({ error: "Invalid Instagram webhook event." });
    return;
  }
  res.setHeader("Cache-Control", "no-store");
  req.log.info(summary, "Accepted verified Instagram webhook delivery");
  res.status(200).json({ received: true });
});

router.post("/qtone/connections/whatsapp/callback", async (req, res): Promise<void> => {
  const rawBody = Buffer.isBuffer(req.body) ? req.body : null;
  const appSecret = process.env.META_APP_SECRET;
  if (!rawBody) {
    res.status(400).json({ error: "Expected a raw JSON webhook request body." });
    return;
  }
  if (!appSecret) {
    res.status(503).json({ error: "Meta webhook signature validation is not configured." });
    return;
  }
  if (!verifyInstagramWebhookSignature(rawBody, req.get("x-hub-signature-256"), appSecret)) {
    res.status(401).json({ error: "Invalid Meta webhook signature." });
    return;
  }
  const summary = parseWhatsAppWebhookSummary(rawBody);
  if (!summary) {
    res.status(400).json({ error: "Invalid WhatsApp webhook event." });
    return;
  }
  const optOutPhones = getWhatsAppOptOutPhones(rawBody);
  if (optOutPhones.length) {
    const sessionSecret = process.env.SESSION_SECRET;
    if (!sessionSecret || sessionSecret.length < 32) {
      res.status(503).json({ error: "WhatsApp opt-out processing is not configured." });
      return;
    }
    const hashes = optOutPhones.map(phone => createHmac("sha256", sessionSecret).update(`qtone-whatsapp:${phone}`).digest("hex"));
    await db.update(qtoneWhatsAppSubscriptionsTable)
      .set({ unsubscribedAt: new Date(), updatedAt: new Date() })
      .where(and(inArray(qtoneWhatsAppSubscriptionsTable.phoneHash, hashes), isNull(qtoneWhatsAppSubscriptionsTable.unsubscribedAt)));
    const payoutHashes = optOutPhones.map(phone => createHmac("sha256", sessionSecret)
      .update(`qtone-payout-phone:${phone}`)
      .digest("hex"));
    const matchingPayouts = await db.select({ userId: qtoneCreatorPayoutVerificationsTable.userId })
      .from(qtoneCreatorPayoutVerificationsTable)
      .where(and(
        inArray(qtoneCreatorPayoutVerificationsTable.phoneHash, payoutHashes),
        eq(qtoneCreatorPayoutVerificationsTable.status, "verified"),
      ));
    const creatorUserIds = [...new Set(matchingPayouts.map(({ userId }) => userId))];
    if (creatorUserIds.length) {
      await db.update(qtoneCreatorCommunicationPreferencesTable)
        .set({ whatsappOptIn: false, whatsappConsentedAt: null, updatedAt: new Date() })
        .where(inArray(qtoneCreatorCommunicationPreferencesTable.userId, creatorUserIds));
    }
    req.log.info({ optOutCount: optOutPhones.length }, "Processed WhatsApp opt-out request");
  }
  res.setHeader("Cache-Control", "no-store");
  req.log.info(summary, "Accepted verified WhatsApp webhook delivery");
  res.status(200).json({ received: true });
});

router.post("/qtone/connections/managed-meta-account/callback", async (req, res): Promise<void> => {
  const rawBody = Buffer.isBuffer(req.body) ? req.body : null;
  const appSecret = process.env.META_APP_SECRET;
  if (!rawBody) {
    res.status(400).json({ error: "Expected a raw JSON webhook request body." });
    return;
  }
  if (!appSecret) {
    res.status(503).json({ error: "Meta webhook signature validation is not configured." });
    return;
  }
  if (!verifyInstagramWebhookSignature(rawBody, req.get("x-hub-signature-256"), appSecret)) {
    res.status(401).json({ error: "Invalid Meta webhook signature." });
    return;
  }
  const summary = parseManagedMetaWebhookSummary(rawBody);
  if (!summary) {
    res.status(400).json({ error: "Invalid Managed Meta Account webhook event." });
    return;
  }
  res.setHeader("Cache-Control", "no-store");
  req.log.info(summary, "Accepted verified Managed Meta Account webhook delivery");
  res.status(200).json({ received: true });
});

router.delete("/qtone/me/connections/:connectionId", requireQtoneCreator, async (req, res): Promise<void> => {
  const path = DisconnectQtoneChannelParams.safeParse(req.params);
  if (!path.success) {
    res.status(400).json({ error: "Invalid channel connection." });
    return;
  }
  const creator = res.locals.qtoneCreator as typeof qtoneCreatorsTable.$inferSelect;
  try {
    const [connection] = await db.select({ id: qtoneSocialConnectionsTable.id })
      .from(qtoneSocialConnectionsTable)
      .where(and(
        eq(qtoneSocialConnectionsTable.id, path.data.connectionId),
        eq(qtoneSocialConnectionsTable.creatorId, creator.id),
      ))
      .limit(1);
    if (!connection) {
      res.status(404).json({ error: "Channel connection not found." });
      return;
    }
    await db.delete(qtoneSocialConnectionsTable)
      .where(eq(qtoneSocialConnectionsTable.id, connection.id));
    res.status(204).end();
  } catch (error) {
    req.log.error({ err: error }, "Unable to disconnect QTONE social account");
    res.status(503).json({ error: "The social account could not be disconnected." });
  }
});

async function getFreshAccessToken(
  connection: typeof qtoneSocialConnectionsTable.$inferSelect,
  req: Request,
): Promise<string | null> {
  let currentToken: string;
  try {
    currentToken = decryptProviderSecret(connection.accessTokenCiphertext);
  } catch (error) {
    req.log.error({ err: error, connectionId: connection.id }, "Unable to decrypt QTONE provider token");
    await db.update(qtoneSocialConnectionsTable)
      .set({ status: "reconnect_required", updatedAt: new Date() })
      .where(eq(qtoneSocialConnectionsTable.id, connection.id));
    return null;
  }
  const refreshWindow = connection.provider === "instagram" ? 7 * 24 * 60 * 60 * 1000 : 5 * 60 * 1000;
  if (!connection.expiresAt || connection.expiresAt.getTime() > Date.now() + refreshWindow) {
    return currentToken;
  }
  if (!connection.refreshTokenCiphertext && connection.provider !== "instagram") {
    await db.update(qtoneSocialConnectionsTable)
      .set({ status: "reconnect_required", updatedAt: new Date() })
      .where(eq(qtoneSocialConnectionsTable.id, connection.id));
    return null;
  }
  try {
    const refreshToken = connection.refreshTokenCiphertext
      ? decryptProviderSecret(connection.refreshTokenCiphertext)
      : "";
    const refreshed = await refreshProviderToken(connection.provider, refreshToken, currentToken);
    const expiresAt = refreshed.expiresIn
      ? new Date(Date.now() + refreshed.expiresIn * 1000)
      : connection.expiresAt;
    await db.update(qtoneSocialConnectionsTable)
      .set({
        accessTokenCiphertext: encryptProviderSecret(refreshed.accessToken),
        refreshTokenCiphertext: refreshed.refreshToken
          ? encryptProviderSecret(refreshed.refreshToken)
          : connection.refreshTokenCiphertext,
        expiresAt,
        status: "active",
        updatedAt: new Date(),
      })
      .where(eq(qtoneSocialConnectionsTable.id, connection.id));
    return refreshed.accessToken;
  } catch (error) {
    req.log.warn({ err: error, connectionId: connection.id }, "QTONE provider token refresh failed");
    await db.update(qtoneSocialConnectionsTable)
      .set({ status: "reconnect_required", updatedAt: new Date() })
      .where(eq(qtoneSocialConnectionsTable.id, connection.id));
    return null;
  }
}

router.post("/qtone/me/connections/:connectionId/import", requireQtoneCreator, async (req, res): Promise<void> => {
  const path = ImportQtoneChannelPostsParams.safeParse(req.params);
  if (!path.success) {
    res.status(400).json({ error: "Invalid channel connection." });
    return;
  }
  const creator = res.locals.qtoneCreator as typeof qtoneCreatorsTable.$inferSelect;
  let providerForImport: string | null = null;
  try {
    const [connection] = await db.select().from(qtoneSocialConnectionsTable)
      .where(and(
        eq(qtoneSocialConnectionsTable.id, path.data.connectionId),
        eq(qtoneSocialConnectionsTable.creatorId, creator.id),
      ))
      .limit(1);
    if (!connection) {
      res.status(404).json({ error: "Channel connection not found." });
      return;
    }
    providerForImport = connection.provider;
    if (connection.status !== "active") {
      res.status(409).json({ error: "Reconnect this provider account before importing posts." });
      return;
    }
    if (connection.lastImportedAt &&
        connection.lastImportedAt.getTime() > Date.now() - MIN_IMPORT_INTERVAL_MS) {
      res.status(429).json({ error: "Wait one minute before refreshing this channel again." });
      return;
    }
    const accessToken = await getFreshAccessToken(connection, req);
    if (!accessToken) {
      res.status(409).json({ error: "Reconnect this provider account before importing posts." });
      return;
    }
    const posts = await fetchProviderPosts(
      connection.provider,
      accessToken,
      connection.providerAccountId,
    );
    for (const post of posts) {
      await db.insert(qtoneImportedPostsTable)
        .values({
          creatorId: creator.id,
          connectionId: connection.id,
          provider: connection.provider,
          externalPostId: post.externalPostId,
          title: post.title,
          description: post.description,
          contentType: post.contentType,
          sourceUrl: post.sourceUrl,
          embedUrl: post.embedUrl,
          thumbnailUrl: post.thumbnailUrl,
          publishedAt: post.publishedAt,
        })
        .onConflictDoUpdate({
          target: [
            qtoneImportedPostsTable.connectionId,
            qtoneImportedPostsTable.externalPostId,
          ],
          set: {
            title: post.title,
            description: post.description,
            contentType: post.contentType,
            sourceUrl: post.sourceUrl,
            embedUrl: post.embedUrl,
            thumbnailUrl: post.thumbnailUrl,
            publishedAt: post.publishedAt,
            updatedAt: new Date(),
          },
        });
    }
    // The creator has connected an account they control and explicitly
    // requested an import. Publish only the provider-returned public posts,
    // embedding/linking the original source rather than copying media files.
    const importRows = await db.select().from(qtoneImportedPostsTable)
      .where(and(
        eq(qtoneImportedPostsTable.connectionId, connection.id),
        eq(qtoneImportedPostsTable.state, "available"),
        isNull(qtoneImportedPostsTable.contentId),
      ))
      .orderBy(desc(qtoneImportedPostsTable.importedAt))
      .limit(250);
    for (const importedPost of importRows) {
      if (importedPost.state !== "available" || importedPost.contentId) continue;
      await db.transaction(async (tx) => {
        await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`qtone-youtube:${creator.id}`}))`);
        const [claimed] = await tx.update(qtoneImportedPostsTable)
          .set({ state: "added", updatedAt: new Date() })
          .where(and(
            eq(qtoneImportedPostsTable.id, importedPost.id),
            eq(qtoneImportedPostsTable.creatorId, creator.id),
            eq(qtoneImportedPostsTable.state, "available"),
            isNull(qtoneImportedPostsTable.contentId),
          ))
          .returning();
        if (!claimed) return;
        let [content] = await tx.select().from(qtoneContentTable).where(and(
          eq(qtoneContentTable.creatorId, creator.id),
          eq(qtoneContentTable.sourcePlatform, claimed.provider),
          eq(qtoneContentTable.sourcePostId, claimed.externalPostId),
        )).limit(1);
        if (!content) [content] = await tx.insert(qtoneContentTable).values({
          creatorId: creator.id,
          title: claimed.title,
          description: claimed.description,
          category: connection.provider,
          contentType: claimed.contentType,
          sourcePlatform: claimed.provider,
          sourcePostId: claimed.externalPostId,
          sourceUrl: claimed.sourceUrl,
          embedUrl: claimed.embedUrl,
          sourceThumbnailUrl: claimed.thumbnailUrl,
          sourcePublishedAt: claimed.publishedAt,
          status: "published",
        }).returning();
        if (content) {
          await tx.update(qtoneImportedPostsTable)
            .set({ contentId: content.id, updatedAt: new Date() })
            .where(eq(qtoneImportedPostsTable.id, claimed.id));
        }
      });
    }
    await db.update(qtoneSocialConnectionsTable)
      .set({ lastImportedAt: new Date(), updatedAt: new Date() })
      .where(eq(qtoneSocialConnectionsTable.id, connection.id));
    const imported = await db.select().from(qtoneImportedPostsTable)
      .where(eq(qtoneImportedPostsTable.connectionId, connection.id))
      .orderBy(desc(qtoneImportedPostsTable.publishedAt), desc(qtoneImportedPostsTable.importedAt))
      .limit(50);
    res.setHeader("Cache-Control", "private, no-store");
    res.json(ImportQtoneChannelPostsResponse.parse(imported.map(toImportedPost)));
  } catch (error) {
    req.log.error({ err: error }, "Unable to import QTONE creator posts");
    if (error instanceof FacebookAccessError) {
      await db.update(qtoneSocialConnectionsTable)
        .set({ status: "reconnect_required", updatedAt: new Date() })
        .where(and(
          eq(qtoneSocialConnectionsTable.id, path.data.connectionId),
          eq(qtoneSocialConnectionsTable.creatorId, creator.id),
          eq(qtoneSocialConnectionsTable.provider, "facebook"),
        ));
      res.status(409).json({ error: error.message });
      return;
    }
    if (error instanceof SocialProviderAuthError && providerForImport === "instagram") {
      await db.update(qtoneSocialConnectionsTable)
        .set({ status: "reconnect_required", updatedAt: new Date() })
        .where(and(
          eq(qtoneSocialConnectionsTable.id, path.data.connectionId),
          eq(qtoneSocialConnectionsTable.creatorId, creator.id),
          eq(qtoneSocialConnectionsTable.provider, "instagram"),
        ));
      res.status(409).json({ error: "Reconnect Instagram as the account owner, then import public posts again." });
      return;
    }
    res.status(502).json({ error: "The provider could not return posts right now. Please retry later." });
  }
});

router.get("/qtone/me/imported-posts", requireQtoneCreator, async (req, res): Promise<void> => {
  const creator = res.locals.qtoneCreator as typeof qtoneCreatorsTable.$inferSelect;
  try {
    const posts = await db.select().from(qtoneImportedPostsTable)
      .where(eq(qtoneImportedPostsTable.creatorId, creator.id))
      .orderBy(desc(qtoneImportedPostsTable.publishedAt), desc(qtoneImportedPostsTable.importedAt))
      .limit(150);
    res.setHeader("Cache-Control", "private, no-store");
    res.json(ListQtoneImportedPostsResponse.parse(posts.map(toImportedPost)));
  } catch (error) {
    req.log.error({ err: error }, "Unable to load QTONE imported posts");
    res.status(503).json({ error: "Imported posts could not be loaded." });
  }
});

router.post("/qtone/me/imported-posts/:postId/add", requireQtoneCreator, async (req, res): Promise<void> => {
  const path = AddQtoneImportedPostParams.safeParse(req.params);
  if (!path.success) {
    res.status(400).json({ error: "Invalid imported post." });
    return;
  }
  const creator = res.locals.qtoneCreator as typeof qtoneCreatorsTable.$inferSelect;
  try {
    const [post] = await db.select().from(qtoneImportedPostsTable)
      .where(and(
        eq(qtoneImportedPostsTable.id, path.data.postId),
        eq(qtoneImportedPostsTable.creatorId, creator.id),
      ))
      .limit(1);
    if (!post) {
      res.status(404).json({ error: "Imported post not found." });
      return;
    }
    if (post.state === "added" || post.contentId) {
      res.status(409).json({ error: "This post is already in your QTONE library." });
      return;
    }
    const [content] = await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`qtone-youtube:${creator.id}`}))`);
      const [claimed] = await tx.update(qtoneImportedPostsTable)
        .set({ state: "added", updatedAt: new Date() })
        .where(and(
          eq(qtoneImportedPostsTable.id, post.id),
          eq(qtoneImportedPostsTable.creatorId, creator.id),
          eq(qtoneImportedPostsTable.state, "available"),
        ))
        .returning();
      if (!claimed) throw new Error("Imported post was already added.");
      let [created] = await tx.select().from(qtoneContentTable).where(and(
        eq(qtoneContentTable.creatorId, creator.id),
        eq(qtoneContentTable.sourcePlatform, post.provider),
        eq(qtoneContentTable.sourcePostId, post.externalPostId),
      )).limit(1);
      if (!created) [created] = await tx.insert(qtoneContentTable).values({
        creatorId: creator.id,
        title: post.title.slice(0, 180),
        description: post.description.slice(0, 5000),
        category: creator.primaryCategory,
        contentType: post.contentType,
        sourcePlatform: post.provider,
        sourcePostId: post.externalPostId,
        sourceUrl: post.sourceUrl,
        embedUrl: post.embedUrl,
        sourceThumbnailUrl: post.thumbnailUrl,
        sourcePublishedAt: post.publishedAt,
        status: "published",
      }).returning();
      await tx.update(qtoneImportedPostsTable)
        .set({ contentId: created.id, updatedAt: new Date() })
        .where(eq(qtoneImportedPostsTable.id, post.id));
      return [created];
    });
    res.status(201).json(AddQtoneImportedPostResponse.parse(toQtoneManagedContent(content)));
  } catch (error) {
    if (error instanceof Error && error.message.includes("already added")) {
      res.status(409).json({ error: "This post is already in your QTONE library." });
      return;
    }
    req.log.error({ err: error }, "Unable to add imported post to QTONE library");
    res.status(503).json({ error: "The imported post could not be added." });
  }
});

export default router;
