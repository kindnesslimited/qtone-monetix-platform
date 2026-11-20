---
name: Radio stream lifetime diagnosis
description: Distinguish listener transport cutoffs from broadcaster outages before promising uninterrupted playback.
---

Treat repeated per-listener response endings separately from a station going off air.

**Why:** In November 2026, live B&B relay requests repeatedly completed near 240 seconds with HTTP 200 at staggered times. App restarts did not follow that cadence, and the inspected Icecast configuration had no explicit four-minute listener limit. This did not conclusively identify the enforcing network hop.

**How to apply:** Compare upstream EOF, downstream closure and authorization/server stop evidence. A shorter reconnect delay is mitigation, not removal of the transport limit; simulated recovery tests do not prove uninterrupted live playback.

Use separate authenticated HTTPS delivery for audio while the app retains entitlement checks; do not make the origin public as a streaming workaround.

**Why:** The user approved removing long audio transfers from the app relay to address recurring cutoffs, while preserving paid access. A free IP-address certificate avoided requiring DNS changes, but its roughly six-day lifetime makes automatic renewal essential.

**How to apply:** Keep initial ticket admission single-use, distinguish ongoing permission checks from new admissions, preserve access revocation, and verify a long live listening session after publishing before calling the cutoff resolved.

Distinguish explicit authorization denial from a transient control-request failure.

**Why:** A healthy audio source can be disconnected by permission polling itself; the first direct-stream endurance test ended while the source and services stayed up and the successful callback cadence was interrupted.

**How to apply:** Use a short, strictly bounded retry window for already-authorized streams only. Never extend entitlement expiry or ignore an explicit denial. Log closure reasons without listener credentials, and drain old gateway workers instead of forcing all listeners to reconnect during a rollout.
