---
name: QTONE browser media verification
description: Distinguish browser codec support from original-media delivery failures during QA.
---

For synthetic browser playback tests, use a VP8 WebM fixture or check codec support before selecting H.264 MP4.

**Why:** the testing browser returned no H.264 support and remained at readyState zero for a valid, successfully served MP4. The same journey passed with VP8 WebM, including genuine playback qualification and repeat-view rejection.

**How to apply:** verify the media response, codec support, loadeddata/currentTime, and server qualification separately. Do not claim a server streaming failure solely because a test browser cannot decode a codec, or manufacture heartbeats to replace genuine playback.

Public browsing recordings are not evidence of an end-to-end social-provider integration.

**Why:** TikTok app review requires actual authorization and the requested API capabilities; QTONE profile tabs or YouTube playback alone cannot establish that TikTok works.

**How to apply:** label public-site demonstrations separately from provider-review recordings, disclose capture limitations, and never simulate consent, imported posts, or a connected account to fill missing evidence.
