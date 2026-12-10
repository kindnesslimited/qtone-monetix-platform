import { type ReactNode, useEffect, useRef, useState } from "react";
import { Play, Video } from "lucide-react";
import { Link } from "wouter";
import { brandName } from "@/lib/platform-brand";
import { useFullscreenChannelOpen, useInsideFullscreenChannel } from "./FullscreenChannel";
import "./CreatorVideoFeed.css";

export type CreatorVideoContentRow = {
  id: string;
  creatorName: string;
  creatorHandle: string;
  title: string;
  description: string;
  category: string;
  contentType: string;
  thumbnailUrl: string | null;
  sourcePlatform: string | null;
  sourceUrl: string | null;
  isCreatorProfile?: boolean;
};

export type CreatorVideoFeedProps = {
  content: CreatorVideoContentRow[];
  /** Renders the real player for the single active reel. Only the active reel is mounted. */
  renderActive: (row: CreatorVideoContentRow) => ReactNode;
  onOpenCreator?: (creatorHandle: string) => void;
  selectedCreatorName?: string | null;
  hasMore?: boolean;
  loadingMore?: boolean;
  onEndReached?: () => void;
  /** Include non-video posts (used by full-view channel reader). */
  includeAll?: boolean;
  /** Include photos in the default video-and-photo discovery stream. */
  includeImages?: boolean;
  endMessage?: ReactNode;
  fill?: boolean;
  /** Stable per-feed return position; never stores member identifiers. */
  stateKey?: string;
  paused?: boolean;
  onActivate?: () => void;
};

function sourceLabel(platform: string | null): string | null {
  if (!platform) return null;
  const labels: Record<string, string> = {
    youtube: "YouTube",
    instagram: "Instagram",
    tiktok: "TikTok",
    facebook: "Facebook",
    x: "X",
    snapchat: "Snapchat",
  };
  return labels[platform.toLowerCase()] ?? platform;
}

export default function CreatorVideoFeed({
  content, renderActive, onOpenCreator, selectedCreatorName, hasMore, loadingMore, onEndReached, includeAll, includeImages, endMessage, fill, stateKey, paused = false, onActivate,
}: CreatorVideoFeedProps) {
  const rows = includeAll ? content : content.filter(
    (row) => row.isCreatorProfile || row.contentType === "video" || row.contentType === "short_video" || (includeImages && row.contentType === "image"),
  );
  const [activeId, setActiveId] = useState<string | null>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const endRef = useRef(onEndReached);
  endRef.current = onEndReached;
  const ids = rows.map(row => row.id).join("|");
  const current = rows.some(row => row.id === activeId) ? activeId : rows[0]?.id ?? null;
  const restoredKey = useRef<string | null>(null);
  const currentRef = useRef(current);
  currentRef.current = current;
  useEffect(() => {
    const root = scrollerRef.current;
    if (!root || !stateKey || !rows.length || restoredKey.current === stateKey) return;
    restoredKey.current = stateKey;
    try {
      const saved = JSON.parse(sessionStorage.getItem(`qtone-feed:${stateKey}`) ?? 'null');
      if (saved && typeof saved.id === 'string' && rows.some(row => row.id === saved.id)) {
        setActiveId(saved.id);
        requestAnimationFrame(() => {
          const slide = Array.from(root.querySelectorAll<HTMLElement>('[data-reel-id]')).find(el => el.dataset.reelId === saved.id);
          if (slide) root.scrollTo({ top: slide.offsetTop - root.offsetTop });
        });
      } else { root.scrollTo({ top: 0 }); setActiveId(rows[0]?.id ?? null); }
    } catch { /* Optional position storage does not gate browsing. */ }
  }, [stateKey, ids]);
  useEffect(() => {
    const root = scrollerRef.current;
    if (!stateKey || !root) return;
    const save = () => {
      try { sessionStorage.setItem(`qtone-feed:${stateKey}`, JSON.stringify({ id: currentRef.current })); }
      catch { /* Browsing works with storage disabled. */ }
    };
    window.addEventListener('pagehide', save);
    return () => { save(); window.removeEventListener('pagehide', save); };
  }, [stateKey]);
  useEffect(() => {
    if (!stateKey || !current) return;
    try { sessionStorage.setItem(`qtone-feed:${stateKey}`, JSON.stringify({ id: current })); } catch { /* Optional. */ }
  }, [stateKey, current]);

  useEffect(() => {
    const root = scrollerRef.current;
    if (!root || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(entries => {
      const best = entries.filter(e => e.isIntersecting && e.intersectionRatio >= 0.6)
        .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
      const id = best ? (best.target as HTMLElement).dataset.reelId : undefined;
      if (id) setActiveId(id);
    }, { root, threshold: [0.6, 0.9] });
    root.querySelectorAll<HTMLElement>("[data-reel-id]").forEach(node => observer.observe(node));
    return () => observer.disconnect();
  }, [ids]);

  const fullscreenOpen = useFullscreenChannelOpen();
  const inside = useInsideFullscreenChannel();
  const [visible, setVisible] = useState(() => typeof document === "undefined" || document.visibilityState !== "hidden");
  useEffect(() => {
    if (typeof document === "undefined") return;
    const changed = () => setVisible(document.visibilityState !== "hidden");
    document.addEventListener("visibilitychange", changed);
    return () => document.removeEventListener("visibilitychange", changed);
  }, []);
  const suspended = paused || !visible || (fullscreenOpen && !inside);
  // Bounded auto-fill: when loaded pages hold no reel rows, fetch at most 3 more pages automatically.
  const emptyFills = useRef(0);
  if (rows.length) emptyFills.current = 0;
  useEffect(() => {
    if (rows.length || !hasMore || loadingMore || emptyFills.current >= 3) return;
    emptyFills.current += 1;
    endRef.current?.();
  }, [rows.length, hasMore, loadingMore]);
  // Size the reel from its own visible top, not from the top of the scroll
  // container. The latter made the first reel extend beneath the viewport
  // controls and hid its title/creator details on shorter screens.
  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller || fill) return;
    const section = scroller.parentElement as HTMLElement;
    const findScrollRoot = () => {
      let root: HTMLElement | null = scroller.parentElement;
      while (root && root !== document.body && root !== document.documentElement) {
        const overflowY = getComputedStyle(root).overflowY;
        if (overflowY === "auto" || overflowY === "scroll" || overflowY === "overlay") return root;
        root = root.parentElement;
      }
      return null;
    };
    const measure = () => {
      const vh = window.visualViewport?.height ?? window.innerHeight;
      const root = scroller.closest<HTMLElement>("[data-workspace-outlet]") ?? findScrollRoot();
      let top = 0, bottom = vh;
      if (root) {
        const r = root.getBoundingClientRect();
        top = Math.max(0, r.top); bottom = Math.min(vh, r.bottom);
      } else {
        const header = document.querySelector<HTMLElement>(".site-header");
        if (header && getComputedStyle(header).position !== "static") top = header.getBoundingClientRect().height;
      }
      const nav = document.querySelector<HTMLElement>(".social-mobile-nav");
      if (nav && getComputedStyle(nav).position === "fixed" && nav.offsetHeight) bottom = Math.min(bottom, nav.getBoundingClientRect().top);
      const reel = scroller.getBoundingClientRect();
      if (reel.bottom <= top + 24 || reel.top >= bottom) return;
      const visibleTop = Math.max(top, reel.top);
      const height = `${Math.max(160, Math.round(bottom - visibleTop - 8))}px`;
      if (section.style.getPropertyValue("--reel-h") !== height) section.style.setProperty("--reel-h", height);
    };
    // Defer layout writes until after observer delivery; never observe the
    // content whose height is set by this measurement.
    let frame = 0;
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(() => { frame = 0; measure(); });
    };
    schedule();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(schedule) : null;
    const root = scroller.closest<HTMLElement>("[data-workspace-outlet]") ?? findScrollRoot();
    if (root) ro?.observe(root);
    window.addEventListener("resize", schedule);
    window.visualViewport?.addEventListener("resize", schedule);
    document.addEventListener("scroll", schedule, true);
    return () => {
      ro?.disconnect();
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", schedule);
      window.visualViewport?.removeEventListener("resize", schedule);
      document.removeEventListener("scroll", schedule, true);
    };
  }, [fill, rows.length > 0]);
  const activeIndex = rows.findIndex(row => row.id === current);
  const moveTo = (index: number) => {
    const root = scrollerRef.current;
    const next = Math.max(0, Math.min(rows.length - 1, index));
    const slide = root?.querySelectorAll<HTMLElement>("[data-reel-id]")[next];
    if (!root || !slide || !rows[next]) return;
    // Activate through the visibility observer after the snap transition.
    // Activating early repeatedly mounts old/new iframes during smooth scroll.
    if (typeof IntersectionObserver === "undefined") setActiveId(rows[next].id);
    root.scrollTo({ top: slide.offsetTop - root.offsetTop, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  };
  useEffect(() => {
    if (hasMore && !loadingMore && activeIndex >= rows.length - 2 && activeIndex >= 0) endRef.current?.();
  }, [activeIndex, rows.length, hasMore, loadingMore]);

  if (!rows.length) {
    return (
      <section className="qtone-video-feed" aria-label={includeAll || includeImages ? "Posts" : "Videos"}>
        <div className="qtone-video-feed__empty" role="status">
          <div>
            <span className="qtone-video-feed__empty-mark" aria-hidden="true"><Video size={19} /></span>
            <h3>{selectedCreatorName ? `No posts from ${selectedCreatorName} yet` : includeAll || includeImages ? "No posts yet" : "No videos yet"}</h3>
            {hasMore && <button type="button" className="qtone-video-feed__empty-link" disabled={loadingMore} onClick={() => endRef.current?.()} data-testid="button-reel-load-more">{loadingMore ? "Loading" : "Load more"}</button>}
            {!selectedCreatorName && !hasMore && <Link href="/studio" className="qtone-video-feed__empty-link">{includeAll ? "Create a post" : "Share a video"}</Link>}
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className={`qtone-video-feed qtone-reel${fill ? " qtone-reel--fill" : ""}`} aria-label={includeAll || includeImages ? "Creator posts" : "Videos"} aria-roledescription="scrolling feed">
      <div className="qtone-reel__scroller" ref={scrollerRef} tabIndex={0} data-testid="reel-scroller"
        onKeyDown={event => {
          if (event.target !== event.currentTarget || !["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
          event.preventDefault();
          const next = event.key === "Home" ? 0 : event.key === "End" ? rows.length - 1
            : Math.max(0, Math.min(rows.length - 1, activeIndex + (event.key === "ArrowDown" ? 1 : -1)));
          moveTo(next);
        }}>
        {rows.map((row, index) => {
          const active = row.id === current;
          return (
            <article
              className={`qtone-reel__slide${active ? " is-active" : ""}`}
              key={row.id}
              data-reel-id={row.id}
              aria-label={`${index + 1} of ${rows.length}${hasMore ? "+" : ""}: ${row.title}`}
              data-testid={`reel-${row.id}`}
            >
              <div className="qtone-reel__stage">
                {active && !suspended ? renderActive(row) : (
                  <button
                    type="button"
                    className={`qtone-reel__poster${row.isCreatorProfile ? " qtone-reel__poster--profile" : ""}`}
                    onClick={(event) => { setActiveId(row.id); onActivate?.(); event.currentTarget.closest("article")?.scrollIntoView({ behavior: "smooth", block: "start" }); }}
                    aria-label={row.isCreatorProfile ? `View ${row.creatorName}'s profile` : `Play ${row.title}`}
                  >
                    {row.thumbnailUrl
                      ? <img src={row.thumbnailUrl} alt="" loading="lazy" />
                      : <span className="qtone-video-feed__fallback-mark">{brandName.slice(0, 1)}</span>}
                    {!row.isCreatorProfile && <span className="qtone-video-feed__play" aria-hidden="true"><Play size={17} fill="currentColor" /></span>}
                  </button>
                )}
              </div>
              <div className="qtone-reel__meta">
                <div className="qtone-reel__byline">
                  <button
                    type="button"
                    className="qtone-reel__creator"
                    onClick={() => onOpenCreator?.(row.creatorHandle)}
                    disabled={!onOpenCreator}
                    aria-label={`Open ${row.creatorName}`}
                    data-testid={`button-reel-creator-${row.id}`}
                  >
                    <span className="qtone-video-feed__avatar" aria-hidden="true">{row.creatorName.trim().slice(0, 1) || "Q"}</span>
                    <span className="qtone-reel__creator-copy">
                      <strong>{row.creatorName}</strong>
                      <small>@{row.creatorHandle}</small>
                    </span>
                  </button>
                  <div className="qtone-reel__tags" aria-label="Post details">
                    {row.category && <span className="qtone-reel__tag">{row.category}</span>}
                    {sourceLabel(row.sourcePlatform) && <span className="qtone-reel__tag qtone-reel__tag--source">{sourceLabel(row.sourcePlatform)}</span>}
                    <span className="qtone-reel__tag qtone-reel__tag--count">{index + 1} / {rows.length}{hasMore ? "+" : ""}</span>
                  </div>
                </div>
                {row.sourcePlatform?.toLowerCase() !== 'youtube' && <p className="qtone-reel__title" dir="auto" title={row.title || "Untitled post"}>{row.title?.trim() || "Untitled post"}</p>}
                {row.sourcePlatform?.toLowerCase() !== 'youtube' && row.description?.trim() && <p className="qtone-reel__description" dir="auto">{row.description.trim()}</p>}
              </div>
            </article>
          );
        })}
        {hasMore && <div className="qtone-reel__more" role="status">{loadingMore ? "Loading" : ""}</div>}
        {!hasMore && endMessage && <div className="qtone-reel__more" role="status">{endMessage}</div>}
      </div>
    </section>
  );
}
