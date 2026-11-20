---
name: Monetix administrator sign-in
description: How to keep passwordless Monetix admin access separate from ordinary member login.
---

Administrators may sign in with an emailed one-time code or the existing approved Google sign-in. The code must verify control of an email in the Monetix server-side admin allowlist; an address entered in the form alone must never grant privileges. Keep admin authorization checks on server requests and tie OTP eligibility to the verified email identity of the authenticated OTP session.

**Why:** The user wants email OTP as a simpler administrator sign-in while keeping normal members out of admin tools.

**How to apply:** Keep Monetix’s approved-email allowlist intact, preserve Google sign-in as an alternative, and ensure every admin API checks the verified identity/session server-side.
