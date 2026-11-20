# B&B subscription-protected radio integration

## Status and addresses

Monetix verifies server-side grants for B&B's own subscribers. B&B's backend owns
its login, subscription checks and same-origin audio proxy, described below.
Both systems must share the configured server-side signing secret.

**Compatibility:** a valid B&B backend grant receives `200 audio/mpeg` directly,
not a gateway redirect. The documented backend client deliberately refuses
redirects. QTONE/Monetix browser players may use the secure direct gateway, but
enabling that gateway must not change the B&B backend's response contract.

- Confirmed sites: `https://bbkigali.com` and `https://web.bbkigali.com`.
- Monetix upstream: `https://monetix.it/api/radio/public/stations/bb-kigali-fm/stream`.
- Create a **B&B-owned** browser endpoint `/api/radio/bb-kigali/live` on each site.
- Intended player addresses after B&B implements them:
  - `https://bbkigali.com/api/radio/bb-kigali/live`
  - `https://web.bbkigali.com/api/radio/bb-kigali/live`

These B&B addresses are integration targets, not endpoints created by Monetix.
No extra Monetix payment is charged for an authorized B&B subscription.

## Shared secret

Generate a cryptographically random secret of at least 32 characters, e.g. a
32-byte random value encoded as hex. Save the same value in server-side secrets
on BOTH systems as `BB_KIGALI_RADIO_SHARED_SECRET`. Enter it through their secure
secret controls, never chat, source files, browser JavaScript, or a `VITE_` variable.
Do not reuse a payment API key or session secret. Rotating this secret invalidates
new requests signed with the old value.

## B&B backend requirements

1. Verify the real B&B session using B&B's existing authentication middleware.
2. Read the subscription server-side; deny missing, expired, revoked or unpaid
   subscriptions. Do not accept a browser-supplied `isPaid`, member ID or expiry.
3. Validate the request host against the two exact sites above. Respect only
   trusted reverse-proxy headers. Use HTTPS and secure same-origin session cookies.
4. Deny cross-site requests using Fetch Metadata and Origin/Referer checks as
   defense in depth. Do not enable public credentialed CORS on the B&B proxy.
   These header checks NEVER replace session/subscription verification.
5. Mint a short-lived signed grant on B&B's server and request the fixed Monetix
   upstream with it in the Authorization header. Never redirect the browser to
   Monetix, return a grant to the browser, or accept a user-supplied upstream URL.
6. Pipe the MP3 bytes to the existing browser response. Forward no internal
   credentials, upstream authentication headers, or upstream URL.
7. While streaming, recheck login and subscription at least every 15 seconds;
   stop streaming immediately on logout, expiry or revocation. Stop/abort the
   upstream request when the browser disconnects.
8. Monetix terminates each upstream stream at the grant expiry (maximum five
   minutes). Revalidate the subscription, sign another grant and reconnect
   server-to-server while keeping the browser audio response open. Handle
   upstream failures with bounded retries; never loop on a 401 or 503 indefinitely.
9. Set `Content-Type: audio/mpeg`, `Cache-Control: private, no-store`,
   `X-Content-Type-Options: nosniff`, `X-Accel-Buffering: no`, and disable reverse
   proxy/CDN buffering and caching. Never cache authenticated audio publicly.

## Grant format (Node.js example, backend only)

This signs a grant AFTER the real B&B login and subscription checks.
`memberId`, `site`, and `subscriptionExpiresAt` must come from trusted server state.

```js
import { createHmac } from "node:crypto";

function createRadioGrant({ memberId, site, subscriptionExpiresAt }) {
  const secret = process.env.BB_KIGALI_RADIO_SHARED_SECRET;
  if (!secret || secret.length < 32) throw new Error("Radio secret is not configured");
  if (!["bbkigali.com", "web.bbkigali.com"].includes(site)) throw new Error("Invalid site");
  const iat = Math.floor(Date.now() / 1000);
  const exp = Math.min(iat + 240, Math.floor(subscriptionExpiresAt.getTime() / 1000));
  if (exp <= iat) throw new Error("Subscription expired");
  const payload = Buffer.from(JSON.stringify({
    aud: "bb-kigali-radio",
    site,
    sub: String(memberId), // opaque member ID, not phone/email
    iat,
    exp,
  })).toString("base64url");
  const signature = createHmac("sha256", secret)
    .update(`bb1.${payload}`).digest("base64url");
  return `BBRadio bb1.${payload}.${signature}`;
}

// Use only inside the authenticated B&B proxy; do not send this response as JSON.
const upstream = await fetch(
  "https://monetix.it/api/radio/public/stations/bb-kigali-fm/stream",
  {
    headers: { Authorization: createRadioGrant(verifiedSubscriber) },
    redirect: "error",
    signal: disconnectAbortController.signal,
  },
);
// Check upstream.ok, then pipe upstream.body to the browser response.
// Implement the lifetime, reconnect, subscription and logout checks listed above.
```

The payload is signed, NOT encrypted. Never place personal information in it.
Use synchronized server clocks. A wrong/missing secret fails closed.
Grants are reusable until expiry, which is why they must stay exclusively
server-to-server, out of logs and URLs.

## Browser player (on B&B only)

```html
<audio controls preload="none" src="/api/radio/bb-kigali/live"></audio>
```

The copied browser URL alone is not authorization: B&B must require its own valid
subscription session on every request. A logged-in subscriber can still record
audio or share account credentials; no normal audio-link scheme prevents that.

## Acceptance checks for the B&B developer

- Paid B&B member on BOTH sites: audio plays without Monetix checkout.
- Signed-out, expired, revoked or unpaid user: proxy refuses playback.
- Copied player link in a private browser: refused.
- Other website attempting to embed player: refused by B&B's backend.
- Direct Monetix URL with no entitlement/grant: 401.
- Spoofed `Origin: https://bbkigali.com` alone: no authorization.
- Modified, expired or over-five-minute grant / different domain: 401.
- Missing shared-secret setup: partner authorization is unavailable, not free.
- Stream continues across grant renewals without reloading the player.
- Logout/revocation/disconnect: downstream audio and upstream connection stop.
- Existing paid Monetix members and paid station codes still play.

Do not report the end-to-end integration complete until these tests pass on
B&B's deployed website and the updated Monetix backend is published.
