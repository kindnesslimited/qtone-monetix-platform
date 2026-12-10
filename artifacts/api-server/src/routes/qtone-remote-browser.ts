import { Router, type IRouter, type Request, type Response } from "express";
import { createHash } from "node:crypto";
import {
  StartQtoneRemoteBrowserSessionBody,
  StartQtoneRemoteBrowserSessionResponse,
  CloseQtoneRemoteBrowserSessionParams,
  GetQtoneBrowserDownloadParams,
} from "@workspace/api-zod";
import { guestBrowserOwnerId } from "../lib/remote-browser-guest";
import { resolvePlatformMarket } from "../lib/platform-market";
import {
  getQtoneCreatorForUser,
  getQtoneUserId,
  isQtoneSameOriginRequest,
} from "../lib/qtone-auth";
import {
  closeRemoteBrowserSession,
  getRemoteBrowserViewerHtml,
  getRemoteBrowserLaunch,
  getRemoteBrowserDownload,
  handleRemoteBrowserWebSocketUpgrade,
  remoteBrowserViewerCookieName,
  remoteBrowserViewerCookiePath,
  RemoteBrowserError,
  prepareRemoteBrowserSession,
  ownsPreparedBrowserSession,
} from "../lib/remote-browser-replit";
import { authorizeCentralOperator } from "../lib/central-social-browser";

const router: IRouter = Router();
const sessionIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const VIEWER_COOKIE_MAX_AGE_MS = 365 * 24 * 60 * 60 * 1000;

function viewerCookieOptions(req: Request, sessionId: string, clearing = false) {
  const protocol = req.get("x-forwarded-proto")?.split(",")[0]?.trim() ?? req.protocol;
  return {
    httpOnly: true,
    secure: protocol === "https",
    sameSite: "strict" as const,
    path: remoteBrowserViewerCookiePath(sessionId),
    ...(clearing ? {} : { maxAge: VIEWER_COOKIE_MAX_AGE_MS }),
  };
}

function requestOrigin(req: Request): string {
  const incoming = req.get("origin");
  if (incoming) {
    try { return new URL(incoming).origin; } catch { /* use the forwarded request origin */ }
  }
  const host = req.get("x-forwarded-host")?.split(",")[0]?.trim() ?? req.get("host");
  const protocol = req.get("x-forwarded-proto")?.split(",")[0]?.trim() ?? req.protocol;
  return `${protocol}://${host}`;
}

async function getBrowserOwner(req: Request, res: Response) {
  if (typeof req.params.sessionId === "string") {
    const launch = getRemoteBrowserLaunch(req.params.sessionId, req.headers.cookie, requestOrigin(req));
    if (launch?.centralOperator) {
      if (!await authorizeCentralOperator(launch.centralOperator, req, launch.market)) {
        res.status(403).json({ error: "Private administrator authorization is required." });
        return null;
      }
      return { ownerId: launch.ownerId, guest: false };
    }
  }
  const userId = await getQtoneUserId(req);
  if (!userId) return { ownerId: guestBrowserOwnerId(req, res), guest: true };
  const profile = await getQtoneCreatorForUser(userId);
  if (profile && profile.status !== "active") {
    res.status(403).json({ error: "Your profile is restricted. Contact QTONE support." });
    return null;
  }
  // An account's devices must not share each other's social-media cookies.
  return { ownerId: `${userId}:${guestBrowserOwnerId(req, res)}`, guest: false };
}

router.post("/qtone/social-browser/sessions", async (req, res): Promise<void> => {
  if (!isQtoneSameOriginRequest(req)) {
    res.status(403).json({ error: "Open the browser from QTONE or MONETIX." });
    return;
  }
  const body = StartQtoneRemoteBrowserSessionBody.safeParse(req.body);
  if (!body.success) {
    res.status(400).json({ error: "Enter a valid web address and screen size." });
    return;
  }
  let visitor: Awaited<ReturnType<typeof getBrowserOwner>>;
  try {
    visitor = await getBrowserOwner(req, res);
  } catch {
    res.status(503).json({ error: "Browser access could not be verified. Please retry." });
    return;
  }
  if (!visitor || res.destroyed) return;

  try {
    const result = await prepareRemoteBrowserSession(
      visitor.ownerId,
      body.data.url,
      { ...body.data.viewport, mobile: /Android|iPhone|iPad|iPod/i.test(req.get("user-agent") ?? "") || body.data.viewport.width <= 600 },
      requestOrigin(req),
      resolvePlatformMarket(req),
    );
    // A navigation/closed phone tab must not leave an unseen Chromium worker occupying capacity.
    if (res.destroyed) {
      await closeRemoteBrowserSession(visitor.ownerId, result.session.sessionId).catch(() => undefined);
      return;
    }
    res.cookie(
      remoteBrowserViewerCookieName(result.session.sessionId),
      result.viewerToken,
      viewerCookieOptions(req, result.session.sessionId),
    );
    res.setHeader("Cache-Control", "private, no-store");
    res.status(result.reused ? 200 : 201).json(
      StartQtoneRemoteBrowserSessionResponse.parse(result.session),
    );
  } catch (error) {
    if (error instanceof RemoteBrowserError) {
      if (error.code === "unsafe_url") {
        res.status(400).json({ error: "That address is not available in the remote browser." });
      } else if (error.code === "capacity") {
        res.status(429).json({ error: "All browser slots are busy. Please try again shortly." });
      } else if (error.code === "site_rejected") {
        const message = error.upstreamStatus === 429
          ? "This website is rate-limiting remote browser access (HTTP 429). Try again later."
          : `This website refused the remote browser connection (HTTP ${error.upstreamStatus ?? 403}). QTONE cannot bypass the website's access restrictions.`;
        req.log.warn({ upstreamStatus: error.upstreamStatus }, "Remote website refused browser navigation.");
        res.status(503).json({ error: message });
      } else {
        if (error.code === "not_configured") {
          req.log.error("Local Chromium browser is not available.");
        } else {
          req.log.warn({
            stage: error.stage,
            reason: error.reason,
          }, "Remote browser session could not be created.");
        }
        res.status(503).json({ error: "The remote browser is temporarily unavailable." });
      }
      return;
    }
    req.log.warn({ failureType: error instanceof Error ? error.name : "Unknown" }, "Remote browser session failed.");
    res.status(503).json({ error: "The remote browser is temporarily unavailable." });
  }
});

router.get("/qtone/social-browser/sessions/:sessionId/viewer", async (req, res): Promise<void> => {
  if (!isQtoneSameOriginRequest(req)) {
    res.status(403).end();
    return;
  }
  if (!sessionIdPattern.test(req.params.sessionId)) {
    res.status(404).end();
    return;
  }
  try {
    const visitor = await getBrowserOwner(req, res);
    if (!visitor) return;
    const html = await getRemoteBrowserViewerHtml(
      req.params.sessionId,
      req.headers.cookie,
      visitor.ownerId,
      requestOrigin(req),
    );
    if (!html) {
      res.status(404).end();
      return;
    }
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    const script = html.match(/<script>([\s\S]*?)<\/script>/)?.[1] ?? "";
    const scriptHash = createHash("sha256").update(script).digest("base64");
    const socketOrigin = requestOrigin(req).replace(/^http/, "ws");
    res.setHeader("Content-Security-Policy", `default-src 'none'; script-src 'sha256-${scriptHash}'; style-src 'unsafe-inline'; media-src blob:; connect-src 'self' ${socketOrigin}; base-uri 'none'; form-action 'none'; frame-ancestors 'self' https://replit.com https://*.replit.com`);
    res.type("html").send(html);
  } catch {
    req.log.warn("Chromium browser viewer could not be loaded.");
    res.status(503).send("The remote browser is temporarily unavailable.");
  }
});

router.get("/qtone/social-browser/sessions/:sessionId/downloads/:downloadId", async (req, res): Promise<void> => {
  if (!isQtoneSameOriginRequest(req)) { res.status(403).end(); return; }
  const parsed = GetQtoneBrowserDownloadParams.safeParse(req.params);
  if (!parsed.success) { res.status(404).end(); return; }
  try {
    const visitor = await getBrowserOwner(req, res);
    if (!visitor) return;
    const file = await getRemoteBrowserDownload(parsed.data.sessionId, parsed.data.downloadId, req.headers.cookie, visitor.ownerId);
    if (!file) { res.status(404).end(); return; }
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    const filename = encodeURIComponent(file.name || "download").replace(/['()*]/g, value => `%${value.charCodeAt(0).toString(16).toUpperCase()}`);
    res.setHeader("Content-Disposition", `attachment; filename*=UTF-8''${filename}`);
    res.type("application/octet-stream");
    file.stream.on("error", () => { if (!res.headersSent) res.status(503); res.end(); });
    res.on("close", () => file.stream.destroy());
    file.stream.pipe(res);
  } catch { res.status(503).end(); }
});

router.delete("/qtone/social-browser/sessions/:sessionId", async (req, res): Promise<void> => {
  if (!isQtoneSameOriginRequest(req)) {
    res.status(403).json({ error: "Open the browser from QTONE or MONETIX." });
    return;
  }
  const parsed = CloseQtoneRemoteBrowserSessionParams.safeParse(req.params);
  if (!parsed.success || !sessionIdPattern.test(parsed.data.sessionId)) {
    res.status(404).json({ error: "Browser session not found." });
    return;
  }
  let visitor: Awaited<ReturnType<typeof getBrowserOwner>>;
  try {
    visitor = await getBrowserOwner(req, res);
  } catch {
    res.status(503).json({ error: "Browser access could not be verified. Please retry." });
    return;
  }
  if (!visitor) return;
  const closed = await closeRemoteBrowserSession(visitor.ownerId, parsed.data.sessionId);
  const prepared = ownsPreparedBrowserSession(visitor.ownerId, parsed.data.sessionId, req.headers.cookie, requestOrigin(req));
  res.clearCookie(
    remoteBrowserViewerCookieName(parsed.data.sessionId),
    viewerCookieOptions(req, parsed.data.sessionId, true),
  );
  if (!closed && !prepared) {
    res.status(404).json({ error: "Browser session not found." });
    return;
  }
  res.status(204).end();
});

export default router;
