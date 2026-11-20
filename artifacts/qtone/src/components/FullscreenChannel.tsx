import { createContext, type ReactNode, useContext, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft } from "lucide-react";
import "./CreatorVideoFeed.css";

/* Global "a channel view is open" signal so background reels unmount their players. */
let openCount = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach(fn => fn());
const subscribe = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
export function useFullscreenChannelOpen(): boolean {
  return useSyncExternalStore(subscribe, () => openCount > 0, () => false);
}
const InsideFullscreen = createContext(false);
export function useInsideFullscreenChannel(): boolean { return useContext(InsideFullscreen); }

/**
 * In-app channel view that fills ONLY the workspace center (below the creator strip).
 * Header, rails and navigation stay usable. Escape or Back restores the creator view, focus and center scroll.
 */
export default function FullscreenChannel({ label, title, onClose, onOpenChange, actions, children }: {
  actions?: ReactNode;
  label: string;
  title: string;
  onClose: () => void;
  onOpenChange?: (open: boolean) => void;
  children: ReactNode;
}) {
  const [host] = useState(() => document.getElementById("workspace-channel-host"));
  const regionRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const onOpenChangeRef = useRef(onOpenChange);
  onOpenChangeRef.current = onOpenChange;

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const outlet = document.querySelector<HTMLElement>("[data-workspace-outlet]");
    const scrollTop = outlet?.scrollTop ?? 0;
    // Only the covered center content is made inert; header, rails and strip stay interactive.
    const prevInert = outlet?.inert ?? false;
    if (outlet && host) outlet.inert = true;
    openCount += 1; emit();
    onOpenChangeRef.current?.(true);
    closeRef.current?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      const active = document.activeElement;
      const region = regionRef.current;
      if (region && (region.contains(active) || active === document.body || active === null)) {
        event.stopPropagation();
        onCloseRef.current();
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      if (outlet && host) {
        outlet.inert = prevInert;
        outlet.scrollTop = scrollTop;
      }
      openCount = Math.max(0, openCount - 1); emit();
      onOpenChangeRef.current?.(false);
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, [host]);

  const view = <div ref={regionRef} className="qtone-fullchannel" role="region" aria-label={label} data-testid="dialog-fullscreen-channel">
    <div className="qtone-fullchannel__bar">
      <button ref={closeRef} type="button" className="qtone-fullchannel__close" onClick={onClose} aria-label="Close and go back" data-testid="button-close-fullscreen-channel">
        <ArrowLeft size={18} aria-hidden="true" />
        <span>Back</span>
      </button>
      <strong className="qtone-fullchannel__title">{title}</strong>
      {actions && <div className="qtone-fullchannel__actions">{actions}</div>}
    </div>
    <div className="qtone-fullchannel__body">
      <InsideFullscreen.Provider value={true}>{children}</InsideFullscreen.Provider>
    </div>
  </div>;

  // Without the workspace host (should not happen) render inline rather than covering the app.
  return host ? createPortal(view, host) : view;
}
