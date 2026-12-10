---
name: QTONE creator channel imports
description: The selected initial scope for creator social-channel integration.
---

**Superseded default:** Follow [Native creator platform direction](native-creator-platform-direction.md). Native original publishing and admin-approved outbound social/music links are now primary. Preserve useful imports, but do not require creator OAuth or continue unnecessary integration investment.

Creators link channels they own or are authorized to manage. Public YouTube feeds may be read without OAuth from the creator-supplied channel URL; other account-wide imports require supported provider authorization. Imports publish public post metadata using original official embeds, never copied video files. Do not publish back to external platforms.

Admin-authorized broadcaster email access must retain the existing public creator profile, station links and history, and still require the recipient's email OTP.

**Why:** Existing broadcasters must not become duplicate empty accounts when their account access is completed; administrator management is not permission to bypass recipient verification.

**How to apply:** Keep account authorization separate from public profile editing and provider OAuth. Never merge administrator sign-in into a creator's identity.

Prefer creator-supplied public links. Do not require creators or viewers to sign in to external social networks to use QTONE or view supported public embeds. Keep provider authorization optional wherever public access is supported.

**Why:** the user explicitly wants creators to supply links without forced social-media sign-in, to avoid losing customers and account conflicts.

**How to apply:** for a full public YouTube video catalog, use QTONE's own YouTube Data API key rather than requiring creator OAuth. Do not imply public links unlock private content, prove ownership, provide YouTube community-photo imports, or enable unrestricted full-channel imports on other platforms.

After a creator successfully authorizes a supported social account, automatically import and publish the public posts the provider returns. Keep the manual import action for later refreshes.

**Why:** the user wants connected creators' public posts to appear on QTONE without requiring a separate import step.

**How to apply:** automatic imports still depend on the provider returning eligible public posts and the app having the required API permissions. Keep original provider embeds; do not copy media files.

**Why:** the user selected channel imports, then requested immediate public creator profiles and visible imported content without account-approval delays. A public channel URL does not establish account ownership or justify a verification badge.

**How to apply:** distinguish public-feed import from OAuth account connection, and individual public-post embeds from full-channel imports. Never promise all social platforms support channel embedding. Account creation no longer requires admin approval, but unclaimed creator invitations must be claimed through the exact verified email or phone listed by an administrator before creating public accounts. Preserve moderation of suspended or blocked accounts.

Public YouTube handle resolution can return regional consent redirects instead of channel metadata. A public channel page may also expose videos while its RSS feed returns 404. Neither failure means the creator has no videos.

**Why:** anonymous requests have encountered consent redirects, and a populated channel's public RSS endpoint returned 404 even though the channel page was accessible.

**How to apply:** use anonymous, consent-respecting public requests and bounded same-host redirects; return an actionable import error. Offer canonical channel-ID URLs for resolution failures and platform-key public YouTube API import when RSS is unavailable. Creator OAuth remains optional, not a required workaround for public-feed failures.

Instagram webhook verification is not proof that OAuth imports are authorized. Instagram Login requires the Instagram-specific app credentials, not the parent Meta/Facebook credentials. TikTok callback registration alone does not establish that its client key is accepted or its app/environment is enabled.

**Why:** Meta treats Instagram Login and Facebook Page permissions as separate integrations; using the parent credentials can produce “Invalid platform app.” TikTok can reject the client key before ever reaching QTONE's callback.

**How to apply:** verify the developer app supports Facebook Login, register its own callback, and require explicit managed-Page selection. Distinguish implemented connection code from actual approved, creator-authorized API access.

Keep creator social content browsing inside QTONE: selecting a profile channel should filter posts already imported or uploaded to QTONE, rather than opening the provider profile. Use validated official embeds where permitted, isolate them so they cannot navigate the top-level QTONE page, and explain when a provider does not allow an in-app player. Do not copy private or provider-restricted media. Reward qualification follows the current eligible target-open policy in `qtone-revenue-proposals.md`; native watch observations must remain separate and third-party iframe loads are never proof of playback.

**Why:** the user requires creators, posts, photos, and videos to open inside QTONE without unnecessary redirects, while also requiring compliance with each provider’s embed and playback rules. Provider iframes do not expose consistent playback-duration events.

**How to apply:** distinguish a creator’s profile URL from content that is actually available in QTONE. Keep optional OAuth authorization separate from public viewing. Apply strict HTTPS and hostname validation to provider embeds. Preserve the existing target-open reward ledger and exclusions; report observable native play/pause duration independently and label embedded duration unavailable.

Creators should be able to list X and Snapchat profiles. X profile links and individual public-post embeds are supported; full X account imports need creator authorization and an appropriately enabled X developer app. X API reads are pay-per-use, so imports must not start silently and a spending cap should be configured first. Snapchat profile links may be listed, while Public Profile API imports require Snap allowlisting and creator authorization; import only public Spotlight/Saved Story content that has a supported official Snapchat embed, never direct CDN media URLs.

**Why:** the user requested X and Snapchat support so creators can add those channels; current provider access and approval requirements do not make automatic imports available by default.

**How to apply:** keep social profile links distinct from account imports. Gate X imports behind explicit user action after billing limits are set. For Snapchat, request Public Profile API allowlisting with the OAuth client ID (never the secret), and render approved content through Snapchat's official embed. Do not claim X/Snapchat full-channel imports or reward measurement until the relevant API access, creator authorization, and official embed/import behavior are verified.
