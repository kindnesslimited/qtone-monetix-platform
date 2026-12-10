# QTONE discovery and creator links

## Scope

The existing chocolate/white QTONE workspace is retained. Its header,
navigation and creator rail remain in place across routes. General menus occupy the
lower center while the same scrolling feed stays mounted and visible above
them. The **Videos** control or a preview click returns to that feed without
resetting the selected item. Preview playback is suspended while a menu is
being used so an off-screen player cannot compete with menu media.

The user subsequently clarified that creator pages and individual content must
replace the entire center rather than share it with unrelated videos. Those
routes now hide and pause the still-mounted main feed. Creator content has its
own scroll area, with **View more videos** at the end and **Back to videos** at
the top. Both return to the existing main feed. Compact creator controls,
Discover navigation and Top 10 remain available.

YouTube's official player supplies its own headline. QTONE no longer repeats
that title or description underneath; creator attribution remains accessible.
Scroll snapping, keyboard navigation and next/previous controls select a
single active player. Images and videos retain their aspect ratio.

## Content routes and provider limits

After trying the restored remote browser, the user rejected it and selected
**Approved social-platform connections**. Saved social profiles now show the
creator's available imported posts in a full-center, in-app scrolling feed.
Recognized public post links use validated official players. Unsupported or
invalid destinations receive a concise in-app status, with limitations under
Details, rather than silently starting Chromium. Creator-only connection and
import actions reuse the existing ownership checks and OAuth flow. No shared
Monetix social login or paid API was enabled; X imports remain manual.

Current checks: frontend TypeScript passed, and all nine resolver/embed safety
tests passed. Through the real guest-preview API, B&B Kigali's catalogue returned
48 YouTube posts and `not_connected` for all six OAuth providers. Public YouTube
imports do not imply a connected OAuth account. Instagram/TikTok/Facebook cannot
be called active or imported until their owner completes the provider-approved
connection. Existing Task #15 covers provider approval/import completion;
this presentation change does not mark that work complete.

The full-center layout was visually checked at 390×844 and 1440×960. An earlier browser smoke
check through the actual development API/proxy passed launch authorization,
private viewer delivery, WebSocket connection, navigation to example.org and
receipt of live Chromium video bytes. The test session was closed. This does
not verify every social website, provider login, account persistence or physical
phone; website-imposed consent, login, bot challenges and rate limits still
apply.

Earlier imported-viewer baseline, before the subsequent browser clarification:
actual saved `bnb_kigali` links were checked in a guest preview:

| Saved link | Observed result |
|---|---|
| YouTube `@bbkigalifm` | Imported published posts and official `youtube-nocookie.com` player |
| Instagram `bbkigalifm` | In-app authorization/no imported posts status |
| Facebook `bbkigalifm` | In-app authorization/no imported posts status |
| TikTok `@bbkigalifm` | In-app authorization/no imported posts status |
| X `bbkigalifm` | In-app authorization/no imported posts status |
| `https://bbkigali.com/` | Unsupported website integration status and Back, not a fake embedded website |

For the saved YouTube video `vJVemshImoE`, the official player displayed
**“Sign in to confirm you're not a bot.”** Successful iframe loading is not
proof of playback. Private posts, removed content, login requirements,
provider access approvals and anti-bot checks are not bypassed.

The dedicated legacy social-browser feature is not removed by this change.
It is no longer the default mechanism for ordinary creator links.

## Real creator discovery

The default score is:

`qualified target visits + 2 × likes + 3 × distinct commenter/post pairs + current followers`

The default activity window is 30 days. Followers are current QTONE followers,
not provider-reported followers. Existing qualified visit records are reused;
self activity is excluded and repeated comments by the same member on one
post do not multiply its score. Separate aggregates prevent joins multiplying
counts. Existing reward deduplication remains authoritative.

Administrators can adjust the window and weights and choose featured creators.
Changes are recorded in the existing admin audit ledger, separately per market.
Featured creators are labeled separately from performance rankings. Only
active, market-eligible creators are returned. The current development
catalogue has two latest creators and no positive-score ranked creators;
empty ranking positions are not filled with invented people or statistics.

The creator-management screen retains existing category/link editing and adds
ranking controls, stored-link validation, authorization status and observation
totals. Link validation is not advertised as a live website-availability check.

## Observation and reward boundaries

Native playback observations use their own unique session identifiers and
table. They record source, creator, permitted signed-in viewer, elapsed playing
time and completion. Counts are monotonic and bounded by server elapsed time;
the same identifier cannot be reassigned to another viewer or post.

These remain **client-reported observations**, not trusted provider analytics.
They do not award money, change qualified-view rules or modify settled
earnings. Cross-origin embedded duration/completion is explicitly unavailable,
not inferred from an iframe's load event. Administrator and self observations
are excluded. Existing paid-access and market boundaries are checked server-side.

The additive observation-table migration never truncates or alters existing
user, payment or reward tables. An idempotent, advisory-locked schema initializer
also supports a published database that predates this feature. Errors fail
explicitly rather than being reported as successful recordings.

## Checks performed

- Frontend and backend TypeScript checks passed.
- Production frontend build passed. The pre-existing large-bundle warning
  remains; this work does not claim a complete bundle-splitting optimization.
- 15 targeted assertions/tests passed across resolver/official embeds,
  ranking policy, real PostgreSQL aggregation, observation ownership and the
  existing click/reward regression suite.
- Database fixtures were transactionally rolled back. No real payment,
  provider import, payout, external login or radio-server change was performed.
- Public ranking endpoint returned HTTP 200; anonymous management requests
  returned HTTP 401.
- Development discovery requests measured about 0.10 seconds before the
  changes and 0.07 seconds in a later check. These are single development
  samples, not a meaningful end-user performance guarantee.
- The old outer-page sentinel was removed: initial loading no longer
  automatically fetches every page. Further pages are requested near the
  current feed's end; media outside the active item is released.
- Browser emulation covered 390×844, 820×1180 and 1440×960. Earlier checks
  confirmed the five saved provider links stay in the app, no ordinary link
  creates a remote-browser session, and return navigation restores the
  selected video with only one active iframe.
- An empty mobile grid track and a ResizeObserver write feedback loop found
  during testing were corrected. The final phone screenshot shows a
  viewport-height feed and no runtime-error overlay.
- Final persistent-menu checks passed at all three screen sizes. On 390×844
  the full feed measured 370×662; Utilities retained a 370×232 feed preview,
  and **Videos** restored the same second reel and a single iframe. Desktop
  retained both rails while its 800×811 feed became an 800×284 menu preview.
  Tablet retained its 220px discovery rail and restored its 494×1031 full feed.
  Instagram's in-app status and Back were also checked through the phone's
  new lower-center creator panel. No remote-browser request or external tab
  was created. Top 10 expansion/collapse remained reachable without
  horizontal overflow.

No physical Android/iPhone device test or authenticated administrator
configuration-save browser test is claimed. Provider approvals and the existing
separate payment/radio tasks are not completed by this discovery change.

## Repeatable targeted database checks

Bundle each test from the API package with its installed esbuild before running
Node tests. Database checks require the development database and explicit opt-in:

```sh
pnpm --filter @workspace/api-server exec esbuild src/lib/qtone-discovery-metrics.test.ts --bundle --platform=node --format=cjs --outfile=/tmp/discovery-metrics.test.cjs
QTONE_DISCOVERY_DB_TEST=1 NODE_ENV=production node --test /tmp/discovery-metrics.test.cjs

pnpm --filter @workspace/api-server exec esbuild src/lib/qtone-native-observations.test.ts --bundle --platform=node --format=cjs --outfile=/tmp/native-observations.test.cjs
QTONE_OBSERVATION_DB_TEST=1 NODE_ENV=production node --test /tmp/native-observations.test.cjs

pnpm --filter @workspace/api-server exec esbuild src/lib/qtone-click-rewards.test.ts --bundle --platform=node --format=cjs --outfile=/tmp/click-rewards.test.cjs
RUN_DB_REWARD_TESTS=1 NODE_ENV=production node --test /tmp/click-rewards.test.cjs
```
