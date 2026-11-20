---
name: Icecast authorization for paid streams
description: Protecting a public Icecast origin when Monetix grants paid listening through Replit.
---

Require mount-specific Icecast listener authorization against Monetix's production entitlement callback. Do not rely on a static IP allowlist for requests forwarded by Replit; deployment egress IPs are not fixed. Protect the VPS origin itself as well as the application relay, or listeners can bypass the paywall with the direct Icecast URL.

**Why:** Replit's deployed app does not provide a fixed outbound egress IP, so IP-only allowlisting cannot securely identify authorized relay traffic.

**How to apply:** Configure the Icecast mount to call the production authorization endpoint, pass its short-lived signed session proof, and enforce the returned listener time limit. Verify both that paid playback works through Monetix and that direct unauthenticated playback at the VPS origin fails. Production telemetry has shown long radio responses completing around 240 seconds; treat that as a connection-lifetime boundary, not proof the listener heard continuous audio. The player must reconnect on end/error or prolonged stall with bounded backoff, while authorization remains enforced on every fresh request.

**Why:** The app previously treated a finished stream response as a terminal playback error, so a connection cutoff could look like the station going on and off even when the next request could reconnect.

For intermittent stream outages, correlate relay `ECONNREFUSED`/503 errors with Icecast service restarts and host reboots before changing the player. Package updates and a single-host reboot can briefly interrupt a healthy stream; a separate relay/source is needed for failover.

**Why:** Production evidence showed the player can reconnect, while Icecast restarts and VPS reboots still interrupt the single upstream.

**How to apply:** Inspect the Icecast and host journals first. If source refusals align with a restart or reboot, address maintenance or add an independent authenticated stream source rather than only changing UI copy.

Check every radio surface when investigating recovery: the standalone Monetix player and the creator-profile players on both brands can have different playback implementations.

**Why:** Recovery in the standalone player does not imply creator-profile audio recovers. A successful HTTP 200 at a repeatable connection boundary is not proof of uninterrupted listening.

**How to apply:** Verify end, error, frozen-progress, online recovery and explicit user-stop behavior for each surface. Preserve paid/preview checks on every replacement request; do not claim the transport cutoff is removed merely because retry logic passes.
