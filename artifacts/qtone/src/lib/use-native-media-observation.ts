import { useEffect, type RefObject } from "react";
import { recordQtoneMediaObservation } from "@workspace/api-client-react";

/**
 * Observational only: never awards money, never infers cross-origin player
 * activity. Counts actual playing wall time, excluding pause/buffer/seek.
 */
export function useNativeMediaObservation({
  contentId, enabled, mediaRef, ready,
}: { contentId: string; enabled: boolean; ready: boolean; mediaRef: RefObject<HTMLMediaElement | null> }) {
  useEffect(() => {
    const media = mediaRef.current;
    if (!enabled || !ready || !media) return;
    const sessionId = crypto.randomUUID();
    let started = false;
    let stopped = false;
    let seconds = 0;
    let ticking = false;
    let previous = performance.now();
    const advance = () => {
      const now = performance.now();
      if (ticking && !document.hidden && !media.paused && !media.seeking && media.readyState >= 3) {
        seconds += Math.min(2, (now - previous) / 1000);
      }
      previous = now;
    };
    const send = (event: "start" | "progress" | "pause" | "complete") => {
      if (stopped || (!started && event !== "start")) return;
      void recordQtoneMediaObservation(contentId, {
        sessionId, event, playedSeconds: Math.floor(seconds),
      }, { keepalive: true }).then(result => { if (!result.recorded) stopped = true; })
        .catch(() => { /* Telemetry failure must not interrupt media or award a synthetic view. */ });
    };
    const play = () => {
      previous = performance.now(); ticking = true;
      if (!started) { started = true; send("start"); }
    };
    const pause = () => { advance(); ticking = false; send("pause"); };
    const complete = () => { advance(); ticking = false; send("complete"); };
    const hidden = () => { if (document.hidden) pause(); else if (!media.paused && media.readyState >= 3) play(); };
    media.addEventListener("playing", play);
    for (const event of ["pause", "waiting", "seeking"]) media.addEventListener(event, pause);
    media.addEventListener("ended", complete);
    document.addEventListener("visibilitychange", hidden);
    const tick = window.setInterval(advance, 1000);
    const heartbeat = window.setInterval(() => { advance(); if (ticking) send("progress"); }, 15_000);
    if (!media.paused && media.readyState >= 3) play();
    return () => {
      pause();
      clearInterval(tick); clearInterval(heartbeat);
      media.removeEventListener("playing", play);
      for (const event of ["pause", "waiting", "seeking"]) media.removeEventListener(event, pause);
      media.removeEventListener("ended", complete);
      document.removeEventListener("visibilitychange", hidden);
    };
  }, [contentId, enabled, ready, mediaRef]);
}
