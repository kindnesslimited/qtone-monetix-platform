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
  fill?: boolean;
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
  content, renderActive, onOpenCreator, selectedCreatorName, hasMore, loadingMore, onEndReached, includeAll, fill,
}: CreatorVideoFeedProps) {
  const rows = includeAll ? content : content.filter(
    (row) => row.contentType === "video" || row.contentType === "short_video",
  );
  const [activeId, setActiveId] = useState<string | null>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const endRef = useRef(onEndReached);
  endRef.current = onEndReached;
  const ids = rows.map(row => row.id).join("|");
  const current = rows.some(row => row.id === activeId) ? activeId : rows[0]?.id ?? null;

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
  const suspended = fullscreenOpen && !inside;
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
      const root = findScrollRoot();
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
      section.style.setProperty("--reel-h", `${Math.max(160, Math.round(bottom - visibleTop - 8))}px`);
    };
    measure();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    if (scroller.parentElement) ro?.observe(scroller.parentElement);
    const root = findScrollRoot();
    if (root) ro?.observe(root);
    window.addEventListener("resize", measure);
    window.visualViewport?.addEventListener("resize", measure);
    document.addEventListener("scroll", measure, true);
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", measure);
      window.visualViewport?.removeEventListener("resize", measure);
      document.removeEventListener("scroll", measure, true);
    };
  }, [fill, rows.length > 0]);
  const activeIndex = rows.findIndex(row => row.id === current);
  useEffect(() => {
    if (hasMore && !loadingMore && activeIndex >= rows.length - 2 && activeIndex >= 0) endRef.current?.();
  }, [activeIndex, rows.length, hasMore, loadingMore]);

  if (!rows.length) {
    return (
      <section className="qtone-video-feed" aria-label={includeAll ? "Posts" : "Videos"}>
        <div className="qtone-video-feed__empty" role="status">
          <div>
            <span className="qtone-video-feed__empty-mark" aria-hidden="true"><Video size={19} /></span>
            <h3>{selectedCreatorName ? `No posts from ${selectedCreatorName} yet` : includeAll ? "No posts yet" : "No videos yet"}</h3>
            {hasMore && <button type="button" className="qtone-video-feed__empty-link" disabled={loadingMore} onClick={() => endRef.current?.()} data-testid="button-reel-load-more">{loadingMore ? "Loading" : "Load more"}</button>}
            {!selectedCreatorName && !hasMore && <Link href="/studio" className="qtone-video-feed__empty-link">{includeAll ? "Create a post" : "Share a video"}</Link>}
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className={`qtone-video-feed qtone-reel${fill ? " qtone-reel--fill" : ""}`} aria-label={includeAll ? "Creator posts" : "Videos"} aria-roledescription="scrolling feed">
      <div className="qtone-reel__scroller" ref={scrollerRef} tabIndex={0} data-testid="reel-scroller">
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
                    className="qtone-reel__poster"
                    onClick={(event) => { setActiveId(row.id); event.currentTarget.closest("article")?.scrollIntoView({ behavior: "smooth", block: "start" }); }}
                    aria-label={`Play ${row.title}`}
                  >
                    {row.thumbnailUrl
                      ? <img src={row.thumbnailUrl} alt="" loading="lazy" />
                      : <span className="qtone-video-feed__fallback-mark">{brandName.slice(0, 1)}</span>}
                    <span className="qtone-video-feed__play" aria-hidden="true"><Play size={17} fill="currentColor" /></span>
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
                <p className="qtone-reel__title" dir="auto" title={row.title || "Untitled post"}>{row.title?.trim() || "Untitled post"}</p>
                {row.description?.trim() && <p className="qtone-reel__description" dir="auto">{row.description.trim()}</p>}
              </div>
            </article>
          );
        })}
        {hasMore && <div className="qtone-reel__more" role="status">{loadingMore ? "Loading" : ""}</div>}
      </div>
    </section>
  );
}
