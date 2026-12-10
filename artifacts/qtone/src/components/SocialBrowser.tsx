import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Globe2, LoaderCircle, X } from "lucide-react";
import { brandName } from "@/lib/platform-brand";
import {
  closeQtoneRemoteBrowserSession,
  startQtoneRemoteBrowserSession,
  startCentralSocialBrowser,
  type CentralSocialPlatform,
  type QtoneRemoteBrowserSession,
} from "@workspace/api-client-react";
import "./SocialBrowser.css";

export type SocialBrowserPlatform =
  | "web"
  | "youtube"
  | "instagram"
  | "facebook"
  | "tiktok"
  | "x"
  | "snapchat";

export interface SocialBrowserProps {
  platform: SocialBrowserPlatform;
  initialUrl: string;
  creatorLabel: string;
  onClose: () => void;
  showHeader?: boolean;
  centralOperatorPlatform?: CentralSocialPlatform;
}

const platformNames: Record<SocialBrowserPlatform, string> = {
  web: "Web",
  youtube: "YouTube",
  instagram: "Instagram",
  facebook: "Facebook",
  tiktok: "TikTok",
  x: "X",
  snapchat: "Snapchat",
};

function browserErrorMessage(error: unknown): string {
  const apiError = typeof error === "object" && error !== null
    ? error as { status?: unknown; data?: { error?: unknown } }
    : null;
  const status = Number(apiError?.status ?? 0);
  if ([401, 403, 429, 503].includes(status) && typeof apiError?.data?.error === "string" && apiError.data.error.length < 240) return apiError.data.error;
  if (status === 401) return "The browser request could not be verified. Refresh and try again.";
  if (status === 403) return "This account cannot start a browser session right now.";
  if ((status === 429 || status === 503) && typeof apiError?.data?.error === "string" && apiError.data.error.length < 240) {
    return apiError.data.error;
  }
  if (status === 429) return "The browser is busy. Close another session and retry.";
  return "The remote browser could not start. Please retry in a moment.";
}

function getViewport(element: HTMLElement | null) {
  const bounds = element?.getBoundingClientRect();
  return {
    width: Math.max(320, Math.min(3840, Math.round(bounds?.width || window.innerWidth || 1280))),
    height: Math.max(64, Math.min(2160, Math.round((bounds?.height || window.innerHeight || 800) - 54))),
  };
}

export function SocialBrowser({
  platform,
  initialUrl,
  creatorLabel,
  onClose,
  showHeader = true,
  centralOperatorPlatform,
}: SocialBrowserProps) {
  const [session, setSession] = useState<QtoneRemoteBrowserSession | null>(null);
  const [error, setError] = useState("");
  const sessionRef = useRef<QtoneRemoteBrowserSession | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const browserRef = useRef<HTMLElement | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const startGeneration = useRef(0);
  const startingRequest = useRef<AbortController | null>(null);

  useLayoutEffect(() => {
    const root = browserRef.current;
    if (!root) return;
    let frame = 0;
    const measure = () => {
      if (window.innerWidth > 760 && !(window.innerWidth <= 1100 && window.innerHeight <= 520)) { root.style.removeProperty("--sb-fit-height"); return; }
      const visual = window.visualViewport;
      let bottom = (visual?.offsetTop ?? 0) + (visual?.height ?? window.innerHeight);
      const host = root.closest(".workspace-channel-host");
      const fullScreen = getComputedStyle(root).position === "fixed" || (host !== null && getComputedStyle(host).position === "fixed");
      const navigation = document.querySelector(".social-mobile-nav")?.getBoundingClientRect();
      if (!fullScreen && navigation?.height) bottom = Math.min(bottom, navigation.top);
      // Respect a creator window's own clipped bounds as well as the phone's fixed navigation.
      if (!fullScreen) {
        for (let node = root.parentElement; node && node !== document.body; node = node.parentElement) {
          const bounds = node.getBoundingClientRect();
          if (bounds.height > 120 && /hidden|clip/.test(getComputedStyle(node).overflowY)) bottom = Math.min(bottom, bounds.bottom);
        }
      }
      root.style.setProperty("--sb-fit-height", `${Math.max(0, Math.floor(bottom - root.getBoundingClientRect().top - (fullScreen ? 0 : 8)))}px`);
    };
    const schedule = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(measure); };
    const observer = new ResizeObserver(schedule);
    for (let node = root.parentElement; node && node !== document.body; node = node.parentElement) {
      observer.observe(node);
      for (const child of node.children) if (child !== root) observer.observe(child);
    }
    measure();
    window.addEventListener("resize", schedule);
    window.addEventListener("scroll", schedule, true);
    window.visualViewport?.addEventListener("resize", schedule);
    window.visualViewport?.addEventListener("scroll", schedule);
    return () => {
      observer.disconnect(); cancelAnimationFrame(frame);
      window.removeEventListener("resize", schedule);
      window.removeEventListener("scroll", schedule, true);
      window.visualViewport?.removeEventListener("resize", schedule);
      window.visualViewport?.removeEventListener("scroll", schedule);
    };
  }, []);

  const startSession = useCallback(async () => {
    startingRequest.current?.abort();
    const controller = new AbortController();
    startingRequest.current = controller;
    const generation = ++startGeneration.current;
    setSession(null);
    setError("");
    try {
      const created = centralOperatorPlatform ? await startCentralSocialBrowser({
        platform: centralOperatorPlatform,
        viewport: getViewport(viewportRef.current),
      }, { signal: controller.signal }) : await startQtoneRemoteBrowserSession({
        url: initialUrl,
        viewport: getViewport(viewportRef.current),
      }, { signal: controller.signal });
      if (generation !== startGeneration.current) {
        void closeQtoneRemoteBrowserSession(created.sessionId).catch(() => undefined);
        return;
      }
      sessionRef.current = created;
      setSession(created);
    } catch (requestError) {
      if (generation === startGeneration.current) setError(browserErrorMessage(requestError));
    } finally {
      if (startingRequest.current === controller) startingRequest.current = null;
    }
  }, [initialUrl, centralOperatorPlatform]);

  useEffect(() => {
    void startSession();
    return () => {
      startGeneration.current += 1;
      startingRequest.current?.abort();
      const active = sessionRef.current;
      sessionRef.current = null;
      if (active) void closeQtoneRemoteBrowserSession(active.sessionId).catch(() => undefined);
    };
  }, [startSession]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let frameTimer: ReturnType<typeof setTimeout> | undefined;
    const fail = (message: string) => {
      const active = sessionRef.current;
      if (!active || active.sessionId !== session?.sessionId) return;
      clearTimeout(timer);
      clearTimeout(frameTimer);
      sessionRef.current = null;
      setSession(null);
      setError(message);
      void closeQtoneRemoteBrowserSession(active.sessionId).catch(() => undefined);
    };
    if (session) {
      frameTimer = setTimeout(() => fail("The secure viewer was blocked or did not load. Administrators can try Private sign-in tab."), 15_000);
      timer = setTimeout(() => fail("The browser did not connect. Please try again."), 90_000);
    }
    const ended = (event: MessageEvent) => {
      const active = sessionRef.current;
      if (!active || event.origin !== window.location.origin || event.source !== iframeRef.current?.contentWindow ||
        event.data?.sessionId !== active.sessionId) return;
      if (event.data.type === "qtone:browser-loaded") { clearTimeout(frameTimer); return; }
      if (event.data.type === "qtone:browser-ready") { clearTimeout(frameTimer); clearTimeout(timer); return; }
      if (event.data.type !== "qtone:browser-ended") return;
      fail(typeof event.data.message === "string" && event.data.message.length < 240
        ? event.data.message : "Browser disconnected. Try again to restore your saved logins.");
    };
    window.addEventListener("message", ended);
    return () => { clearTimeout(frameTimer); clearTimeout(timer); window.removeEventListener("message", ended); };
  }, [session]);

  const close = () => {
    startGeneration.current += 1;
    startingRequest.current?.abort();
    const active = sessionRef.current;
    sessionRef.current = null;
    if (active) void closeQtoneRemoteBrowserSession(active.sessionId).catch(() => undefined);
    onClose();
  };

  return (
    <section
      ref={browserRef}
      className="social-browser"
      aria-label={`${platformNames[platform]} browser for ${creatorLabel}`}
      data-platform={platform}
      data-show-header={showHeader}
      data-testid="social-browser"
    >
      {showHeader && (
        <header className="social-browser__header">
          <div className="social-browser__identity">
            <span className="social-browser__mark" aria-hidden="true"><Globe2 size={18} /></span>
            <div className="social-browser__title">
              <span className="social-browser__eyebrow">{brandName} · In-app browser</span>
              <strong>{creatorLabel}</strong>
            </div>
            <span className="social-browser__platform">{platformNames[platform]}</span>
          </div>
          <button className="social-browser__close" type="button" onClick={close} aria-label="Close browser" data-testid="social-browser-close">
            <X size={18} aria-hidden="true" />
            <span>Close</span>
          </button>
        </header>
      )}

      <div ref={viewportRef} className="social-browser__viewport" data-testid="social-browser-viewport">
        {session ? (
          <iframe
            ref={iframeRef}
            className="social-browser__frame"
            src={session.liveUrl}
            title={`Live browser for ${creatorLabel}`}
            sandbox="allow-same-origin allow-scripts allow-forms allow-downloads allow-modals"
            allow="clipboard-read; clipboard-write; autoplay; encrypted-media; picture-in-picture; fullscreen"
            referrerPolicy="no-referrer"
            onLoad={() => {
              try {
                const frame = iframeRef.current;
                if (!frame || frame.contentWindow?.location.href === "about:blank" || frame.contentDocument?.getElementById("video")) return;
              } catch { /* The controlled viewer must stay on this application's origin. */ }
              const active = sessionRef.current;
              sessionRef.current = null;
              setSession(null);
              setError("The browser view could not load. Refresh and try again.");
              if (active) void closeQtoneRemoteBrowserSession(active.sessionId).catch(() => undefined);
            }}
            onClick={() => iframeRef.current?.focus()}
            data-testid="social-browser-frame"
          />
        ) : error ? (
          <div className="social-browser__state" role="alert">
            <p>{error}</p>
            <button className="social-browser__retry" type="button" onClick={() => void startSession()} data-testid="social-browser-retry">
              Try again
            </button>
          </div>
        ) : (
          <div className="social-browser__state" role="status" aria-live="polite">
            <LoaderCircle className="social-browser__spinner" size={24} aria-hidden="true" />
            <p>Starting your browser session…</p>
          </div>
        )}
      </div>
    </section>
  );
}

export default SocialBrowser;
