# Native creator publishing and approved directories

## Active behavior

- QTONE and MONETIX keep their existing branded workspace. Original video, short video, image, text and audio files use existing authenticated private storage, moderation and publication routes.
- An audio post can be a music track or podcast episode. It has artist/host, release/episode title, optional album/series, date, track/episode number, genre, language, ISRC, credits, explicit flag, ownership/licence declaration and artwork. Each track is a post; the album title groups the release metadata. This is not a distributor or a multi-track store delivery service.
- New native audio publication requires a rights confirmation. Existing published audio is not automatically unpublished. Editing its publication or release details requires confirmation; a creator can save an unconfirmed draft. Imported media does not obtain new rights from a QTONE declaration.
- Profile links stay pending until an administrator approves them. A changed URL cannot inherit the previous destination's approval. Rejection/revocation remain possible even when the replacement URL is malformed. Owners provide evidence, administrators record reasons, and decisions enter the existing admin audit log.
- Public links are direct external website/app links, not remote browsers, password-sharing sessions, scraped pages or imitation social apps. Website and device policies decide whether a native app handles the link.
- A creator's own feed loads first; recommendations from other creators follow. External links stay above the feed. No external account is represented as a verified QTONE play.
- Remote-browser HTTP routers and WebSocket launch/upgrade paths are disabled. Old encrypted profiles remain stored, not deleted or exposed.

## Provider capability and permission matrix

This deployment activates **approved direct links only** for the new directory providers below. No new paid catalogue, streaming account or distributor contract has been activated. Existing authorized imported posts and official video players retain their existing behavior and ownership requirements. A domain allowlist validates destinations; it does not grant content rights.

| Provider | Official capability / requirements | Current supported fallback |
|---|---|---|
| Instagram | Meta-authorized professional-account content requires the owner's authorization, scopes and applicable app review; it is not arbitrary full-profile access. | Approved profile/post link |
| Facebook | Graph/Page access requires appropriate owner permission, token and review. Account login and security challenges remain Facebook's. | Approved Page/post link |
| TikTok | Display API requires approved application scopes and creator authorization. It does not grant every member unrestricted arbitrary-profile access. | Approved creator/video link |
| X | API entitlement, authentication, applicable access pricing and content policy are separate from a public URL. No new entitlement verified. | Approved profile/post link |
| Snapchat | Public-profile integrations require applicable business/developer approval. No new tenant access verified. | Approved public-profile link |
| YouTube | Data API and official player can provide permitted public metadata/player content; owner/region/embedding/age restrictions still apply. Existing supported players remain. | Approved channel/video link |
| Vimeo | Official player and API depend on video privacy/embedding settings and API authorization where needed. No new catalogue licence assumed. | Approved channel/video link |
| Dailymotion | Official player/API requires applicable platform access and video embedding permissions. No new player entitlement activated. | Approved creator/video link |
| Spotify | Metadata/embeds are not music delivery. Web Playback SDK requires authorized eligible users; commercial streaming needs permission. Spotify prohibits artificially increasing plays or financial incentives. No shared-account playback or stream rewards. | Approved artist/album/track link |
| Apple Music | MusicKit requires developer credentials, listener permission and subscription checks for full catalogue playback. It is not a release-upload/distribution API. | Approved artist/release link |
| YouTube Music | Artist catalogue delivery uses music partners/distributors, not arbitrary YouTube metadata uploads. | Approved artist/release link |
| Amazon Music | Delivery/artist services are separate from catalogue playback rights. No tenant streaming partnership verified. | Approved artist/release link |
| Deezer | Applicable API/developer entitlement and music-use terms must be verified before activation. | Approved artist/release link |
| SoundCloud | Official widget/API use is subject to uploader settings, app access and SoundCloud terms; no right to rehost/reward external plays is inferred. | Approved artist/track link |
| TIDAL | Developer/SDK access, OAuth, listener entitlement and commercial terms need separate verification. | Approved artist/release link |
| Pandora | Artist/partner tools do not themselves grant a third-party unrestricted catalogue player. No tenant playback permission verified. | Approved artist/release link |
| Audiomack | Applicable developer/player access and creator permissions must be verified before automatic catalogue use. | Approved artist/track link |
| Website / other | HTTPS public destinations only; no credential URLs, private/local literal hosts or nonstandard ports. No server-side fetch/proxy is performed. | Approved direct link |

### Verified primary sources

Reviewed 2026-11-23:
- [Spotify developer policy](https://developer.spotify.com/policy), especially artificial manipulation and commercial streaming.
- [Spotify Web Playback SDK](https://developer.spotify.com/documentation/web-playback-sdk).
- [Spotify distributor directory](https://artists.spotify.com/en/providers): delivery/licensing and royalties are handled through distributors.
- [Apple MusicKit](https://developer.apple.com/musickit/): developer tokens, user permission and subscription checks.
- [SoundCloud API terms](https://developers.soundcloud.com/docs/api/terms-of-use) and [official embedded players](https://help.soundcloud.com/hc/en-us/articles/115003453587-Embedded-players).
- [YouTube developer policy](https://developers.google.com/youtube/terms/developer-policies).
- [Vimeo developer platform](https://developer.vimeo.com/) and [Dailymotion developers](https://developers.dailymotion.com/).

“Not verified” describes this project's permission, not a claim that the provider has no API. No unsupported adapter reports a successful connection.

## Distribution feasibility and costs

| Option | Feasible now | Automation / commercial condition |
|---|---|---|
| [DistroKid](https://distrokid.com/) | Creator can submit through the distributor's own account. Spotify lists it as a delivery provider. | No third-party platform delivery agreement/API credentials verified; annual-plan pricing and extras must be approved separately. |
| [TuneCore](https://www.tunecore.com/digital-music-stores) | Creator-managed delivery to stores. | No project-specific automated delivery entitlement verified; plan/territory/fees must be checked before purchase. |
| [CD Baby](https://cdbaby.com/music-distribution/digital-distribution-partners) | Creator-managed per-release delivery. | No project-specific API agreement verified; release fees and royalty commission require approval. |
| [Ditto](https://dittomusic.com/) | Creator-managed distribution account is a possible option. | No partner/API contract verified; subscription and any additional services require approval. |

The application keeps original masters and release details available for the creator's distributor workflow, but **does not claim it has submitted anything to these distributors**. A future automatic delivery requires a signed partner agreement, rights clearance, delivery/status API documentation, royalty settlement terms, and explicit approval for any spend.

### Usage estimate, not a purchased service

Replit's [App Storage billing documentation](https://docs.replit.com/billing/object-storage-billing) currently states storage **$0.015/GiB-month** and transfer **$0.05/GiB**. Example: 100 original files of 50 MiB = 4.883 GiB, about **$0.073/month storage**; 10,000 complete deliveries of those 50 MiB files = 488.281 GiB, about **$24.414 transfer**, before included credits, taxes, other usage or price changes. Seeking, retries, artwork, range requests and repeated access change transfer. This is not a promise about the final bill.

Replit compute/database costs, transcoding/CDN costs if added, provider API plans, distributor fees and copyright licences are separate. No paid service is enabled by this feature. Native media currently streams the original file using range requests; it does not promise adaptive HD/4K delivery on every network or codec support on every phone.

Existing upload controls remain: video/shorts up to 2 GiB, audio up to 250 MiB, photos up to 25 MiB, and the new artwork control up to 8 MiB. Server-side MIME/ownership/readiness checks still apply. Creators can unpublish or delete their own posts through the existing library; no automatic retention expiry or deletion of original masters is introduced. The editor supports a private owner-only recording preview, including after the public membership preview expires.

## Measurements and earnings reconciliation

- Raw referrals: every unique server-recorded outbound event ID, destination, provider, creator, member reference, timestamp, source and eligibility reason. Retries are idempotent and mismatched reused references are rejected. Creator reports mask member references.
- Verified QTONE link visits: one server-recorded permitted outbound visit per paid member/creator/platform in a rolling 30-day window. Repeat URLs, different posts on the same platform and duplicate callbacks do not add another verified QTONE visit. Existing channel records also exclude repeats. This is verification of a QTONE click, **not provider-confirmed playback**. No historical clicks are backfilled as verified.
- Existing eligible legacy social-directory visits use the **same** channel-visit helper and 30-day user/creator/channel lock as the existing qualified-view route. Different outbound URLs under one platform do not create additional rewards. Admin, self, automated, preview-only and anonymous activity do not qualify.
- New music-directory providers can have a verified QTONE link visit, but retain `no_existing_reward_policy` for financial eligibility. No new earnings policy has been silently created for them.
- Qualified native content opens retain **zero watch-time threshold and one user/content event per 30 days**. Playback observations are separate and never award additional views or money.
- Native observations show sessions, client-observed playing seconds and reported completions. These are best-effort client telemetry, not verified external analytics or anti-fraud proof.
- Verified external plays remain **unavailable**, not zero proven plays or invented streamed seconds.
- The owner/admin 30-day report presents these counters separately. Existing income, available/reserved/paid balances and auditable payouts remain on the existing ledger.

## Rollout, backups and rollback

1. Before a production rollout, retain the previous code checkpoint and take a database backup through the existing database's approved backup mechanism. Keep any manual encrypted dump outside Git, never in a public asset or chat attachment.
2. `scripts/migrate-original-releases.mjs` is additive and idempotent: it creates one FK-backed metadata table. It does not alter content, users, payment records or balances. Existing JSONB profile links already accommodate server-side review fields.
3. The post-merge setup runs the additive migration; runtime access also ensures this isolated table if a published database predates it. Do **not** run a global force schema push.
4. Deploy to a separate staging environment and exercise original upload, draft/edit/publish, rights refusal, moderation, approved-link edit/revoke and raw-vs-qualified counts before a production rollout.
5. Roll back code first if needed. Leave the new metadata table and existing encrypted browser profiles intact to preserve data; old code can ignore them. Do not drop tables or delete user assets as a rollback.
6. Payment-provider availability, radio upstream continuity, USSD gateway repair and distributor onboarding are separate workstreams. This creator-platform release is not evidence that those production services have passed.

## Verification record

- API and frontend typechecks, API production build and frontend production build passed. The additive metadata migration was also run successfully against the existing development schema.
- Thirteen targeted checks passed across directory approval/URL validation, release validation/storage, native observations, existing zero-second/30-day counting and audited financial-release regression fixtures. Financial-release fixtures were rolled back; no provider transfer was made.
- Twelve simultaneous callback attempts (including duplicate IDs) produced nine raw records, exactly one verified QTONE link visit and exactly one existing eligible channel event. The temporary pending creator fixture and its events were removed.
- A real browser journey created a new test creator, uploaded a generated WAV and artwork, persisted draft/release/date/artwork through reload, refused publication without rights confirmation, published after confirmation and edited the same post without duplication.
- Native owner preview and one normal anonymous free-preview reel played the WAV with an advancing clock and no decode error. A ranged media GET returned `206 audio/wav` and the RIFF header; the artwork loaded at its original 256-pixel size.
- A Spotify directory submission stayed pending/nonpublic, and a nonadmin approval request returned 403. The signed-in activity report showed separate raw/verified-link/qualified/native counters and external verified plays as unavailable. Link-review refresh was corrected and checked without a reload.
- Desktop and 390×844 browser viewports were checked. Test posts, profile, links, media records, local files, development Clerk account and development member row were cleaned up. No actual customer account, payment or original content was changed.
- Successful privileged approval/revocation was covered by server policy tests, not a live owner/admin sign-in. Physical Android/iPhone devices, installed-app handoff, paid catalogue entitlement, territorial player denials and automatic distributor delivery were **not** certified. Unverified catalogue/distribution capabilities remain disabled/direct-link-only.

A desktop/phone-sized browser test does not certify physical iPhone/Android codecs, every external provider's availability, or store/distributor approval. The creator update is available for owner review; production publishing and any database backup/activation remain separate explicit release steps.
