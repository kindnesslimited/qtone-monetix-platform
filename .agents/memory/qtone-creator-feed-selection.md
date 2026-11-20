---
name: QTONE creator-focused discovery
description: Discovery feed selection, pagination, and creator live playback expectations.
---

On Discover, selecting a creator keeps the feed focused on that creator while members browse videos and posts. Clearing the selection restores the full creator feed. Keep eligible live radio and provider-confirmed social video accessible from the selected creator profile, subject to QTONE media access rules.

**Why:** The user requested persistent creator-specific browsing, a clear way to return to all creators, and member playback for live creator channels.

**How to apply:** Preserve creator selection across feed scrolling and content opening; paginate so older eligible works remain reachable. Do not present unconfirmed broadcasts as live, and keep media access limits enforced for each playback type.

Keep discovery wording minimal. Do not restore the promotional headings “QTONE creator videos”, “Watch what moves you”, “THE QTONE FEED”, or “Find your next favorite”.

**Why:** The user explicitly requested their removal and said too many words make the system worse.

**How to apply:** Keep functional filters and the selected creator's name, but avoid adding replacement slogans. Keep post titles readable and wrapping on narrow and wide screens.

Opening a selected website or social channel should use the full central content area below “Creators to explore,” with a short Back control—not the full viewport. Keep the header, creator explorer and surrounding navigation visible and usable. When no creator is selected, browse available videos in a vertical, one-at-a-time scrolling feed.

**Why:** The user requested full-space channel viewing and TikTok-like video scrolling, then explicitly clarified on 2026-11-03 that every view must remain within the changing center, not cover the surrounding menus.

**How to apply:** Scope channel display, scroll handling and focus to the central outlet. Keep an obvious way back to the selected creator, stop background playback, preserve access and qualified-view checks, and use supported imported-post embeds when providers do not permit full-profile embedding.

Reel height must be measured from the visible top of the reel to the bottom of its nearest clipped viewport, not from the scroll container's top.

**Why:** Discovery controls share the center scroll pane with the reel; measuring from the pane top lets the embedded player extend below the viewport and hides its title and creator details.

**How to apply:** Recalculate on ancestor scrolling and viewport resizing, then fit the player and metadata into the visible space without changing media aspect ratio.

External creator websites need their own origin in the sandbox for cookies/storage/login; an opaque-origin frame breaks sessions. Even with storage permission, third-party-cookie and OAuth/frame restrictions can prevent embedded sign-in.

**Why:** The user reported website login failing in the embedded viewer. A missing same-origin sandbox permission was a concrete cause; browser privacy restrictions remain outside the app's control.

**How to apply:** Grant origin/storage only to vetted cross-origin HTTPS website frames, keep top navigation restricted, and offer user-initiated secure external sign-in when the browser/provider requires it. Never collect external website credentials in the platform.
