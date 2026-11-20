---
name: Preview session cookies
description: Observed preview rewriting of SameSite cookie attributes and the resulting origin-validation requirement.
---

Do not rely exclusively on SameSite=Lax to protect custom cookie sessions in preview.

**Why:** A preview response changed an explicitly Lax cookie to SameSite=None while retaining HttpOnly and Secure. Those attributes alone do not prevent cross-site authenticated requests.

**How to apply:** Keep server-side origin and browser fetch-metadata checks with custom session authentication and login/logout. Test that an unrelated origin cannot read authenticated account data or revoke a session. Cookie checks should allow the observed proxy rewrite without dropping the cross-site security checks.
