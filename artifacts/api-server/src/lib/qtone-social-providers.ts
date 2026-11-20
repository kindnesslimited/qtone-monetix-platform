import { createHash, createDecipheriv, createCipheriv, hkdfSync, randomBytes } from "node:crypto";
import type { QtoneSocialProvider } from "@workspace/db";
import { facebookConfig, facebookAuthorizationUrl, exchangeFacebookCode, fetchFacebookIdentity, fetchFacebookPosts } from "./qtone-facebook";

const PUBLIC_ORIGIN = (process.env.QTONE_PUBLIC_ORIGIN ?? "https://qtone.info").replace(/\/+$/, "");
const GOOGLE_SCOPE = "https://www.googleapis.com/auth/youtube.readonly";

export type ProviderAccount = {
  providerAccountId: string;
  username: string;
  displayName: string;
  profileUrl: string;
  avatarUrl: string | null;
  scopes: string[];
};

export type ProviderPost = {
  externalPostId: string;
  title: string;
  description: string;
  contentType: "video" | "short_video" | "image" | "audio" | "text";
  sourceUrl: string;
  embedUrl: string | null;
  thumbnailUrl: string | null;
  publishedAt: Date | null;
};

export type TokenSet = {
  accessToken: string;
  refreshToken: string | null;
  expiresIn: number | null;
  scopes: string[];
};

type ProviderConfig = {
  clientId: string;
  clientSecret: string;
};

export function instagramConfig(
  env: Record<string, string | undefined> = process.env,
): ProviderConfig | null {
  // Instagram Login has its own credentials. The parent Meta/Facebook app ID
  // is not interchangeable, even when both products belong to the same app.
  const clientId = env.INSTAGRAM_APP_ID?.trim();
  const clientSecret = env.INSTAGRAM_APP_SECRET?.trim();
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

function configFor(provider: QtoneSocialProvider): ProviderConfig | null {
  if (provider === "facebook") return facebookConfig();
  if (provider === "instagram") return instagramConfig();
  const envKeys = provider === "youtube"
    ? ["YOUTUBE_CLIENT_ID", "YOUTUBE_CLIENT_SECRET"]
    : provider === "tiktok"
      ? ["TIKTOK_CLIENT_KEY", "TIKTOK_CLIENT_SECRET"]
      : provider === "x"
        ? ["X_CLIENT_ID", "X_CLIENT_SECRET"]
        : ["SNAPCHAT_CLIENT_ID", "SNAPCHAT_CLIENT_SECRET"];
  const clientId = process.env[envKeys[0]]?.trim();
  const clientSecret = process.env[envKeys[1]]?.trim();
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

export function isProviderConfigured(provider: QtoneSocialProvider): boolean {
  return Boolean(configFor(provider) && process.env.SESSION_SECRET);
}

export function providerApprovalNote(provider: QtoneSocialProvider): string {
  switch (provider) {
    case "youtube":
      return "Enable YouTube Data API v3 and complete Google OAuth consent verification before inviting the public.";
    case "instagram":
      return "Use the Instagram App ID and secret from Instagram API setup with Instagram Login, not the parent Meta App ID. Professional Creator/Business accounts only; external creators may require Advanced Access and App Review.";
    case "tiktok":
      return "Requires TikTok Login Kit and Display API approval for user.info.basic and video.list.";
    case "facebook":
      return "Connect Pages you manage, choose a Page, and import public posts. Meta must grant pages_show_list and pages_read_engagement for public creators.";
    case "x":
      return "X requires creator OAuth and read-only tweet.read/users.read access. API reads are pay-per-use; set a spending limit first. Importing posts is manual to avoid unexpected usage.";
    case "snapchat":
      return "Snap Public Profile API is allowlist-only. An administrator must obtain Snap approval and configure the OAuth app; creators then authorize their public profile. Only official, publicly embeddable Spotlight posts are imported.";
  }
}

function redirectUri(provider: QtoneSocialProvider): string {
  return `${PUBLIC_ORIGIN}/api/qtone/connections/${provider}/callback`;
}

export function makeAuthorizationUrl(
  provider: QtoneSocialProvider,
  state: string,
  codeVerifier?: string,
): string {
  const config = configFor(provider);
  if (!config || !process.env.SESSION_SECRET) {
    throw new Error("Provider developer-app configuration is unavailable.");
  }
  const callback = redirectUri(provider);
  if (provider === "facebook") return facebookAuthorizationUrl(callback, state);

  if (provider === "x") {
    if (!codeVerifier) throw new Error("X authorization requires a PKCE verifier.");
    const challenge = createHash("sha256").update(codeVerifier).digest("base64url");
    const url = new URL("https://x.com/i/oauth2/authorize");
    url.search = new URLSearchParams({
      response_type: "code",
      client_id: config.clientId,
      redirect_uri: callback,
      scope: "tweet.read users.read offline.access",
      state,
      code_challenge: challenge,
      code_challenge_method: "S256",
    }).toString();
    return url.toString();
  }

  if (provider === "snapchat") {
    const url = new URL("https://accounts.snapchat.com/login/oauth2/authorize");
    url.search = new URLSearchParams({
      response_type: "code",
      client_id: config.clientId,
      redirect_uri: callback,
      scope: "snapchat-profile-api",
      state,
    }).toString();
    return url.toString();
  }

  if (provider === "youtube") {
    const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    url.search = new URLSearchParams({
      client_id: config.clientId,
      redirect_uri: callback,
      response_type: "code",
      scope: GOOGLE_SCOPE,
      access_type: "offline",
      include_granted_scopes: "true",
      prompt: "select_account consent",
      state,
    }).toString();
    return url.toString();
  }

  if (provider === "instagram") {
    const url = new URL("https://www.instagram.com/oauth/authorize");
    url.search = new URLSearchParams({
      client_id: config.clientId,
      redirect_uri: callback,
      response_type: "code",
      scope: "instagram_business_basic",
      force_reauth: "true",
      state,
    }).toString();
    return url.toString();
  }

  const url = new URL("https://www.tiktok.com/v2/auth/authorize/");
  url.search = new URLSearchParams({
    client_key: config.clientId,
    redirect_uri: callback,
    response_type: "code",
    scope: "user.info.basic,video.list",
    disable_auto_auth: "1",
    state,
  }).toString();
  return url.toString();
}

function encryptionKey(): Buffer {
  const secret = process.env.SESSION_SECRET;
  if (!secret) throw new Error("QTONE token encryption is not configured.");
  return Buffer.from(hkdfSync(
    "sha256",
    Buffer.from(secret, "utf8"),
    Buffer.from("qtone-social-token-encryption", "utf8"),
    Buffer.from("v1", "utf8"),
    32,
  ));
}

export function encryptProviderSecret(value: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return [iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), ciphertext.toString("base64url")].join(".");
}

export function decryptProviderSecret(value: string): string {
  const [ivPart, tagPart, ciphertextPart] = value.split(".");
  if (!ivPart || !tagPart || !ciphertextPart) throw new Error("Stored provider token is invalid.");
  const decipher = createDecipheriv(
    "aes-256-gcm",
    encryptionKey(),
    Buffer.from(ivPart, "base64url"),
  );
  decipher.setAuthTag(Buffer.from(tagPart, "base64url"));
  return Buffer.concat([
    decipher.update(Buffer.from(ciphertextPart, "base64url")),
    decipher.final(),
  ]).toString("utf8");
}

export function hashOAuthState(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function makeOAuthState(): string {
  return randomBytes(32).toString("base64url");
}

export function makeOAuthCodeVerifier(): string {
  return randomBytes(32).toString("base64url");
}

function readString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function snapchatUsernameFromProfileUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || !["snapchat.com", "www.snapchat.com"].includes(url.hostname.toLowerCase())) return null;
    const match = url.pathname.match(/^\/(?:add\/|@)([A-Za-z0-9._-]{1,64})\/?$/);
    return match?.[1] ?? null;
  } catch {
    return null;
  }
}

function readDate(value: unknown): Date | null {
  if (typeof value !== "string" || !value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function safeProviderUrl(value: unknown, hosts: string[]): string | null {
  if (typeof value !== "string" || value.length > 2048) return null;
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase();
    const allowedHost = hosts.some((rule) => rule.startsWith("*.")
      ? host.endsWith(rule.slice(1))
      : host === rule);
    return url.protocol === "https:" && allowedHost &&
      !url.username && !url.password ? url.toString() : null;
  } catch {
    return null;
  }
}

async function fetchProviderJson(url: string, init?: RequestInit): Promise<Record<string, any>> {
  const response = await fetch(url, { ...init, signal: AbortSignal.timeout(15_000) });
  const body = await response.json().catch(() => null) as Record<string, any> | null;
  // TikTok returns an error envelope even on success: { error: { code: "ok" } }.
  // OAuth errors (strings) and genuine provider errors must still fail closed.
  const providerError = body?.error;
  const successEnvelope = providerError && typeof providerError === "object" && providerError.code === "ok";
  if (!response.ok || !body || (providerError && !successEnvelope) || body.request_status === "ERROR") {
    if (response.status === 401 || response.status === 403 ||
        (response.status === 400 && Number(providerError?.code) === 190)) {
      throw new SocialProviderAuthError();
    }
    throw new Error("The social provider did not accept the request.");
  }
  return body;
}

export class SocialProviderAuthError extends Error {
  constructor() {
    super("The social provider needs a fresh authorization.");
    this.name = "SocialProviderAuthError";
  }
}

function tokenSet(body: Record<string, any>, defaultScopes: string[] = []): TokenSet {
  const accessToken = readString(body.access_token);
  if (!accessToken) throw new Error("The provider did not return an access token.");
  const scopeValue = readString(body.scope);
  return {
    accessToken,
    refreshToken: readString(body.refresh_token) || null,
    expiresIn: Number.isFinite(Number(body.expires_in)) ? Number(body.expires_in) : null,
    scopes: scopeValue ? scopeValue.split(/[ ,]+/).filter(Boolean) : defaultScopes,
  };
}

export async function exchangeAuthorizationCode(
  provider: QtoneSocialProvider,
  code: string,
  codeVerifier?: string,
): Promise<TokenSet> {
  const config = configFor(provider);
  if (!config) throw new Error("Provider developer-app configuration is unavailable.");
  const callback = redirectUri(provider);
  if (provider === "facebook") return exchangeFacebookCode(code, callback);

  if (provider === "x") {
    if (!codeVerifier) throw new Error("X authorization is missing its PKCE verifier.");
    const form = new URLSearchParams({
      grant_type: "authorization_code",
      client_id: config.clientId,
      code,
      redirect_uri: callback,
      code_verifier: codeVerifier,
    });
    const auth = Buffer.from(`${config.clientId}:${config.clientSecret}`).toString("base64");
    return tokenSet(await fetchProviderJson("https://api.x.com/2/oauth2/token", {
      method: "POST",
      headers: {
        Authorization: `Basic ${auth}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: form,
    }), ["tweet.read", "users.read", "offline.access"]);
  }

  if (provider === "snapchat") {
    const form = new URLSearchParams({
      grant_type: "authorization_code",
      client_id: config.clientId,
      client_secret: config.clientSecret,
      code,
      redirect_uri: callback,
    });
    return tokenSet(await fetchProviderJson("https://accounts.snapchat.com/login/oauth2/access_token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form,
    }), ["snapchat-profile-api"]);
  }

  if (provider === "youtube") {
    const form = new URLSearchParams({
      code,
      client_id: config.clientId,
      client_secret: config.clientSecret,
      redirect_uri: callback,
      grant_type: "authorization_code",
    });
    return tokenSet(await fetchProviderJson("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form,
    }), [GOOGLE_SCOPE]);
  }

  if (provider === "instagram") {
    const form = new URLSearchParams({
      client_id: config.clientId,
      client_secret: config.clientSecret,
      grant_type: "authorization_code",
      redirect_uri: callback,
      code,
    });
    const shortToken = tokenSet(await fetchProviderJson("https://api.instagram.com/oauth/access_token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form,
    }), ["instagram_business_basic"]);
    const url = new URL("https://graph.instagram.com/access_token");
    url.search = new URLSearchParams({
      grant_type: "ig_exchange",
      client_secret: config.clientSecret,
      access_token: shortToken.accessToken,
    }).toString();
    const longToken = tokenSet(await fetchProviderJson(url.toString()), shortToken.scopes);
    return { ...longToken, refreshToken: null };
  }

  const form = new URLSearchParams({
    client_key: config.clientId,
    client_secret: config.clientSecret,
    code,
    grant_type: "authorization_code",
    redirect_uri: callback,
  });
  return tokenSet(await fetchProviderJson("https://open.tiktokapis.com/v2/oauth/token/", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: form,
  }), ["user.info.basic", "video.list"]);
}

export async function refreshProviderToken(
  provider: QtoneSocialProvider,
  refreshToken: string,
  accessToken: string,
): Promise<TokenSet> {
  const config = configFor(provider);
  if (!config) throw new Error("Provider developer-app configuration is unavailable.");

  if (provider === "facebook") throw new Error("Reconnect Facebook to renew Page access.");
  if (provider === "youtube") {
    const form = new URLSearchParams({
      client_id: config.clientId,
      client_secret: config.clientSecret,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    });
    const refreshed = tokenSet(await fetchProviderJson("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form,
    }), [GOOGLE_SCOPE]);
    return { ...refreshed, refreshToken };
  }

  if (provider === "instagram") {
    const url = new URL("https://graph.instagram.com/refresh_access_token");
    url.search = new URLSearchParams({
      grant_type: "ig_refresh_token",
      access_token: accessToken,
    }).toString();
    const refreshed = tokenSet(await fetchProviderJson(url.toString()), ["instagram_business_basic"]);
    return { ...refreshed, refreshToken: null };
  }

  if (provider === "x" || provider === "snapchat") {
    const form = new URLSearchParams({
      grant_type: "refresh_token",
      client_id: config.clientId,
      refresh_token: refreshToken,
    });
    const headers: Record<string, string> = {
      "Content-Type": "application/x-www-form-urlencoded",
    };
    const endpoint = provider === "x"
      ? "https://api.x.com/2/oauth2/token"
      : "https://accounts.snapchat.com/login/oauth2/access_token";
    if (provider === "x") {
      headers.Authorization = `Basic ${Buffer.from(`${config.clientId}:${config.clientSecret}`).toString("base64")}`;
    } else {
      form.set("client_secret", config.clientSecret);
    }
    const refreshed = tokenSet(await fetchProviderJson(endpoint, {
      method: "POST",
      headers,
      body: form,
    }), provider === "x" ? ["tweet.read", "users.read", "offline.access"] : ["snapchat-profile-api"]);
    return { ...refreshed, refreshToken: refreshed.refreshToken ?? refreshToken };
  }

  const form = new URLSearchParams({
    client_key: config.clientId,
    client_secret: config.clientSecret,
    grant_type: "refresh_token",
    refresh_token: refreshToken,
  });
  const refreshed = tokenSet(await fetchProviderJson("https://open.tiktokapis.com/v2/oauth/token/", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: form,
  }), ["user.info.basic", "video.list"]);
  return refreshed;
}

export async function fetchProviderAccount(
  provider: QtoneSocialProvider,
  accessToken: string,
  profileUrl?: string | null,
): Promise<ProviderAccount> {
  if (provider === "facebook") return fetchFacebookIdentity(accessToken);
  if (provider === "x") {
    const url = new URL("https://api.x.com/2/users/me");
    url.searchParams.set("user.fields", "profile_image_url");
    const body = await fetchProviderJson(url.toString(), {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const user = body.data ?? {};
    const id = readString(user.id);
    const username = readString(user.username);
    if (!id || !username) throw new Error("X did not return an authorized account.");
    return {
      providerAccountId: id,
      username,
      displayName: readString(user.name) || username,
      profileUrl: `https://x.com/${encodeURIComponent(username)}`,
      avatarUrl: safeProviderUrl(user.profile_image_url, ["pbs.twimg.com"]),
      scopes: ["tweet.read", "users.read", "offline.access"],
    };
  }
  if (provider === "snapchat") {
    const username = snapchatUsernameFromProfileUrl(profileUrl);
    if (!username) throw new Error("Add your public Snapchat profile link to your QTONE profile before connecting.");
    const url = new URL("https://businessapi.snapchat.com/public/v1/public_profiles/search");
    url.searchParams.set("query", username);
    url.searchParams.set("limit", "10");
    const body = await fetchProviderJson(url.toString(), {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const records = Array.isArray(body.public_profiles)
      ? body.public_profiles
      : Array.isArray(body.data?.public_profiles)
        ? body.data.public_profiles
        : Array.isArray(body.profiles)
          ? body.profiles
          : [];
    const profiles = records.map((item: any) => item.public_profile ?? item.profile ?? item);
    const matched = profiles.find((item: any) =>
      readString(item.snap_user_name ?? item.username).toLowerCase() === username.toLowerCase(),
    ) ?? (profiles.length === 1 ? profiles[0] : null);
    const id = readString(matched?.profile_id ?? matched?.id);
    const matchedUsername = readString(matched?.snap_user_name ?? matched?.username) || username;
    if (!id || matchedUsername.toLowerCase() !== username.toLowerCase()) {
      throw new Error("Snap could not verify that public profile. Check the Snapchat link and Public Profile API access.");
    }
    return {
      providerAccountId: id,
      username: matchedUsername,
      displayName: readString(matched?.display_name) || matchedUsername,
      profileUrl: `https://www.snapchat.com/add/${encodeURIComponent(matchedUsername)}`,
      avatarUrl: safeProviderUrl(
        matched?.logo_urls?.medium ?? matched?.logo_urls?.small ?? matched?.logo_url,
        ["*.sc-cdn.net"],
      ),
      scopes: ["snapchat-profile-api"],
    };
  }
  if (provider === "youtube") {
    const url = new URL("https://www.googleapis.com/youtube/v3/channels");
    url.search = new URLSearchParams({
      part: "snippet",
      mine: "true",
      maxResults: "1",
    }).toString();
    const body = await fetchProviderJson(url.toString(), {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const channel = Array.isArray(body.items) ? body.items[0] : null;
    const id = readString(channel?.id);
    const snippet = channel?.snippet ?? {};
    if (!id) throw new Error("No YouTube channel was returned for this account.");
    return {
      providerAccountId: id,
      username: readString(snippet.customUrl) || id,
      displayName: readString(snippet.title) || "YouTube channel",
      profileUrl: `https://www.youtube.com/channel/${encodeURIComponent(id)}`,
      avatarUrl: safeProviderUrl(snippet.thumbnails?.default?.url, ["yt3.ggpht.com", "yt3.googleusercontent.com"]),
      scopes: [GOOGLE_SCOPE],
    };
  }

  if (provider === "instagram") {
    const url = new URL("https://graph.instagram.com/me");
    url.search = new URLSearchParams({
      fields: "id,username,account_type,profile_picture_url",
      access_token: accessToken,
    }).toString();
    const body = await fetchProviderJson(url.toString());
    const id = readString(body.id);
    const username = readString(body.username);
    if (!id || !username || !["BUSINESS", "CREATOR", "MEDIA_CREATOR"].includes(readString(body.account_type).toUpperCase())) {
      throw new Error("Connect an Instagram professional creator or business account.");
    }
    return {
      providerAccountId: id,
      username,
      displayName: username,
      profileUrl: `https://www.instagram.com/${encodeURIComponent(username)}/`,
      avatarUrl: safeProviderUrl(body.profile_picture_url, [
        "*.cdninstagram.com",
      ]),
      scopes: ["instagram_business_basic"],
    };
  }

  const url = new URL("https://open.tiktokapis.com/v2/user/info/");
  // user.info.basic does not grant username/profile-deep-link access.
  url.searchParams.set("fields", "open_id,display_name,avatar_url");
  const body = await fetchProviderJson(url.toString(), {
    method: "GET",
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });
  const user = body.data?.user ?? {};
  const id = readString(user.open_id);
  if (!id) throw new Error("TikTok did not return a creator account.");
  const displayName = readString(user.display_name) || "TikTok creator";
  return {
    providerAccountId: id,
    username: displayName,
    displayName,
    // A display name is not a handle; never invent an @profile URL from it.
    profileUrl: "https://www.tiktok.com/",
    avatarUrl: safeProviderUrl(user.avatar_url, ["p16-sign-va.tiktokcdn.com", "p16-sign.tiktokcdn-us.com"]),
    scopes: ["user.info.basic", "video.list"],
  };
}

export async function fetchProviderPosts(
  provider: QtoneSocialProvider,
  accessToken: string,
  accountId: string,
): Promise<ProviderPost[]> {
  if (provider === "facebook") return fetchFacebookPosts(accessToken, accountId);
  if (provider === "x") {
    const url = new URL(`https://api.x.com/2/users/${encodeURIComponent(accountId)}/tweets`);
    url.search = new URLSearchParams({
      max_results: "100",
      exclude: "replies,retweets",
      "tweet.fields": "created_at,attachments,author_id",
      expansions: "attachments.media_keys,author_id",
      "media.fields": "type,preview_image_url,url",
      "user.fields": "username",
    }).toString();
    const body = await fetchProviderJson(url.toString(), {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const users = Array.isArray(body.includes?.users) ? body.includes.users : [];
    const media = Array.isArray(body.includes?.media) ? body.includes.media : [];
    const mediaByKey = new Map(media.map((item: any) => [readString(item.media_key), item]));
    return (Array.isArray(body.data) ? body.data : []).flatMap((item: any) => {
      const id = readString(item.id);
      if (!/^\d+$/.test(id)) return [];
      const author = users.find((user: any) => readString(user.id) === readString(item.author_id));
      const username = readString(author?.username);
      const sourceUrl = username
        ? `https://x.com/${encodeURIComponent(username)}/status/${id}`
        : `https://x.com/i/web/status/${id}`;
      const attached = Array.isArray(item.attachments?.media_keys)
        ? item.attachments.media_keys.map((key: string) => mediaByKey.get(key)).filter(Boolean)
        : [];
      const firstMedia = attached[0] as Record<string, any> | undefined;
      const mediaType = readString(firstMedia?.type).toLowerCase();
      const contentType = mediaType === "video" || mediaType === "animated_gif"
        ? "video" as const
        : mediaType === "photo"
          ? "image" as const
          : "text" as const;
      const text = readString(item.text).slice(0, 5000);
      const title = text.split(/\r?\n/)[0]?.trim().slice(0, 180) || "X post";
      return [{
        externalPostId: id,
        title,
        description: text,
        contentType,
        sourceUrl,
        embedUrl: null,
        thumbnailUrl: safeProviderUrl(firstMedia?.preview_image_url ?? firstMedia?.url, [
          "pbs.twimg.com",
          "video.twimg.com",
        ]),
        publishedAt: readDate(item.created_at),
      }];
    });
  }
  if (provider === "snapchat") {
    const url = new URL(`https://businessapi.snapchat.com/v1/public_profiles/${encodeURIComponent(accountId)}/spotlights`);
    url.searchParams.set("limit", "100");
    const body = await fetchProviderJson(url.toString(), {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const records = Array.isArray(body.spotlights) ? body.spotlights : [];
    return records.flatMap((item: any) => {
      const spotlight = item.spotlight ?? item;
      const id = readString(spotlight.id);
      if (!/^[A-Za-z0-9_-]{5,200}$/.test(id) || readString(spotlight.status).toUpperCase() !== "LIVE") return [];
      const sourceUrl = `https://www.snapchat.com/spotlight/${encodeURIComponent(id)}`;
      const caption = readString(spotlight.caption).slice(0, 5000);
      return [{
        externalPostId: id,
        title: readString(spotlight.title).slice(0, 180) || caption.split(/\r?\n/)[0]?.slice(0, 180) || "Snapchat Spotlight",
        description: caption,
        contentType: "short_video" as const,
        sourceUrl,
        embedUrl: `https://www.snapchat.com/spotlight/${encodeURIComponent(id)}/embed`,
        thumbnailUrl: safeProviderUrl(spotlight.thumbnail_url, ["*.sc-cdn.net"]),
        publishedAt: readDate(spotlight.created_at),
      }];
    });
  }
  if (provider === "youtube") {
    const channelUrl = new URL("https://www.googleapis.com/youtube/v3/channels");
    channelUrl.search = new URLSearchParams({
      part: "contentDetails",
      id: accountId,
      maxResults: "1",
    }).toString();
    const channelBody = await fetchProviderJson(channelUrl.toString(), {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const uploadList = readString(channelBody.items?.[0]?.contentDetails?.relatedPlaylists?.uploads);
    if (!uploadList) return [];

    const playlistUrl = new URL("https://www.googleapis.com/youtube/v3/playlistItems");
    playlistUrl.search = new URLSearchParams({
      part: "snippet,contentDetails",
      playlistId: uploadList,
      maxResults: "50",
    }).toString();
    const playlistBody = await fetchProviderJson(playlistUrl.toString(), {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const ids = (Array.isArray(playlistBody.items) ? playlistBody.items : [])
      .map((item: any) => readString(item.contentDetails?.videoId || item.snippet?.resourceId?.videoId))
      .filter((id: string) => /^[A-Za-z0-9_-]{11}$/.test(id));
    if (ids.length === 0) return [];

    const videosUrl = new URL("https://www.googleapis.com/youtube/v3/videos");
    videosUrl.search = new URLSearchParams({
      part: "snippet,status",
      id: ids.join(","),
      maxResults: "50",
    }).toString();
    const videosBody = await fetchProviderJson(videosUrl.toString(), {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    return (Array.isArray(videosBody.items) ? videosBody.items : [])
      .filter((item: any) => item.status?.privacyStatus === "public")
      .map((item: any) => {
        const id = readString(item.id);
        const snippet = item.snippet ?? {};
        return {
          externalPostId: id,
          title: readString(snippet.title) || "YouTube video",
          description: readString(snippet.description).slice(0, 5000),
          contentType: "video" as const,
          sourceUrl: `https://www.youtube.com/watch?v=${encodeURIComponent(id)}`,
          embedUrl: `https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}`,
          thumbnailUrl: safeProviderUrl(
            snippet.thumbnails?.maxres?.url ?? snippet.thumbnails?.high?.url ??
              snippet.thumbnails?.medium?.url ?? snippet.thumbnails?.default?.url,
            ["i.ytimg.com"],
          ),
          publishedAt: readDate(snippet.publishedAt),
        };
      });
  }

  if (provider === "instagram") {
    const url = new URL(`https://graph.instagram.com/${encodeURIComponent(accountId)}/media`);
    url.search = new URLSearchParams({
      fields: "id,caption,media_type,permalink,thumbnail_url,media_url,timestamp",
      limit: "50",
      access_token: accessToken,
    }).toString();
    const body = await fetchProviderJson(url.toString());
    return (Array.isArray(body.data) ? body.data : []).flatMap((item: any) => {
      const sourceUrl = safeProviderUrl(item.permalink, ["instagram.com", "www.instagram.com"]);
      const id = readString(item.id);
      if (!sourceUrl || !id) return [];
      const mediaType = readString(item.media_type).toUpperCase();
      const contentType = mediaType === "VIDEO" ? "video" : "image";
      const path = new URL(sourceUrl).pathname.replace(/\/+$/, "");
      const embedUrl = `https://www.instagram.com${path}/embed/`;
      const description = readString(item.caption).slice(0, 5000);
      return [{
        externalPostId: id,
        title: description.split(/\r?\n/)[0]?.trim().slice(0, 180) ||
          (contentType === "video" ? "Instagram video" : "Instagram post"),
        description,
        contentType,
        sourceUrl,
        embedUrl,
        thumbnailUrl: safeProviderUrl(item.thumbnail_url ?? item.media_url, [
          "*.cdninstagram.com",
        ]),
        publishedAt: readDate(item.timestamp),
      }];
    });
  }

  const url = new URL("https://open.tiktokapis.com/v2/video/list/");
  url.searchParams.set("fields", "id,title,video_description,create_time,cover_image_url,share_url,embed_link");
  const body = await fetchProviderJson(url.toString(), {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ max_count: 20 }),
  });
  return (Array.isArray(body.data?.videos) ? body.data.videos : []).flatMap((item: any) => {
    const id = readString(item.id);
    const sourceUrl = safeProviderUrl(item.share_url, ["www.tiktok.com", "m.tiktok.com"]);
    if (!id || !sourceUrl) return [];
    const embedUrl = safeProviderUrl(item.embed_link, ["www.tiktok.com"]);
    const description = readString(item.video_description).slice(0, 5000);
    const title = readString(item.title).slice(0, 180) || description.split(/\r?\n/)[0]?.slice(0, 180) || "TikTok video";
    return [{
      externalPostId: id,
      title,
      description,
      contentType: "short_video" as const,
      sourceUrl,
      embedUrl,
      thumbnailUrl: safeProviderUrl(item.cover_image_url, [
        "*.tiktokcdn.com",
        "*.tiktokcdn-us.com",
      ]),
      publishedAt: typeof item.create_time === "number"
        ? new Date(item.create_time * 1000)
        : null,
    }];
  });
}

export function callbackRedirect(
  provider: QtoneSocialProvider,
  result: string,
  connectionId?: string,
  market: "qtone" | "monetix" = "qtone",
  returnPath = "/studio",
): string {
  const origin = market === "monetix" ? "https://monetix.it" : PUBLIC_ORIGIN;
  const safePath = returnPath.startsWith("/") && !returnPath.startsWith("//") ? returnPath : "/studio";
  const url = new URL(safePath, origin);
  url.searchParams.set("connection", result);
  url.searchParams.set("provider", provider);
  if (connectionId) url.searchParams.set("connectionId", connectionId);
  return url.toString();
}

export function callbackRedirectUri(provider: QtoneSocialProvider): string {
  return redirectUri(provider);
}
