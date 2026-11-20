---
name: Owner-only browser approval
description: Safe fallback when the testing browser cannot be handed to the authenticated owner.
---

Do not assume a testing browser shares the owner's preview sign-in or that a retained tab guarantees takeover availability.

**Why:** In this workspace, takeover reported not-ready during testing and no-browser-sessions after completion, even when the tester reported retaining the sign-in tab.

**How to apply:** If takeover is unavailable, guide the owner through the actual preview for login and financial OTP approval. Verify resulting server-side state afterward. Never mint administrator access, extract login codes, fabricate earnings, or claim the blocked authenticated flow passed.
