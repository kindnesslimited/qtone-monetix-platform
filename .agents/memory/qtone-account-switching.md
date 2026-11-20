---
name: QTONE account switching
description: Security model for keeping multiple email-verified QTONE accounts available on one browser.
---

Each QTONE email-code account must complete OTP verification once on a browser before it can be switched to there. Tie active sessions to an opaque, Secure, HttpOnly device cookie; store only an HMAC of that cookie in the database. Switching requires both the active session and matching device cookie, and it mints a fresh session for the already-authorized account. Return only masked email hints in the account picker. Do not store bearer session tokens in localStorage or treat other accounts signed into the device as proof of QTONE authorization.

**Why:** The user wants fast switching between multiple creator/member accounts without repeated OTP prompts or logout, while maintaining separate account ownership and preventing client-side token exposure.

**How to apply:** Keep account switching scoped to the same browser/device. A new browser or device requires each account to verify there once; adding an account also requires OTP the first time. Clear user-scoped client query state after switching, adding, or signing out.

After OTP verification or switching, derive the returned role from the verified destination identity, not the incoming request's session.

**Why:** The incoming cookie still belongs to the previous account until the browser's next request. Using it can return the wrong administrator/member role even when the newly issued session is correct.

**How to apply:** Keep destination-account authorization separate from the request's old session, and verify immediate navigation as well as the following authenticated API request.
