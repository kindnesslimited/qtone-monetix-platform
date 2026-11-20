---
name: QTONE custom-domain routing
description: Keep QTONE and Monetix separate when both use the same multi-artifact deployment.
---

QTONE serves Rwanda only. Monetix serves countries outside Rwanda. Keep their public branding and country markets distinct while providing consistent creator, content, radio, and management workflows.

Monetix's interface palette is dark green, white, and dark chocolate only: no yellow or orange. Do not apply this palette to QTONE.

**Why:** The user explicitly replaced Monetix's previous gold/yellow accents with these three colors.

**How to apply:** Use the Monetix-scoped palette for shared creator UI and retained broadcaster pages, including buttons, selected tabs, avatars, dialogs, and light/dark themes.

Monetix's logo should retain the user's ascending green bars, Monetix name, and “Create. Connect. Earn.” identity. Phone layouts for both Monetix and QTONE must accommodate small and large screens and allow customers to enlarge or reduce content with browser zoom.

**Why:** The user supplied this logo as the basis for refinement, explicitly requested customer-controlled zoom, and repeated that professional mobile access on both brands must work across phone screen sizes.

**How to apply:** Keep the refined logo recognizable across Monetix surfaces without changing QTONE's identity. Do not disable browser zoom in viewport settings or touch handling.

Phone access should support PWA installation, retaining each platform's own app name and home-screen icon. Installation is not offline entitlement: content, account actions and payments still require the network.

**Why:** The user explicitly requested PWA phone access after rejecting the previous oversized mobile layout. Offline caching must not bypass paid access or retain private account/payment data.

**How to apply:** Provide a discoverable install control and Safari home-screen guidance. Offline mode should explain the lost connection rather than implying that content or transactions remain available.

Monetix card payments for 30-day customer access have a €1 minimum. QTONE's Rwanda access choices are airtime and bundles; keep renewal prompts brief and do not ask paid customers again before access expires.

**Why:** The user specified these payment choices and replaced the earlier €0.50 card-access proposal.

**How to apply:** Enforce the card minimum in checkout when connected, not just its label. Do not present an unconnected payment option as operational.

Do not link customers between the two brands or present Monetix's creator experience as a QTONE menu. Monetix's own homepage must use the creator-platform flow with Monetix identity. All system-authored labels, creator channel tabs, empty states, messages, reports and legal pages must use the active brand, never the other platform's name or logo.

**Why:** The user explicitly rejected `monetix.it/qtone/`, clarified that these are standalone platforms, and repeatedly reported QTONE branding leaking into Monetix's creator pages.

**How to apply:** Share implementation where appropriate, not public product identity. Rebrand system-authored copy, not creator-authored posts or profile details. Keep service mount paths and registered integration identifiers compatible, and preserve existing radio/TV accounts and management URLs.

`qtone.info` is an additional domain on the same Replit deployment as Monetix, not a domain assigned directly to the QTONE artifact. QTONE's own artifact remains mounted at `/qtone/`; `monetix.it` continues to serve Monetix at `/`. Shared hosting does not imply shared product identity or user management.

**Why:** The user changed the business direction to Rwanda-only QTONE and international Monetix, with radio management integrated into creator accounts and existing Monetix customers, stations, and accounts preserved.

**How to apply:** Preserve the `/qtone/` artifact route and use the custom host to render QTONE at `qtone.info/`, synchronizing its in-app route with the browser URL. Monetix can reuse the creator workspace with dark-green branding and country-scoped access. Link accounts only by matching verified email addresses; never overwrite existing station ownership as a shortcut. Country separation must also cover reports and financial calculations before claiming full management parity.

Existing Monetix radio stations, including B&B and EFM, belong in the unified creator experience rather than a separate public station checkout. Monetix member access includes listening, with the same three-minute session preview before payment.

**Why:** The user explicitly asked to retain both existing stations, manage radio from creator accounts, and avoid a second radio payment for paid members.

**How to apply:** Keep the existing station identities and verified-owner links. Do not hide the retained B&B radio listing merely because its legacy price uses RWF; this listening inclusion does not move its financial records or change Rwanda-only QTONE creator eligibility. Enforce preview and membership expiry at the relay as well as in the player.

Live navigation and live-status indicators are red, including on Monetix; this is an explicit exception to the green/white/chocolate brand palette.

**Why:** The user specifically requested red Live labels when grouping radio, television, and creators in the Live menu.

**How to apply:** Keep red scoped to Live navigation and broadcasting indicators, not general buttons or branding. Do not label an unconnected TV webpage as a confirmed live broadcast.

Google authentication must run at the top level rather than inside QTONE's same-origin hosting frame. Use redirect authentication through the managed authentication proxy, not a popup on the hosted accounts subdomain.

**Why:** The root-domain hosting frame and direct hosted-account popup callbacks caused a browser TLS error during Google sign-in. For managed authentication, the accounts hostname is not intended to be accessed directly; this alone is not a reason to change its DNS.

**How to apply:** Preserve the requested QTONE return path when leaving the hosting frame for sign-in. Keep the managed proxy and existing credentials, and distinguish an actual Google sign-in test from merely loading the branded form.

Provider authorization can use an already-registered QTONE callback for a Monetix creator, but the completed connection must return to that creator's own branded Studio.

**Why:** A registered callback is not permission to send Monetix customers into QTONE's account flow. Changing a provider callback URL without updating its developer registration can also break authorization.

**How to apply:** Keep registered callback URLs compatible until the provider registration is changed. Derive the final Studio destination from the creator identified by the verified server-side OAuth state, never from an arbitrary redirect URL supplied by the browser. Development navigation must retain its explicit brand selection so that request referrers do not accidentally select the other market.

Managed Clerk can deliver UI component updates independently of this app's deployment unless its UI package is explicitly pinned.

**Why:** The live widget warns that structural CSS selectors can break when its remotely served component structure changes. Passing TypeScript checks alone does not verify authentication-screen contrast.

**How to apply:** Prefer supported appearance variables and element slots. When maintaining structural widget styling, pin a compatible UI package or verify the rendered sign-in and verification-code states after provider UI changes. Keep this separate from changing authentication providers or account records.
