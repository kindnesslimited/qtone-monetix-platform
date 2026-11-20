import { createHmac } from "node:crypto";
import type { ProviderAccount, ProviderPost, TokenSet } from "./qtone-social-providers";

// Pin a supported Graph version; never use an unversioned Page API.
const GRAPH = "https://graph.facebook.com/v26.0";
export const FACEBOOK_SCOPES = ["pages_show_list", "pages_read_engagement"];

export function facebookConfig() {
  const dedicated = Boolean(process.env.FACEBOOK_APP_ID || process.env.FACEBOOK_APP_SECRET);
  const clientId = dedicated ? process.env.FACEBOOK_APP_ID : process.env.META_APP_ID;
  const clientSecret = dedicated ? process.env.FACEBOOK_APP_SECRET : process.env.META_APP_SECRET;
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

export class FacebookAccessError extends Error {
  constructor() {
    super("Facebook access has expired or required Page permissions were not granted. Reconnect Facebook.");
  }
}

async function graphJson(url: URL, accessToken?: string): Promise<Record<string, any>> {
  const config = facebookConfig();
  if (accessToken && config) {
    url.searchParams.set("appsecret_proof", createHmac("sha256", config.clientSecret).update(accessToken).digest("hex"));
  }
  // Do not propagate provider messages or fetch errors containing tokenized URLs.
  try {
    const response = await fetch(url, {
      headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {},
      signal: AbortSignal.timeout(15_000),
      redirect: "error",
    });
    const body = await response.json() as Record<string, any>;
    if ([10, 102, 190, 200].includes(Number(body.error?.code))) throw new FacebookAccessError();
    if (!response.ok || body.error) throw new Error("Facebook request rejected.");
    return body;
  } catch (error) {
    if (error instanceof FacebookAccessError) throw error;
    throw new Error("Facebook could not authorize this request. Check Page permissions or reconnect.");
  }
}

export function facebookAuthorizationUrl(callback: string, state: string): string {
  const config = facebookConfig();
  if (!config) throw new Error("Facebook app setup is missing.");
  const url = new URL("https://www.facebook.com/v26.0/dialog/oauth");
  url.search = new URLSearchParams({
    client_id: config.clientId, redirect_uri: callback, response_type: "code",
    scope: FACEBOOK_SCOPES.join(","), auth_type: "rerequest", state,
  }).toString();
  return url.toString();
}

export async function exchangeFacebookCode(code: string, callback: string): Promise<TokenSet> {
  const config = facebookConfig();
  if (!config) throw new Error("Facebook app setup is missing.");
  const url = new URL(`${GRAPH}/oauth/access_token`);
  url.search = new URLSearchParams({
    client_id: config.clientId, client_secret: config.clientSecret,
    redirect_uri: callback, code,
  }).toString();
  const short = await graphJson(url);
  if (typeof short.access_token !== "string" || !short.access_token) throw new Error("Facebook did not return a token.");
  const longUrl = new URL(`${GRAPH}/oauth/access_token`);
  longUrl.search = new URLSearchParams({
    client_id: config.clientId, client_secret: config.clientSecret,
    grant_type: "fb_exchange_token", fb_exchange_token: short.access_token,
  }).toString();
  const token = await graphJson(longUrl);
  if (typeof token.access_token !== "string" || !token.access_token) throw new Error("Facebook did not return a long-lived token.");
  const permissions = await graphJson(new URL(`${GRAPH}/me/permissions`), token.access_token);
  const granted = new Set((Array.isArray(permissions.data) ? permissions.data : [])
    .filter((permission: any) => permission.status === "granted").map((permission: any) => permission.permission));
  if (!FACEBOOK_SCOPES.every(scope => granted.has(scope))) throw new FacebookAccessError();
  return {
    accessToken: token.access_token, refreshToken: null,
    expiresIn: Number.isFinite(Number(token.expires_in)) && Number(token.expires_in) > 0 ? Number(token.expires_in) : null,
    scopes: FACEBOOK_SCOPES,
  };
}

export async function fetchFacebookIdentity(accessToken: string): Promise<ProviderAccount> {
  const url = new URL(`${GRAPH}/me`);
  url.searchParams.set("fields", "id,name");
  const identity = await graphJson(url, accessToken);
  if (!/^\d+$/.test(identity.id ?? "")) throw new Error("Facebook did not return an account.");
  return {
    providerAccountId: `pending:${identity.id}`,
    username: identity.id, displayName: identity.name || "Facebook account",
    profileUrl: "https://www.facebook.com/", avatarUrl: null, scopes: FACEBOOK_SCOPES,
  };
}

export type FacebookManagedPage = {
  id: string; name: string; category: string | null; profileUrl: string; accessToken: string;
};

export async function fetchFacebookPages(accessToken: string): Promise<FacebookManagedPage[]> {
  const pages: FacebookManagedPage[] = [];
  let after = "";
  for (let batch = 0; batch < 10; batch++) {
    const url = new URL(`${GRAPH}/me/accounts`);
    url.search = new URLSearchParams({ fields: "id,name,category,access_token,tasks,is_published", limit: "100", ...(after ? { after } : {}) }).toString();
    const body = await graphJson(url, accessToken);
    for (const page of Array.isArray(body.data) ? body.data : []) {
      if (!/^\d{1,40}$/.test(page.id ?? "") || page.is_published !== true || typeof page.access_token !== "string" || !page.access_token) continue;
      pages.push({
        id: page.id, name: String(page.name || "Facebook Page").slice(0, 200),
        category: typeof page.category === "string" ? page.category : null,
        profileUrl: `https://www.facebook.com/${page.id}`, accessToken: page.access_token,
      });
    }
    const cursor = body.paging?.cursors?.after;
    if (!body.paging?.next || typeof cursor !== "string" || cursor === after) break;
    after = cursor;
  }
  return pages;
}

function publicFacebookUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && ["www.facebook.com", "facebook.com"].includes(url.hostname) &&
      !url.username && !url.password && !url.port &&
      !url.searchParams.has("access_token") && !url.searchParams.has("appsecret_proof") ? url.toString() : null;
  } catch { return null; }
}

function facebookThumbnail(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password && !url.port &&
      (url.hostname.endsWith(".fbcdn.net") || url.hostname.endsWith(".fbsbx.com")) ? url.toString() : null;
  } catch { return null; }
}

export async function fetchFacebookPosts(accessToken: string, pageId: string): Promise<ProviderPost[]> {
  if (!/^\d{1,40}$/.test(pageId)) throw new Error("Select a Facebook Page first.");
  const posts: ProviderPost[] = [];
  let after = "";
  for (let batch = 0; batch < 5; batch++) {
    const url = new URL(`${GRAPH}/${pageId}/posts`);
    url.search = new URLSearchParams({
      fields: "id,message,created_time,permalink_url,is_published,is_hidden,privacy,attachments{media_type,type,media,subattachments}",
      limit: "50", ...(after ? { after } : {}),
    }).toString();
    const body = await graphJson(url, accessToken);
    for (const post of Array.isArray(body.data) ? body.data : []) {
      const sourceUrl = publicFacebookUrl(post.permalink_url);
      // Only Page-owned, published, non-hidden posts; never audience-restricted posts.
      if (!sourceUrl || typeof post.id !== "string" || !post.id.startsWith(`${pageId}_`) ||
          post.is_published !== true || post.is_hidden === true ||
          (post.privacy?.value && post.privacy.value !== "EVERYONE")) continue;
      const attachments = Array.isArray(post.attachments?.data) ? post.attachments.data : [];
      const media = attachments.flatMap((a: any) => [a, ...(Array.isArray(a.subattachments?.data) ? a.subattachments.data : [])]);
      const video = media.some((a: any) => /video/i.test(`${a.media_type} ${a.type}`));
      const description = typeof post.message === "string" ? post.message.slice(0, 5000) : "";
      const plugin = new URL(`https://www.facebook.com/plugins/${video ? "video" : "post"}.php`);
      plugin.searchParams.set("href", sourceUrl);
      plugin.searchParams.set("show_text", "true");
      const timestamp = typeof post.created_time === "string" ? new Date(post.created_time) : null;
      posts.push({
        externalPostId: post.id, title: description.split(/\r?\n/)[0]?.trim().slice(0, 180) || (video ? "Facebook video" : "Facebook Page post"),
        description, contentType: video ? "video" : attachments.length ? "image" : "text",
        sourceUrl, embedUrl: plugin.toString(), thumbnailUrl: facebookThumbnail(media[0]?.media?.image?.src),
        publishedAt: timestamp && Number.isFinite(timestamp.getTime()) ? timestamp : null,
      });
    }
    const cursor = body.paging?.cursors?.after;
    if (!body.paging?.next || typeof cursor !== "string" || cursor === after) break;
    after = cursor;
  }
  return posts;
}
