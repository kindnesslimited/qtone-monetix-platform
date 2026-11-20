---
name: QTONE creator live listings
description: Product constraints for detecting and embedding creator livestreams.
---

QTONE can detect public YouTube live/upcoming broadcasts from a creator's saved public channel link using the public channel feed and server-side Data API; no Google sign-in is required. Instagram's `live_comments` webhook is a comment signal, not a reliable broadcast-start/end event, so keep Instagram live listings creator-controlled unless Meta adds supported status events and access. Embed a stream in QTONE only when the provider permits it; otherwise provide the official stream link.

**Why:** Automatic status must be based on a provider-confirmed live/upcoming state. A webhook notification that comments occurred does not establish when a broadcast starts or ends.

**How to apply:** Poll YouTube channel feeds in bounded batches, verify candidate video status before listing it, and keep known streams updated through `videos.list`. Keep other platforms' live controls manual unless their APIs provide a reliable status signal. Keep creator livestream listings separate from QTONE Live Game.
