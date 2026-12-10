import { Router, type IRouter, type Request, type Response, type RequestHandler } from "express";
import {
  GetCentralSocialBrowserResponse, ResetCentralSocialBrowserResponse,
  StartCentralSocialBrowserBody, StartCentralSocialBrowserResponse,
} from "@workspace/api-zod";
import { getQtoneCreatorSession, getQtoneUserId, isQtoneAdmin, isQtoneOtpAdminUser, isQtoneSameOriginRequest } from "../lib/qtone-auth";
import { resolvePlatformMarket } from "../lib/platform-market";
import { centralBrowserControl, centralBrowserStatus, revokeCentralBrowser } from "../lib/central-social-browser";
import { CENTRAL_SOCIAL_HOME, centralOperatorOwnerId } from "../lib/central-social-policy";
import { prepareRemoteBrowserSession, remoteBrowserViewerCookieName, remoteBrowserViewerCookiePath } from "../lib/remote-browser-replit";
import { db, qtoneAdminAuditTable } from "@workspace/db";

const router: IRouter = Router();
const adminOnly: RequestHandler = async (req, res, next) => {
  try {
    if (!isQtoneSameOriginRequest(req)) { res.status(403).json({ error: "Open the administrator console in this app." }); return; }
    const userId = await getQtoneUserId(req);
    if (!userId) { res.status(401).json({ error: "Administrator sign-in required." }); return; }
    if (!await isQtoneAdmin(req)) { res.status(403).json({ error: "Administrator access required." }); return; }
    res.locals.centralAdministratorId = userId;
    next();
  } catch {
    res.status(503).json({ error: "Administrator access could not be verified." });
  }
};

async function privateAdminSession(req: Request, res: Response) {
  const session = await getQtoneCreatorSession(req);
  return session && session.userId === res.locals.centralAdministratorId &&
    await isQtoneOtpAdminUser(session.userId, resolvePlatformMarket(req)) ? session : null;
}

router.get("/qtone/admin/central-browser", adminOnly, async (req, res): Promise<void> => {
  try {
    const status = await centralBrowserStatus(!await privateAdminSession(req, res));
    res.setHeader("Cache-Control", "private, no-store");
    res.json(GetCentralSocialBrowserResponse.parse(status));
  } catch {
    req.log.warn("Central browser metadata is unavailable.");
    res.status(503).json({ error: "Central browser storage is unavailable. Retry." });
  }
});

router.post("/qtone/admin/central-browser/sessions", adminOnly, async (req, res): Promise<void> => {
  const parsed = StartCentralSocialBrowserBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: "Select a platform and valid screen size." }); return; }
  try {
    const session = await privateAdminSession(req, res);
    if (!session) { res.status(401).json({ error: "Use private administrator sign-in before opening central accounts." }); return; }
    const control = await centralBrowserControl();
    if (control.pendingEraseRevision) {
      res.status(503).json({ error: "Previous operator state is being cleared. Refresh its status before reopening." }); return;
    }
    const centralOperator = {
      revision: control.revision, administratorId: session.userId, administratorSessionId: session.id,
    };
    const protocol = req.get("x-forwarded-proto")?.split(",")[0]?.trim() ?? req.protocol;
    const host = req.get("x-forwarded-host")?.split(",")[0]?.trim() ?? req.get("host");
    const origin = `${protocol}://${host}`;
    const result = await prepareRemoteBrowserSession(
      centralOperatorOwnerId(centralOperator), CENTRAL_SOCIAL_HOME[parsed.data.platform],
      { ...parsed.data.viewport, mobile: /Android|iPhone|iPad|iPod/i.test(req.get("user-agent") ?? "") || parsed.data.viewport.width <= 600 },
      origin, resolvePlatformMarket(req), centralOperator,
    );
    await db.insert(qtoneAdminAuditTable).values({
      actorId: session.userId, action: "central_social_operator_opened",
      entityType: "central_social_browser", entityId: "qtone-monetix-shared",
      afterState: { platform: parsed.data.platform, revision: control.revision },
      note: "Private operator viewer authorized. Shared member browsing remains disabled.",
    });
    res.cookie(remoteBrowserViewerCookieName(result.session.sessionId), result.viewerToken, {
      httpOnly: true, secure: protocol === "https", sameSite: "strict",
      path: remoteBrowserViewerCookiePath(result.session.sessionId), maxAge: 365 * 24 * 60 * 60_000,
    });
    res.setHeader("Cache-Control", "private, no-store");
    res.status(201).json(StartCentralSocialBrowserResponse.parse(result.session));
  } catch {
    req.log.warn("Central operator launch could not be authorized.");
    res.status(503).json({ error: "The central browser could not be opened. Retry." });
  }
});

router.delete("/qtone/admin/central-browser", adminOnly, async (req, res): Promise<void> => {
  try {
    if (!await privateAdminSession(req, res)) {
      res.status(401).json({ error: "Use private administrator sign-in before clearing central accounts." }); return;
    }
    await revokeCentralBrowser(res.locals.centralAdministratorId);
    res.setHeader("Cache-Control", "private, no-store");
    res.json(ResetCentralSocialBrowserResponse.parse(await centralBrowserStatus(false)));
  } catch {
    req.log.warn("Central browser reset has not fully completed.");
    res.status(503).json({ error: "Reset is not fully confirmed. Refresh status; revoked state remains inaccessible while cleanup retries." });
  }
});

export default router;
