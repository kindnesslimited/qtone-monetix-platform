# Central social browsing: permission and security assessment

Reviewed: 22 November 2026.

## Outcome

The requested shared-account browsing acceptance test has **not passed**. No administrator's social login has been copied into member browsers, and no central authenticated member mode has been enabled.

The current personal remote browser is not a secure read-only shared-account service. Reusing it with an administrator's cookies would expose account authority to an interface designed for unrestricted personal browsing. Do not represent the existing public-content fallback as a completed central-login implementation.

The compact creator-page cleanup was delivered separately. This assessment does not change menus, branding, membership access, radio, utilities, payments or existing personal browser profiles.

Implementation follow-up: an administrator-only central operator setup has now been added. See [operator setup and verification](central-social-browser-operator-setup.md). It does not enable shared member access or resolve the permission/read-only findings below.

## Provider findings

### Facebook — permission required; shared member mode disabled

[Meta Terms of Service](https://www.facebook.com/terms/) say:

> Not share your password, give access to your Facebook account to others, or transfer your account to anyone else (without our permission).

They also prohibit access or collection using automated means without prior permission, regardless of whether the access is logged in. No permission establishing this proposed shared-member model has been provided or verified.

The [official Page plugin](https://developers.facebook.com/docs/plugins/page-plugin/) is a documented public-content alternative for unrestricted Facebook Pages. It is not a full Facebook browser and does not support every personal profile, country-restricted Page or age-restricted Page. Existing individual post players are another supported alternative. Neither is equivalent to shared account access.

### Instagram — permission unverified; shared member mode disabled

[Instagram Terms of Use](https://help.instagram.com/581066165581870) prohibit automated account creation, access or collection without express permission, including while logged in. These terms alone do not establish that every manually operated remote browser is prohibited, but they also do not authorize this proposed centrally authenticated member service.

The [official embedding guidance](https://help.instagram.com/620154495870484/) allows public profiles and posts to be embedded when the account allows embedding. Private content cannot be embedded. A widget does not provide the complete logged-in Instagram application.

For a native public-content experience, [Business Discovery](https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/ig-user/business_discovery) is a documented read operation through the Instagram API with Facebook Login. It can retrieve data about other Business or Creator accounts using an authorized professional account. It does **not** mean arbitrary personal profiles are supported. Permissions, app access and the operator's connection must be established before integration. Meta also documents that video media URLs can be omitted for licensed/copyrighted audio and some reels with downloads disabled; do not bypass such omissions.

### TikTok — shared-session permission not established; mode disabled

The official [Creator Profile Embed](https://developers.tiktok.com/docs/en/embed-creator-profiles) documentation identifies a public-profile embedding alternative. A read-only request to TikTok's public oEmbed endpoint for its documented example account returned creator embed markup referencing TikTok's own `embed.js`. This verified the availability of that example's embed response, **not** successful rendering, public availability of every creator, or permission to distribute an authenticated central session.

The automated documentation fetch returned HTTP 403 and the Other Regions terms fetch returned HTTP 400. Search results identified the official documents, but failed retrieval must not be reported as a confirmed general prohibition or as approval. Shared-session permission remains unverified.

### X — non-API automation restricted; shared member mode disabled

[X Automation Rules](https://help.x.com/en/rules-and-policies/x-automation) say not to:

> Use non-API-based forms of automation, such as scripting the X website.

This is not evidence that every human-operated remote browser violates the rule, but there is no established permission for the proposed scripted shared service. No exception or suitable account-access agreement has been verified.

[Official embedded timelines](https://help.x.com/en/using-x/embed-x-feed) support public profiles and lists, not protected posts. An approved API integration would be a different approach; no paid X access has been activated.

## Security findings

The existing personal browser intentionally supports arbitrary public URLs, tabs, keyboard input, JavaScript, dialogs, downloads and complete website interaction. It persists each private profile in encrypted storage and separates market/account/device ownership. Those private profiles must remain private.

A shared administrator profile requires a different security boundary:

- A public URL may still render the signed-in operator's identity, private notifications or account-specific data.
- Public-page background requests, GraphQL operations and changing endpoint semantics prevent an arbitrary full website from being classified as read-only merely by allowing GET and rejecting POST.
- Hiding account buttons, removing browser chrome or disabling keyboard shortcuts does not remove the authority in the authenticated session.
- Popups, redirects, frames, service workers, WebSockets and alternate routes must all be accounted for before enabling a platform.
- The existing HTTPS CONNECT proxy validates public destinations but does not inspect encrypted request paths or bodies. It is an SSRF boundary, not a shared-account privacy filter.
- A member's independent navigation context must never save its state over the administrator's central profile.
- Provider permission, even if obtained, would not itself prove these technical privacy requirements.

Consequently, do not add a switch that copies administrator state into ordinary member browser contexts or lets a client-supplied flag select another profile. Central member access must remain denied unless both provider permission and a platform-specific, independently verified privacy/non-mutation boundary exist.

## Supported direction without shared login

The closest supportable alternative is to render provider-permitted public content in the existing center workspace:

1. Preserve creator registration by public URL without requiring creator OAuth merely to save that URL.
2. Use an administrator-authorized, read-only official API where it explicitly permits discovery of other public creators, such as eligible Instagram professional accounts.
3. Use provider-owned public post/profile widgets where available and permitted. These are visibly identified as public-content alternatives, not a centrally logged-in application.
4. Preserve existing imported public content and member access checks. Do not duplicate the separate pending provider-import implementation.
5. Keep unsupported, private, removed and provider-restricted content unavailable rather than asking for a member's password or using central credentials to circumvent the restriction.

This alternative has limitations and does not satisfy the exact “actual social page opens using the existing central login” acceptance case.

## Verification and outstanding work

Completed in this assessment:

- Read the user's central-browser brief and assigned acceptance criteria.
- Audited the existing personal viewer, encrypted profile storage, launch authorization, interactive input and network proxy boundaries.
- Retrieved the official Meta/Instagram terms and Instagram, Facebook and X public-embedding guidance.
- Retrieved X automation rules.
- Confirmed a public TikTok example oEmbed response, without logging in or modifying an account.

Not performed and not claimed:

- Real administrator central login/MFA and interactive verification of the new management/revocation UI.
- Central login persistence through restart.
- Real-member shared-account browsing on any of the four platforms.
- Concurrent central-member isolation or read-only bypass acceptance tests.
- Physical Android/iPhone or central-session image/video quality acceptance tests.

No paid browser service, API plan, account-changing provider request or production publication was activated.
