import { randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { existsSync } from "node:fs";
import { delimiter, join } from "node:path";
import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import type { BrowserContext, CDPSession, Download, Page } from "playwright-core";
import { WebSocket, WebSocketServer } from "ws";
import { availableBrowserMemory, REMOTE_BROWSER_MAX_CONCURRENT_SESSIONS } from "./remote-browser-capacity";
import { isPublicIpAddress, isSafeRemoteBrowserRequest, normalizeNavigationAddress } from "./remote-browser-address";
import { launchVideoBrowser } from "./remote-browser-capture";
import { acquireBrowserProfile } from "./remote-browser-profiles";
import { BrowserVideoStream } from "./remote-browser-video";
import { renderVideoViewer } from "./remote-browser-viewer";
import { sealBrowserLaunch, openBrowserLaunch, browserLaunchSocketTicket, validBrowserLaunchSocketTicket } from "./browser-launch-ticket";
import { logger } from "./logger";
import { browserNavigationFeedback } from "./browser-navigation-feedback";
import { BrowserInputQueue, browserMotionKey } from "./browser-input-queue";
import type { CentralOperatorAuthorization } from "./browser-launch-ticket";
import { authorizeCentralOperator, centralBrowserControl } from "./central-social-browser";
import { browserRenderDensity } from "./browser-render-density";
import { centralOperatorProfileScope, isCentralSocialNavigation, isCentralSocialDocumentNavigation } from "./central-social-policy";
export { isPublicIpAddress, isSafeRemoteBrowserRequest, validateRemoteBrowserAddress, normalizeNavigationAddress } from "./remote-browser-address";
export { remoteBrowserCapacity, REMOTE_BROWSER_MAX_CONCURRENT_SESSIONS } from "./remote-browser-capacity";

/** Cleanup only for disconnected viewers. Connected browsing has no duration limit. */
export const REMOTE_BROWSER_IDLE_TIMEOUT_MS = 30 * 60_000;
export type RemoteBrowserViewport = { width: number; height: number; mobile?: boolean };
export type RemoteBrowserSession = { sessionId: string; liveUrl: string; currentUrl: string; expiresAt: string };
export type RemoteBrowserFailureStage = "connect" | "prepare" | "navigate" | "create_live_view" | "validate_live_view";
export type RemoteBrowserFailureReason = "timeout" | "provider_capacity" | "provider_auth" | "connection" | "tls" | "navigation_error" | "site_rejected" | "provider_error" | "missing_live_url";
export type RemoteBrowserErrorCode = "not_configured" | "unsafe_url" | "capacity" | "provider" | "site_rejected" | "profile_busy";
export class RemoteBrowserError extends Error {
  constructor(readonly code: RemoteBrowserErrorCode, readonly stage?: RemoteBrowserFailureStage,
    readonly reason?: RemoteBrowserFailureReason, readonly upstreamStatus?: number) {
    super(code); this.name = "RemoteBrowserError";
  }
}
export function remoteBrowserViewerCookieName(id: string) { return `replit_browser_${id.replaceAll("-", "")}`; }
export function remoteBrowserViewerCookiePath(id: string) { return `/api/qtone/social-browser/sessions/${encodeURIComponent(id)}`; }

type ActiveSession = RemoteBrowserSession & {
  ownerId: string; ownerKey: string; appOrigin: string; market: "qtone" | "monetix"; viewerToken: string;
  context: BrowserContext; page: Page; cdp: CDPSession;
  cleanup: () => Promise<void>; profile: Awaited<ReturnType<typeof acquireBrowserProfile>>; video: BrowserVideoStream;
  tabs: Map<string, { page: Page; title: string }>; downloads: Map<string, Download>;
  activeDownloads: Set<string>;
  timeout?: ReturnType<typeof setTimeout>; checkpointTimer?: ReturnType<typeof setInterval>; saveTimer?: ReturnType<typeof setTimeout>;
  viewer?: WebSocket; socketTicket?: { value: string; expires: number };
  inputRectTimer?: ReturnType<typeof setTimeout>;
  closing?: Promise<void>; inputQueue: BrowserInputQueue; mimeTypes: string[]; pixelRatio: number;
  saving?: Promise<void>; mobile: boolean;
  navigationError?: string;
  centralOperator?: CentralOperatorAuthorization;
  operatorAuthorizationCheck?: () => Promise<boolean>;
  operatorTimer?: ReturnType<typeof setInterval>;
  discardProfile?: boolean;
  skipFinalSave?: boolean;
};
const sessionsByOwner = new Map<string, ActiveSession>(), sessionsById = new Map<string, ActiveSession>();
const ownerQueues = new Map<string, Promise<unknown>>();
let starting = 0, closing = 0, shuttingDown = false;
const viewerServer = new WebSocketServer({ noServer: true, maxPayload: 12_000, perMessageDeflate: false,
  handleProtocols: protocols => protocols.has("qtone-video") ? "qtone-video" : false });
const equal = (a: string, b: string) => {
  const left = Buffer.from(a), right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
};

function serializeOwner<T>(owner: string, operation: () => Promise<T>): Promise<T> {
  const result = (ownerQueues.get(owner) ?? Promise.resolve()).catch(() => undefined).then(operation);
  ownerQueues.set(owner, result);
  void result.finally(() => { if (ownerQueues.get(owner) === result) ownerQueues.delete(owner); }).catch(() => undefined);
  return result;
}
function executable() {
  const candidates = [process.env.REMOTE_BROWSER_EXECUTABLE_PATH, "/repl/tools/bin/chromium",
    ...(process.env.PATH ?? "").split(delimiter).flatMap(path => [join(path, "chromium"), join(path, "chromium-browser")])];
  const found = candidates.find(path => path && existsSync(path));
  if (!found) throw new RemoteBrowserError("not_configured");
  return found;
}
function viewport(value: RemoteBrowserViewport) {
  return { width: Math.max(320, Math.min(3840, Math.round(Number(value.width) || 1280))),
    height: Math.max(64, Math.min(2160, Math.round(Number(value.height) || 800))) };
}
function send(session: ActiveSession, message: unknown) {
  if (session.viewer?.readyState === WebSocket.OPEN) session.viewer.send(JSON.stringify(message));
}
function state(session: ActiveSession) {
  const size = session.page.viewportSize() ?? { width: 390, height: 700 };
  const url = session.page.url();
  send(session, { type: "state", url: url.startsWith("chrome-error:") ? session.currentUrl : url, secure: url.startsWith("https:"), ...size,
    error: session.navigationError ?? "",
    tabs: [...session.tabs].map(([id, tab]) => ({ id, title: tab.title, active: tab.page === session.page })) });
}
function disconnectedCleanup(session: ActiveSession) {
  clearTimeout(session.timeout);
  if (session.viewer?.readyState === WebSocket.OPEN) return;
  session.expiresAt = new Date(Date.now() + REMOTE_BROWSER_IDLE_TIMEOUT_MS).toISOString();
  session.timeout = setTimeout(() => { if (!session.viewer) void closeActiveSession(session); }, REMOTE_BROWSER_IDLE_TIMEOUT_MS);
  session.timeout.unref();
}
async function checkpoint(session: ActiveSession) {
  if (session.saving || session.closing) return;
  if (!await validateOperatorSession(session)) return;
  session.saving = session.profile.checkpoint(session.context);
  try { await session.saving; }
  catch {
    send(session, { type: "error", message: "Browser login storage is unavailable. Your last saved login is preserved." });
    // Fail closed rather than let two workers use the same private profile.
    void closeActiveSession(session);
  }
  finally { session.saving = undefined; }
}
async function validateOperatorSession(session: ActiveSession): Promise<boolean> {
  if (!session.centralOperator) return true;
  try {
    if ((await centralBrowserControl()).revision !== session.centralOperator.revision) {
      session.discardProfile = true;
      session.skipFinalSave = true;
      void closeActiveSession(session);
      return false;
    }
    if (await session.operatorAuthorizationCheck?.()) return true;
  } catch { /* Lost authorization/storage must close the operator viewer. */ }
  session.skipFinalSave = true;
  void closeActiveSession(session);
  return false;
}
function scheduleCheckpoint(session: ActiveSession) {
  clearTimeout(session.saveTimer);
  session.saveTimer = setTimeout(() => { if (!session.closing) void checkpoint(session); }, 1200);
  session.saveTimer.unref();
  clearTimeout(session.inputRectTimer);
  session.inputRectTimer = setTimeout(() => {
    if (session.viewer?.readyState !== WebSocket.OPEN || session.page.isClosed()) return;
    void session.page.evaluate(() => {
      const doc = (globalThis as any).document;
      return [...doc.querySelectorAll('input:not([type=hidden]):not([type=button]):not([type=submit]):not([type=checkbox]):not([type=radio]),textarea,[contenteditable=true]')]
        .slice(0, 100).map((node: any) => {
          const r = node.getBoundingClientRect();
          return { x: r.x, y: r.y, width: r.width, height: r.height, inputMode: node.inputMode || (node.type === "number" ? "numeric" : node.type === "email" ? "email" : "text") };
        }).filter((r: any) => r.width && r.height);
    }).then(fields => send(session, { type: "inputs", fields })).catch(() => undefined);
  }, 200);
  session.inputRectTimer.unref();
}
async function selectTab(session: ActiveSession, page: Page, stream = true) {
  session.page = page;
  await session.cdp?.detach().catch(() => undefined);
  session.cdp = await session.context.newCDPSession(page);
  await session.cdp.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  const size = page.viewportSize() ?? viewport({ width: 390, height: 700 });
  await session.cdp.send("Emulation.setDeviceMetricsOverride", {
    ...size, deviceScaleFactor: session.pixelRatio, mobile: session.mobile,
    screenWidth: size.width, screenHeight: size.height,
  });
  if (session.mobile) {
    const version = session.context.browser()?.version() ?? "138.0.0.0";
    await session.cdp.send("Emulation.setUserAgentOverride", {
      userAgent: `Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${version} Mobile Safari/537.36`,
      userAgentMetadata: { brands: [{ brand: "Chromium", version: version.split(".")[0] }], fullVersionList: [{ brand: "Chromium", version }],
        platform: "Android", platformVersion: "14.0.0", architecture: "", model: "", mobile: true },
    });
  } else {
    await session.cdp.send("Emulation.setUserAgentOverride", { userAgent: "" });
  }
  await page.bringToFront();
  state(session);
  if (stream && session.viewer?.readyState === WebSocket.OPEN && session.mimeTypes.length) await streamVideo(session);
}
function wirePage(session: ActiveSession, page: Page) {
  if ([...session.tabs.values()].some(tab => tab.page === page)) return;
  const id = randomUUID();
  session.tabs.set(id, { page, title: "New tab" });
  const updated = async () => {
    const tab = session.tabs.get(id);
    if (tab) tab.title = await page.title().catch(() => "Website");
    if (session.page === page && !page.url().startsWith("chrome-error:")) session.currentUrl = page.url();
    state(session); scheduleCheckpoint(session);
  };
  page.on("domcontentloaded", () => void updated());
  page.on("response", response => {
    if (!response.request().isNavigationRequest() || session.page !== page) return;
    if (response.frame() !== page.mainFrame()) {
      if (session.centralOperator && response.status() >= 400) {
        const origin = new URL(response.url()).origin;
        session.navigationError = `An embedded sign-in page from ${origin} did not load. ${browserNavigationFeedback(response.status())}`;
        state(session);
      }
      return;
    }
    session.navigationError = response.status() >= 400 ? browserNavigationFeedback(response.status()) : undefined;
    state(session);
  });
  page.on("requestfailed", request => {
    if (!request.isNavigationRequest() || session.page !== page ||
      request.failure()?.errorText === "net::ERR_ABORTED") return;
    if (request.frame() !== page.mainFrame()) {
      if (!session.centralOperator) return;
      // Report only the origin, never verification URLs, codes or tokens.
      let origin: string;
      try { origin = new URL(request.url()).origin; } catch { return; }
      session.navigationError = `An embedded sign-in page from ${origin} did not load. ${browserNavigationFeedback(undefined, request.failure()?.errorText)}`;
      state(session);
      return;
    }
    if (!session.navigationError) session.navigationError = browserNavigationFeedback(undefined, request.failure()?.errorText);
    state(session);
  });
  page.on("framenavigated", frame => { if (frame === page.mainFrame()) void updated(); });
  page.on("download", download => {
    const downloadId = randomUUID();
    void download.path().then(path => {
      if (!path || session.closing) return;
      session.downloads.set(downloadId, download);
      send(session, { type: "download", id: downloadId, name: download.suggestedFilename().slice(0, 200) });
    }).catch(() => send(session, { type: "error", message: "The website download failed." }));
  });
  page.on("dialog", dialog => {
    // Native dialogs cannot be shown by tab capture; never silently approve one.
    if (session.closing) { void dialog.dismiss().catch(() => undefined); return; }
    const dialogId = randomUUID();
    pendingDialogs.set(dialogId, { sessionId: session.sessionId, dialog });
    send(session, { type: "dialog", id: dialogId, kind: dialog.type(), message: dialog.message().slice(0, 1000) });
  });
  page.on("crash", () => send(session, { type: "error", message: "This tab stopped. Refresh or open another tab." }));
  page.on("close", () => {
    session.tabs.delete(id);
    if (!session.closing && session.page === page) {
      const next = [...session.tabs.values()].at(-1)?.page;
      if (next) enqueue(session, () => selectTab(session, next));
      else void closeActiveSession(session);
    } else state(session);
  });
}
const pendingDialogs = new Map<string, { sessionId: string; dialog: import("playwright-core").Dialog }>();

async function navigate(session: ActiveSession, url: string) {
  if (session.centralOperator && !isCentralSocialNavigation(url)) throw new RemoteBrowserError("unsafe_url");
  if (!(await isSafeRemoteBrowserRequest(url))) throw new RemoteBrowserError("unsafe_url");
  session.currentUrl = url;
  session.navigationError = undefined;
  let declinedStatus = 0;
  const responseStatus = (response: import("playwright-core").Response) => {
    if (response.request().isNavigationRequest() && response.frame() === session.page.mainFrame() && [403, 429].includes(response.status())) declinedStatus = response.status();
  };
  session.page.on("response", responseStatus);
  try {
    // Show the actual page as soon as its response commits. Waiting for every
    // DOM-blocking script made the address bar and input queue feel frozen.
    const response = await session.page.goto(url, { waitUntil: "commit", timeout: 30_000 });
    if (!session.page.url().startsWith("chrome-error:")) session.currentUrl = session.page.url();
    if ([403, 429].includes(response?.status() ?? 0)) declinedStatus = response!.status();
    // Attach capture permission to the committed document, not the preceding
    // blank tab, without waiting indefinitely for third-party scripts.
    await session.page.waitForLoadState("domcontentloaded", { timeout: 2500 }).catch(() => undefined);
  } catch (error) {
    session.navigationError = browserNavigationFeedback(declinedStatus || undefined, error instanceof Error ? error.message : "");
  } finally {
    session.page.off("response", responseStatus);
  }
  state(session); scheduleCheckpoint(session);
  if (declinedStatus) {
    session.navigationError = browserNavigationFeedback(declinedStatus);
    state(session);
  }
}
async function streamVideo(session: ActiveSession) {
  const size = session.page.viewportSize() ?? { width: 390, height: 700 };
  await session.video.start(session.page, session.mimeTypes, {
    width: Math.round(size.width * session.pixelRatio), height: Math.round(size.height * session.pixelRatio),
  }, mimeType => send(session, { type: "video", mimeType }), bytes => {
    const ws = session.viewer;
    if (ws?.readyState !== WebSocket.OPEN) return;
    if (ws.bufferedAmount > 8_000_000) {
      ws.close(1013, "Video connection is too slow");
      return;
    }
    ws.send(bytes, { binary: true });
  });
}
function enqueue(session: ActiveSession, action: () => Promise<void>, key?: string) {
  if (!session.inputQueue.add(async () => { if (!session.closing) await action(); }, key))
    send(session, { type: "error", message: "Browser is busy. Please retry your last action." });
}
async function focusKeyboard(session: ActiveSession) {
  const inputMode = await session.page.evaluate(() => {
    const node = (globalThis as any).document.activeElement;
    if (node?.matches("input:not([type=button]):not([type=submit]),textarea,[contenteditable=true]"))
      return node.getAttribute("inputmode") || (node.getAttribute("type") === "number" ? "numeric" : "text");
    return null;
  }).catch(() => null);
  if (inputMode) send(session, { type: "focus", inputMode });
}
async function input(session: ActiveSession, data: Record<string, any>) {
  switch (data.type) {
    case "ping": send(session, { type: "pong" }); return;
    case "download": {
      const download = typeof data.id === "string" ? session.downloads.get(data.id) : undefined;
      const viewer = session.viewer;
      if (!download || !viewer || viewer.readyState !== WebSocket.OPEN) return;
      if (session.activeDownloads.has(data.id)) return;
      if (session.activeDownloads.size >= 2) {
        send(session, { type: "error", message: "Wait for the current downloads to finish." }); return;
      }
      // Download from the owning socket, not an HTTP request which might land
      // on another Autoscale instance. Bound the receiver's in-memory Blob.
      const stream = await download.createReadStream();
      if (!stream) { send(session, { type: "error", message: "The download is no longer available." }); return; }
      session.activeDownloads.add(data.id);
      send(session, { type: "download-start", id: data.id, name: download.suggestedFilename().slice(0, 200) });
      void (async () => {
        let bytes = 0;
        try {
          for await (const chunk of stream) {
            if (session.viewer !== viewer || viewer.readyState !== WebSocket.OPEN) return;
            const buffer = Buffer.from(chunk);
            bytes += buffer.length;
            if (bytes > 64 * 1024 * 1024) throw new Error("download_budget");
            while (viewer.bufferedAmount > 1_000_000) {
              if (session.viewer !== viewer || viewer.readyState !== WebSocket.OPEN) return;
              await new Promise(resolve => setTimeout(resolve, 25));
            }
            for (let offset = 0; offset < buffer.length; offset += 32_768)
              viewer.send(JSON.stringify({ type: "download-chunk", id: data.id, data: buffer.subarray(offset, offset + 32_768).toString("base64") }));
          }
          send(session, { type: "download-end", id: data.id });
        } catch {
          send(session, { type: "download-failed", id: data.id, message: bytes > 64 * 1024 * 1024
            ? "This file exceeds the browser's 64 MB in-memory download budget." : "The website download failed. Try again." });
        } finally { stream.destroy(); session.activeDownloads.delete(data.id); }
      })();
      break;
    }
    case "stream":
    case "resize": {
      if (data.type === "stream") session.mimeTypes = Array.isArray(data.mimeTypes) ? data.mimeTypes.filter((t: unknown) => typeof t === "string").slice(0, 8) : [];
      const size = viewport({ width: data.width, height: data.height }), previous = session.page.viewportSize();
      const mobile = data.mobile === true || size.width <= 600;
      // Preserve aspect ratio while keeping high-density capture within a UHD-sized frame budget.
      const ratio = browserRenderDensity(size, data.pixelRatio);
      if (data.type === "resize" && previous?.width === size.width && previous.height === size.height && session.pixelRatio === ratio && session.mobile === mobile) return;
      session.pixelRatio = ratio;
      session.mobile = mobile;
      await session.page.setViewportSize(size);
      await selectTab(session, session.page, false);
      await session.page.evaluate(() => {
        const node = (globalThis as any).document.activeElement;
        if (node?.matches("input,textarea,[contenteditable=true]"))
          node.scrollIntoView({ block: "center", inline: "nearest" });
      }).catch(() => undefined);
      await streamVideo(session);
      break;
    }
    case "restart-video": await streamVideo(session); break;
    case "navigate": {
      const url = typeof data.value === "string" ? normalizeNavigationAddress(data.value) : null;
      if (!url) throw new RemoteBrowserError("unsafe_url");
      await navigate(session, url); await streamVideo(session); break;
    }
    case "back": await session.page.goBack({ waitUntil: "commit", timeout: 25_000 }); state(session); break;
    case "forward": await session.page.goForward({ waitUntil: "commit", timeout: 25_000 }); state(session); break;
    case "reload": await session.page.reload({ waitUntil: "commit", timeout: 25_000 }); state(session); break;
    case "tab-open": {
      const page = await session.context.newPage(); wirePage(session, page);
      await selectTab(session, page, false); await navigate(session, session.centralOperator ? "https://www.instagram.com/" : "https://www.google.com/"); await streamVideo(session); break;
    }
    case "tab-select": { const page = session.tabs.get(data.id)?.page; if (page) await selectTab(session, page); break; }
    case "tab-close": { const page = session.tabs.get(data.id)?.page; if (page) await page.close(); break; }
    case "dialog": {
      const pending = typeof data.id === "string" ? pendingDialogs.get(data.id) : undefined;
      if (!pending || pending.sessionId !== session.sessionId) return;
      pendingDialogs.delete(data.id);
      if (data.accept === true) await pending.dialog.accept(typeof data.value === "string" ? data.value.slice(0, 2000) : undefined); else await pending.dialog.dismiss();
      break;
    }
    case "clear-data": {
      const saved = await session.context.storageState();
      const origins = new Set(saved.origins.map(origin => origin.origin));
      for (const worker of session.context.serviceWorkers()) {
        try { origins.add(new URL(worker.url()).origin); } catch { /* Ignore internal extension workers. */ }
      }
      const previous = [...session.tabs.values()].map(tab => tab.page);
      const page = await session.context.newPage(); wirePage(session, page); await selectTab(session, page, false);
      for (const tab of previous) await tab.close().catch(() => undefined);
      for (const origin of origins) if (/^https?:\/\//.test(origin))
        await session.cdp.send("Storage.clearDataForOrigin", { origin, storageTypes: "all" });
      await session.cdp.send("Network.clearBrowserCache");
      await session.context.setStorageState({ cookies: [], origins: [] });
      await session.profile.checkpoint(session.context);
      await navigate(session, session.centralOperator ? "https://www.instagram.com/" : "https://www.google.com/"); await streamVideo(session); break;
    }
    case "touch": {
      if (!["start", "move", "end", "cancel"].includes(data.action) || !Array.isArray(data.points) || data.points.length > 5) return;
      const points = data.points.filter((p: any) => Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isInteger(p.id))
        .map((p: any) => ({ x: p.x, y: p.y, id: p.id, radiusX: 1, radiusY: 1 }));
      if (data.action === "cancel") {
        await session.cdp.send("Input.dispatchTouchEvent", { type: "touchCancel", touchPoints: [] });
        break;
      }
      if (data.action !== "end" && !points.length) return;
      await session.cdp.send("Input.dispatchTouchEvent", { type: data.action === "start" ? "touchStart" : data.action === "move" ? "touchMove" : "touchEnd", touchPoints: data.action === "end" ? [] : points });
      if (data.action === "end" && points.length) await session.cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: points });
      if (data.action === "end" && data.focus === true) await focusKeyboard(session);
      break;
    }
    case "pointer": {
      if (!Number.isFinite(data.x) || !Number.isFinite(data.y)) return;
      const button = data.button === 2 ? "right" : data.button === 1 ? "middle" : "left";
      await session.page.mouse.move(data.x, data.y);
      if (data.action === "down") await session.page.mouse.down({ button });
      if (data.action === "up") { await session.page.mouse.up({ button }); await focusKeyboard(session); }
      break;
    }
    case "scroll": await session.page.mouse.wheel(Math.max(-2000, Math.min(2000, Number(data.deltaX) || 0)), Math.max(-2000, Math.min(2000, Number(data.deltaY) || 0))); break;
    case "zoom": {
      const x = Number(data.x), y = Number(data.y);
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;
      await session.cdp.send("Input.synthesizePinchGesture", { x, y, scaleFactor: Number(data.deltaY) < 0 ? 1.15 : 1 / 1.15, relativeSpeed: 400, gestureSourceType: "touch" }); break;
    }
    case "key": {
      if (typeof data.key !== "string" || data.key.length > 24) return;
      const key = data.key === " " ? "Space" : data.key;
      const modifiers = [data.ctrl && "Control", data.meta && "Meta", data.alt && "Alt", data.shift && "Shift"].filter(Boolean);
      await session.page.keyboard.press([...modifiers, key].join("+")); break;
    }
    case "text": if (typeof data.value === "string" && data.value.length <= 1000) await session.page.keyboard.insertText(data.value); break;
    default: return;
  }
  scheduleCheckpoint(session);
}

async function closeActiveSession(session: ActiveSession): Promise<void> {
  if (session.closing) return session.closing;
  session.closing = (async () => {
    closing++;
    clearTimeout(session.timeout); clearTimeout(session.saveTimer); clearTimeout(session.inputRectTimer); clearInterval(session.checkpointTimer); clearInterval(session.operatorTimer);
    sessionsById.delete(session.sessionId); sessionsByOwner.delete(session.ownerKey);
    session.viewer?.close(1000, "Browser closed");
    for (const [id, pending] of pendingDialogs) if (pending.sessionId === session.sessionId) {
      pendingDialogs.delete(id);
      await pending.dialog.dismiss().catch(() => undefined);
    }
    try {
      await session.video.stop().catch(() => undefined);
      if (!session.skipFinalSave) await session.profile.checkpoint(session.context).catch(() => undefined);
      if (session.discardProfile) await session.profile.erase().catch(() => undefined);
      await session.cleanup().catch(() => undefined);
    } finally {
      await session.profile.release().catch(() => undefined);
      closing--;
    }
  })();
  return session.closing;
}

/** Authorize a launch without binding the following HTTP requests to this node. */
export async function prepareRemoteBrowserSession(ownerId: string, rawUrl: string, requested: RemoteBrowserViewport, appOrigin: string,
  market: "qtone" | "monetix",
  centralOperator?: CentralOperatorAuthorization,
): Promise<{ session: RemoteBrowserSession; viewerToken: string; reused: boolean }> {
  const url = normalizeNavigationAddress(rawUrl);
  if (!url || !(await isSafeRemoteBrowserRequest(url))) throw new RemoteBrowserError("unsafe_url");
  const origin = new URL(appOrigin);
  if (!["http:", "https:"].includes(origin.protocol) || origin.origin !== appOrigin) throw new RemoteBrowserError("unsafe_url");
  const sessionId = randomUUID();
  if (centralOperator && !isCentralSocialNavigation(url)) throw new RemoteBrowserError("unsafe_url");
  const viewerToken = sealBrowserLaunch({ sessionId, ownerId, url, origin: appOrigin, market, centralOperator,
    viewport: { ...viewport(requested), mobile: requested.mobile },
    expires: Date.now() + 365 * 24 * 60 * 60_000 });
  if (viewerToken.length > 3800) throw new RemoteBrowserError("unsafe_url");
  return { session: { sessionId, liveUrl: `${appOrigin}${remoteBrowserViewerCookiePath(sessionId)}/viewer`, currentUrl: url,
    expiresAt: new Date(Date.now() + REMOTE_BROWSER_IDLE_TIMEOUT_MS).toISOString() }, viewerToken, reused: false };
}

export async function startRemoteBrowserSession(ownerId: string, rawUrl: string, requested: RemoteBrowserViewport, appOrigin: string,
  requestedMarket?: "qtone" | "monetix", launch?: {
    sessionId: string; viewerToken: string; centralOperator?: CentralOperatorAuthorization;
    operatorAuthorizationCheck?: () => Promise<boolean>;
  },
): Promise<{ session: RemoteBrowserSession; viewerToken: string; reused: boolean }> {
  const url = normalizeNavigationAddress(rawUrl);
  if (!url || !(await isSafeRemoteBrowserRequest(url))) throw new RemoteBrowserError("unsafe_url");
  try { const origin = new URL(appOrigin); if (!["https:", "http:"].includes(origin.protocol) || origin.origin !== appOrigin) throw new Error(); }
  catch { throw new RemoteBrowserError("unsafe_url"); }
  const market = requestedMarket ?? (new URL(appOrigin).hostname.includes("monetix") ? "monetix" : "qtone");
  const central = launch?.centralOperator;
  if (central && (!isCentralSocialNavigation(url) || !await launch?.operatorAuthorizationCheck?.())) {
    throw new RemoteBrowserError("provider", "prepare", "provider_auth");
  }
  const ownerKey = central ? centralOperatorProfileScope(central.revision) : `${market}:${ownerId}`;
  return serializeOwner(ownerKey, async () => {
    if (shuttingDown) throw new RemoteBrowserError("provider", "connect", "connection");
    const previous = sessionsByOwner.get(ownerKey);
    if (central && previous && previous.ownerId !== ownerId) throw new RemoteBrowserError("profile_busy", "prepare");
    if (previous) await closeActiveSession(previous);
    if (sessionsById.size + starting + closing >= REMOTE_BROWSER_MAX_CONCURRENT_SESSIONS || availableBrowserMemory() < 1536 * 1024 * 1024)
      throw new RemoteBrowserError("capacity");
    starting++;
    let profile: Awaited<ReturnType<typeof acquireBrowserProfile>> | undefined;
    let worker: Awaited<ReturnType<typeof launchVideoBrowser>> | undefined;
    try {
      profile = await acquireBrowserProfile(ownerKey);
      worker = await launchVideoBrowser(executable(), viewport(requested), isPublicIpAddress);
      await profile.restore(worker.context);
      if (central && !await launch?.operatorAuthorizationCheck?.()) {
        throw new RemoteBrowserError("provider", "prepare", "provider_auth");
      }
      if (central) {
        // Operator-only browsing, NOT a member read-only boundary. Restrict
        // top-level documents including redirects and popups. Embedded
        // verification pages retain the public-IP egress boundary, like other
        // provider resources; they are not address-bar navigation.
        await worker.context.route("**/*", async route => {
          const request = route.request();
          if (request.isNavigationRequest() && /^https?:/i.test(request.url()) &&
            !isCentralSocialDocumentNavigation(request.url(), request.frame().parentFrame() === null)) {
            await route.abort("blockedbyclient");
            return;
          }
          await route.continue();
        });
      }
      // The authenticated egress proxy validates and pins EVERY connection's
      // public IP, including service workers and WebSockets. Do not duplicate
      // that with Playwright routing: routing disables Chromium's HTTP cache.
      const page = worker.context.pages().find(page => page !== worker!.capturePage) ?? await worker.context.newPage();
      const sessionId = launch?.sessionId ?? randomUUID(), video = new BrowserVideoStream(worker.capturePage);
      const session: ActiveSession = {
        sessionId, liveUrl: `${appOrigin}${remoteBrowserViewerCookiePath(sessionId)}/viewer`, currentUrl: url,
        expiresAt: new Date(Date.now() + REMOTE_BROWSER_IDLE_TIMEOUT_MS).toISOString(),
        ownerId, ownerKey, appOrigin, market, viewerToken: launch?.viewerToken ?? randomBytes(32).toString("base64url"),
        context: worker.context, page, cdp: await worker.context.newCDPSession(page),
        cleanup: worker.cleanup, profile, video, tabs: new Map(), downloads: new Map(), activeDownloads: new Set(),
        inputQueue: new BrowserInputQueue(() => send(session, { type: "error", message: session.navigationError ?? "Browser action failed. Try again or enter another address." })),
        mimeTypes: [], pixelRatio: 1, mobile: requested.mobile ?? requested.width <= 600,
        centralOperator: central, operatorAuthorizationCheck: launch?.operatorAuthorizationCheck,
      };
      await video.bind();
      video.onFailure = message => send(session, { type: "error", message });
      wirePage(session, page); await selectTab(session, page, false);
      worker.context.on("page", popup => {
        if (popup === worker!.capturePage) return;
        wirePage(session, popup);
        enqueue(session, () => selectTab(session, popup));
      });
      sessionsByOwner.set(ownerKey, session); sessionsById.set(sessionId, session);
      if (central) {
        session.operatorTimer = setInterval(() => {
          if (!session.closing) void validateOperatorSession(session);
        }, 5000);
        session.operatorTimer.unref();
      }
      session.checkpointTimer = setInterval(() => { if (!session.closing) void checkpoint(session); }, 20_000);
      session.checkpointTimer.unref();
      disconnectedCleanup(session);
      try { await navigate(session, url); }
      catch {
        // Keep the address bar available even when a particular website refuses navigation.
        session.currentUrl = url;
      }
      if (session.closing) throw new RemoteBrowserError("provider", "prepare", "provider_error");
      if (!await validateOperatorSession(session)) throw new RemoteBrowserError("provider", "prepare", "provider_auth");
      return { session: { sessionId, liveUrl: session.liveUrl, currentUrl: session.currentUrl, expiresAt: session.expiresAt }, viewerToken: session.viewerToken, reused: false };
    } catch (error) {
      if (central && profile) {
        const current = await centralBrowserControl().catch(() => null);
        if (current && current.revision !== central.revision) await profile.erase().catch(() => undefined);
      }
      await worker?.cleanup().catch(() => undefined); await profile?.release().catch(() => undefined);
      if (error instanceof RemoteBrowserError) throw error;
      // Log a safe category, never exception text containing visited URLs,
      // proxy credentials, website cookies or browser-profile data.
      const type = error instanceof Error ? error.name : "Unknown";
      const code = (error as { code?: unknown })?.code;
      logger.warn({ failureType: type, failureCode: typeof code === "string" && /^[A-Z0-9_]{1,40}$/.test(code) ? code : undefined },
        "Private browser worker could not start.");
      if (type === "BrowserProfileBusyError") throw new RemoteBrowserError("profile_busy", "prepare");
      throw new RemoteBrowserError("provider", "prepare", "provider_error");
    } finally { starting--; }
  });
}
function viewerCookie(sessionId: string, cookie: string | undefined) {
  const name = `${remoteBrowserViewerCookieName(sessionId)}=`;
  return cookie?.split(";").find(part => part.trim().startsWith(name))?.trim().slice(name.length) ?? "";
}
function validViewer(session: ActiveSession, cookie: string | undefined) {
  const value = viewerCookie(session.sessionId, cookie);
  return Boolean(value && equal(value, session.viewerToken));
}
export async function getRemoteBrowserViewerToken(sessionId: string, ownerId: string): Promise<string | null> {
  const session = sessionsById.get(sessionId);
  return session?.ownerId === ownerId ? session.viewerToken : null;
}
export async function getRemoteBrowserViewerHtml(sessionId: string, cookie: string | undefined, ownerId: string, origin?: string): Promise<string | null> {
  const value = viewerCookie(sessionId, cookie), launch = openBrowserLaunch(value, sessionId, origin);
  if (launch) {
    if (launch.ownerId !== ownerId) return null;
    return renderVideoViewer({ sessionId, ticket: browserLaunchSocketTicket(value, launch.origin), market: launch.market });
  }
  const session = sessionsById.get(sessionId);
  if (!session || session.ownerId !== ownerId || !validViewer(session, cookie)) return null;
  const ticket = randomBytes(32).toString("base64url");
  session.socketTicket = { value: ticket, expires: Date.now() + 60_000 };
  return renderVideoViewer({ sessionId, ticket, market: session.market });
}
/** Internal authorization metadata only; never serialize the launch to clients. */
export function getRemoteBrowserLaunch(sessionId: string, cookie: string | undefined, origin?: string) {
  return openBrowserLaunch(viewerCookie(sessionId, cookie), sessionId, origin);
}
export async function getRemoteBrowserDownload(sessionId: string, downloadId: string, cookie: string | undefined, ownerId: string) {
  const session = sessionsById.get(sessionId);
  if (!session || session.ownerId !== ownerId || !validViewer(session, cookie)) return null;
  const download = session.downloads.get(downloadId);
  if (!download) return null;
  return { stream: await download.createReadStream(), name: download.suggestedFilename().replace(/[\r\n]/g, "").slice(0, 200) };
}
export async function closeRemoteBrowserSession(ownerId: string, sessionId: string): Promise<boolean> {
  const session = sessionsById.get(sessionId);
  if (!session || session.ownerId !== ownerId) return false;
  await closeActiveSession(session); return true;
}
export function ownsPreparedBrowserSession(ownerId: string, sessionId: string, cookie: string | undefined, origin: string): boolean {
  return openBrowserLaunch(viewerCookie(sessionId, cookie), sessionId, origin)?.ownerId === ownerId;
}
function attachViewer(session: ActiveSession, viewer: WebSocket) {
  const previous = session.viewer; session.viewer = viewer; previous?.close(1000, "Opened in another window");
  clearTimeout(session.timeout); state(session);
  viewer.on("message", (raw, binary) => {
    if (binary || session.viewer !== viewer) return;
    try {
      const data = JSON.parse(raw.toString());
      if (data && typeof data === "object") {
        if (data.type === "dialog" || data.type === "ping") void input(session, data).catch(() => undefined);
        else enqueue(session, () => input(session, data), browserMotionKey(data));
      }
    } catch { /* Ignore malformed input. */ }
  });
  viewer.on("error", () => {});
  viewer.on("close", () => {
    if (session.viewer !== viewer) return;
    session.viewer = undefined;
    // A reconnect can land on a different Autoscale node. Release the encrypted
    // profile promptly rather than renewing its lease in an invisible worker.
    void closeActiveSession(session);
  });
}
export async function handleRemoteBrowserWebSocketUpgrade(request: IncomingMessage, socket: Duplex, head: Buffer): Promise<boolean> {
  const path = request.url?.split("?")[0], match = path?.match(/^\/api\/qtone\/social-browser\/sessions\/([a-f0-9-]{36})\/ws$/i);
  if (!match) return false;
  const session = sessionsById.get(match[1]);
  const ticket = request.headers["sec-websocket-protocol"]?.split(",").map(value => value.trim()).find(value => value !== "qtone-video");
  const value = viewerCookie(match[1], request.headers.cookie);
  const launch = openBrowserLaunch(value, match[1], request.headers.origin);
  if (launch && request.headers.origin === launch.origin && ticket &&
      validBrowserLaunchSocketTicket(ticket, value, launch.origin)) {
    if (launch.centralOperator &&
      !await authorizeCentralOperator(launch.centralOperator, request, launch.market).catch(() => false)) {
      socket.write("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n"); socket.destroy(); return true;
    }
    viewerServer.handleUpgrade(request, socket, head, viewer => {
      let streamRequest: Record<string, any> | undefined;
      const awaitingStream = (raw: import("ws").RawData, binary: boolean) => {
        if (binary) return;
        try {
          const data = JSON.parse(raw.toString());
          if (data?.type === "stream") streamRequest = data;
        } catch { /* Only remember the latest initial video-size request. */ }
      };
      viewer.on("message", awaitingStream);
      viewer.on("error", () => {});
      viewer.send(JSON.stringify({ type: "starting" }));
      void (async () => {
        try {
          // Chromium and all its interactive commands belong to this one
          // accepted socket, regardless of which instance served POST/HTML.
          if (viewer.readyState !== WebSocket.OPEN) return;
          await startRemoteBrowserSession(launch.ownerId, launch.url, launch.viewport, launch.origin, launch.market,
            { sessionId: launch.sessionId, viewerToken: value, centralOperator: launch.centralOperator,
              operatorAuthorizationCheck: launch.centralOperator
                ? () => authorizeCentralOperator(launch.centralOperator!, request, launch.market)
                : undefined });
          const active = sessionsById.get(launch.sessionId);
          if (!active) throw new RemoteBrowserError("provider", "prepare", "connection");
          if (viewer.readyState !== WebSocket.OPEN) { await closeActiveSession(active); return; }
          viewer.off("message", awaitingStream);
          attachViewer(active, viewer);
          if (streamRequest) enqueue(active, () => input(active, streamRequest!));
        } catch (error) {
          viewer.off("message", awaitingStream);
          const message = error instanceof RemoteBrowserError && error.code === "capacity"
            ? "All browser slots are busy. Please try again shortly."
            : error instanceof RemoteBrowserError && error.code === "profile_busy"
              ? "Your previous browser is closing. Please retry shortly."
              : "The browser could not start. Please try again.";
          if (viewer.readyState === WebSocket.OPEN) {
            viewer.send(JSON.stringify({ type: "session-failed", message }));
            viewer.close(1011, "Browser startup failed");
          }
        }
      })();
    });
    return true;
  }
  if (!session || request.headers.origin !== session.appOrigin || !validViewer(session, request.headers.cookie) ||
    !ticket || !session.socketTicket || session.socketTicket.expires < Date.now() || !equal(ticket, session.socketTicket.value)) {
    socket.write("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n"); socket.destroy(); return true;
  }
  if (!await validateOperatorSession(session)) {
    socket.write("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n"); socket.destroy(); return true;
  }
  session.socketTicket = undefined;
  viewerServer.handleUpgrade(request, socket, head, viewer => attachViewer(session, viewer));
  return true;
}
export async function closeAllRemoteBrowserSessions() {
  shuttingDown = true;
  await Promise.all([...sessionsById.values()].map(closeActiveSession));
  await Promise.allSettled([...ownerQueues.values()]);
  await Promise.all([...sessionsById.values()].map(closeActiveSession));
}
