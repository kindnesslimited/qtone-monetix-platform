# Central social browser — retired

## Status

**Do not launch or configure the central browser.** The owner replaced shared authenticated browsing with native creator publishing and administrator-approved outbound social/music links. Administrator browser entry points, browser HTTP routers and browser WebSocket launch authority are disabled.

Existing encrypted browser data has not been erased. Its retention, revocation and deletion require a separate approved operation. Existing creator content and financial records are preserved.

## Current owner workflow

1. Creators save social/music links in their profile and submit ownership evidence under **Social and music links**.
2. Administrators review those links in the creator editor, with a reason for approval, rejection or revocation.
3. Approved links appear above the creator's native QTONE posts and open the actual provider's site/app. External services may require their own login.
4. Recorded referrals are not verified external plays or extra earnings. No automatic music distribution or paid provider service is enabled.

The following sections are historical design and verification notes only. They do not describe an available service and must not be used as launch or deployment instructions.

## Security boundaries

- Both products use one shared control row and a central-only encrypted profile namespace.
- Launch authorization binds the profile revision, administrator identity and first-party administrator session.
- HTTP viewer/download access and WebSocket startup independently verify operator authority.
- Active operator authorization and profile revision are checked every five seconds. Administrator allowlist checks retain the existing application's cache of up to 30 seconds. Revocation is bounded, not instantaneous.
- The operator browser is privileged: it is intentionally able to sign in and complete account challenges. It must not be given to members as a purported read-only interface.
- Operator document navigation, including redirects, subframes and popups, is restricted to HTTPS Instagram, Facebook, TikTok, X/Twitter domains and `accountscenter.meta.com`. The existing DNS-pinned public-network proxy remains in place.
- A login requiring another identity-provider domain may be blocked. Do not disable restrictions or bypass a provider challenge to make it work.
- This operator-only request interception can affect website caching. It is not a member read-only policy and does not change the existing personal browser's caching behavior.
- Provider sessions can expire or be revoked. Persisting state cannot force permanent authentication, eliminate anti-bot restrictions or guarantee HD/4K rendering.

## Historical clearing design — not currently available

**Clear central logins** asks for confirmation because it affects the operator accounts for both brands.

The server first rotates the central revision and records an audit entry. Old launches can no longer reopen that profile. An active old operator is closed after detecting revocation; pending profile saves are drained and erased. If a worker or storage service is unavailable, a durable pending-cleanup marker remains and subsequent administrator status requests retry erasure after the old lease releases or expires.

A reset does not report successful deletion while an old writer's lease remains active. Existing personal member profiles are not reset.

## Verification so far

- API/server and QTONE TypeScript checks passed.
- Encrypted launch tests passed, including administrator-session binding and malformed central metadata rejection.
- Domain-policy tests rejected lookalikes, credentials, non-HTTPS URLs, private addresses and unapproved sign-in domains.
- Namespace/encryption tests confirmed central state is separate from private member keys and cannot be decrypted under a replacement revision.
- An isolated synthetic App Storage test saved encrypted fixture state, rejected a simultaneous writer, released/reacquired the profile, restored the fixture and erased it. This was **not** a real social login or a real server-restart acceptance test.
- Existing encryption, public-IP and branded video-viewer regression tests passed. A subsequent real-Chromium integration test also passed: two isolated fixture profiles ran simultaneously; cookies, local storage and IndexedDB survived a fresh Chromium process; logout remained logged out. These were synthetic fixture logins, not actual social-provider accounts.
- Anonymous central-status access returned HTTP 401. The public QTONE page remained available after restarting the API and frontend.
- A consolidated browser test signed in as a new ordinary member, not an administrator: status, launch and reset requests all returned HTTP 403 with no central state or viewer authorization. QTONE and Monetix administrator routes showed the access gate at desktop and phone sizes, with no privileged viewer, crash overlay or horizontal overflow.
- The existing oversized administrator access gate was then compacted. A fresh 390×844 screenshot confirmed that its sign-in button and Details control are visible without scrolling through a large slogan. Authorization logic was unchanged.

The tester also observed an inconsistent sign-in label immediately after its synthetic Clerk sign-in on QTONE. This was not established as a new regression and the sign-in system was not changed as part of this work.

The real administrator panel, social login/MFA, provider restrictions, real-session restart persistence, video quality and shared-member acceptance require further verification. Do not describe this setup as a completed member-facing shared browser or publish it on that basis.

## Full-center pages and viewer diagnosis

The latest workspace correction hides and pauses the main feed on every non-home route, not only creator profiles. It keeps the feed mounted, preserves the surrounding navigation and creator rail, and supplies a single **View more videos** return at the end of routed content. Desktop QTONE Administration and phone Monetix Events screenshots confirmed the split preview was removed.

Observed operator attempts returned HTTP 201 for launch preparation and HTTP 200 for viewer HTML. Those responses do not prove the embedded viewer rendered, a browser connection succeeded, or the social website accepted a login. The exact cause of the owner's failed embedded window is not established.

The controlled viewer now acknowledges script startup to its parent. If this does not happen within 15 seconds, the app shows an explicit viewer-load failure rather than leaving the failed frame visible until the longer browser-start timeout.

Desktop Chromium previously used a lower backing-store scale than its permitted encoded density. Capture now uses one shared backing-density setting and never requests a larger scale. Density/budget tests passed. This removes a source of enlargement but is not proof of lossless social imagery, physical-phone performance or original 4K playback.
