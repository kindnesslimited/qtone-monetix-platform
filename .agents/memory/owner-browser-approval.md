---
name: Owner-only browser approval
description: Safe fallback when the testing browser cannot be handed to the authenticated owner.
---

Do not assume a testing browser shares the owner's preview sign-in or that a retained tab guarantees takeover availability.

**Why:** In this workspace, takeover has reported not-ready, no-browser-sessions and timed-out even when the tester retained or reopened the genuine sign-in page. The owner's Preview can still sign in independently.

**How to apply:** After a failed handoff, use the actual Preview for owner login and financial OTP approval rather than repeatedly requesting takeover. Corroborate owner checks with authorised endpoint results or resulting server-side state. A Preview login does not authenticate the separate tester, and owner confirmation is not an automated browser test. Never mint administrator access, extract login codes, fabricate earnings, or claim a blocked authenticated flow passed.
