---
name: QTONE/Monetix remote social browser
description: Hosting choice and security boundaries for the shared QTONE/Monetix in-app social browser.
---

Keep QTONE/Monetix in the existing member-facing PWA and host the shared browser backend in Replit rather than the radio VPS. Prefer open-source Chromium over paid browser APIs. Preserve the saved creator URL as the starting address and block private/local destinations.

**Why:** The user cannot increase RAM on the shared radio VPS and explicitly chose Replit hosting instead.

**How to apply:** Keep the PWA and market branding unchanged. Reserved VM remains an option for stable dedicated capacity, but do not insist it is required to fix cross-server browser routing. Do not bypass platform restrictions or claim unverified audio/download features.

Browser startup and its interactive transport must belong to the same accepted connection; authorization and viewer delivery must not require a particular hosting instance.

**Why:** Live Autoscale requests reached different workers: a browser launch succeeded, but another worker returned a missing viewer because it could not see the first worker's memory. A reconnect can also land elsewhere; invisible disconnected workers must release their private-profile lease promptly.

**How to apply:** Preserve encrypted, owner-bound launch authorization and durable private state. Verify cross-process routing, not merely several tabs on one server. Do not solve routing by removing profile isolation or by promising sticky hosting sessions.

Use the same browser for creator-registered social, Website and Other links.

**Why:** The user explicitly asked to apply the existing website-opening technology to links too, rather than leave separate restricted viewers.

**How to apply:** Limit changes to social browsing; do not redirect payment, authentication or unrelated application flows through a global link interceptor.

Registered users' browser profiles, cookies and logins must remain private and persist across server restarts. The user approved continuous Replit-hosted video over encrypted WebSockets instead of WebRTC. Use actual encoded Chromium tab video, not a sequence of screenshots. Users must not have purchased browser quotas or forced active-session time limits; simultaneous capacity is subject to server resources.

**Why:** The user explicitly replaced the earlier ephemeral-session approach with persistent isolated profiles and approved “Replit video streaming” when offered it instead of WebRTC.

**How to apply:** Do not reintroduce screenshot loops or call the video transport WebRTC. Verify decoding, audio, private durable storage and resource isolation before making persistence, video-quality or capacity claims. Do not activate paid services without approval.

Partition private browsing state by market, app account and device; never share social-media logins with the next account using a shared device.

**Why:** Remote website credentials belong to their owner, not everyone sharing a PWA installation, carrier address or application account on another device.

**How to apply:** Keep saved state encrypted in private durable storage. Check current account ownership when issuing a viewer connection, not just possession of an old browser-view cookie.

Keep Chromium's operating-system sandbox enabled, and do not pass application secrets into browser or media subprocess environments.

**Why:** This service opens untrusted websites on infrastructure that also runs the application; weakening process isolation risks both member profiles and application credentials.

**How to apply:** Fail explicitly if a hosting runtime cannot support the sandbox; do not silently add a no-sandbox fallback to fix startup.

The standalone browser may use the existing browser-only full-screen pattern on short landscape phone screens; closing it must return to the unchanged workspace.

**Why:** Keeping it inside a narrow center column made landscape controls unreadable. This is an exception for active browsing, not permission to redesign other PWA pages.

**How to apply:** Keep ordinary routes, menus and creator management unchanged. Fit the browser to the visual viewport and respect fixed navigation and device safe areas.

Keep the private browser-state encryption key stable across publishing changes.

**Why:** Authentication-key rotation without a browser-state migration can make saved website logins inaccessible even when their encrypted files remain.

**How to apply:** Treat key rotation as a separate migration, not a routine hosting adjustment.

Guest browser ownership must never be based on IP address and user agent.

**Why:** Many customers share carrier/proxy addresses and identical phone browsers; treating them as one visitor can replace another person's browser session. Give each browser a protected, independently generated identity and keep remote website cookies isolated.

Check actual container memory headroom before rejecting browser starts for low memory.

**Why:** Hosted Node reported much less available memory than the cgroup budget, falsely rejecting starts despite substantial container headroom. A bounded session pool is still required; removing every limit does not create capacity for millions of browsers.

**How to apply:** Compare resource metrics rather than treating a single host-level free-memory reading as the container's admission budget.

Most customers use phones; the user calls phone access the key to the system.

**Why:** The user explicitly stated that more customers use phones.

**How to apply:** Verify browser viewport sizing, scrolling, typing and navigation on phone screens, not just desktop.

Keep browser-profile storage off the interactive input queue; coalesce consecutive motion updates without losing gesture boundaries or typed characters.

**Why:** Phone swipes generated a backlog while remote profile saves waited on storage. A working video and successful navigation test did not prove responsive touch interaction.

**How to apply:** Test swipe bursts, tap versus drag keyboard behavior, and keyboard-sized viewport changes. Do not claim a real phone keyboard was verified using desktop viewport emulation alone.

Proxy authentication must not accidentally disable Chromium's normal HTTP cache.

**Why:** Playwright enables request interception for proxy credentials as well as explicit routing; both can disable caching. Removing page routes alone did not restore it.

**How to apply:** Preserve the authenticated, DNS-pinned public-network proxy while optimizing. Verify an actual repeated resource request, not just the absence of route handlers. Never supply proxy credentials to a website's own authentication challenge.

Verify phone clarity against actual compositor pixels, not only CSS dimensions or the encoded video's reported size.

**Why:** A high-density CDP viewport can produce a sharp reference screenshot while tab capture enlarges a lower-density compositor image. The resulting video has the requested dimensions but blurred detail.

**How to apply:** Keep the underlying phone render density consistent with capture density and compare decoded video against a same-density reference. Do not promise lossless imagery or original 4K playback merely because an output dimension is large.

Browser shutdown failures must not crash the shared application server.

**Why:** Chromium can still finish filesystem writes after closing its context, making immediate directory removal fail even when normal browsing has ended.

**How to apply:** Retry temporary-directory cleanup within a bound and handle exhausted cleanup errors. Profile ownership must still be released; never abandon encrypted state or weaken process isolation to avoid cleanup errors.
