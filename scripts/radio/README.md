# Direct radio operations

The app checks a listener's entitlement, then redirects audio (not the page) to
the HTTPS gateway. B&B's Icecast URL authentication consumes each short-lived
ticket once. The gateway rechecks access every seven seconds and closes on
explicit denial or expiry. Established streams tolerate transient check failures
for at most 20 seconds since their last successful check, never past entitlement
expiry. EFM admission uses the same callback
before connecting to its externally hosted source.

## Activation

`RADIO_DIRECT_ORIGIN` points at the VPS HTTPS endpoint. Until the **published**
API advertises the new protocol, gateway health returns `ready: false` and the
app keeps using its authorized relay. After publishing, readiness also checks
that unauthenticated origin listening is rejected before enabling redirects.

Do not mark uninterrupted playback verified from readiness alone. After
publishing, check authorized audio on desktop and mobile, preview expiry,
revocation, reconnects, and at least one hour of continuous reception. No
one-hour or physical-phone result has been recorded yet.

## Safety

- Never disable origin authentication to repair playback.
- The continuation callback is **not** a new-stream admission endpoint.
- Certificate renewal is twice daily; IP certificates last only about six days.
- `check-server.sh` exercises renewal without replacing the live certificate.
- `prepare-https.sh` is bootstrap only; it refuses to reset an active gateway.
- `update-gateway.sh` restarts the gateway and drops direct listeners. Use a
  maintenance window after cutover.
- Existing Icecast sources were reloaded with HUP, not restarted.
- The current gateway is `radio-gateway@8100`. The older `radio-gateway` on 8099
  was disabled for future boots but left running to drain existing listeners.
  Stop it only after no established connections remain on its listening port.
- `rollout-gateway.sh` switched Nginx gracefully to the new worker; do not use
  `update-gateway.sh` to restart active listeners as a routine update.
- The gateway has capacity bounds; this is not a million-listener capacity claim.
- Clearing `RADIO_DIRECT_ORIGIN` and republishing restores the app relay while
  leaving the protected origin and certificate renewal intact.

Run `check-local-auth.cjs` for authorization checks without purchases, and
`test_gateway.py` for fail-closed callback tests. Operator probes create only
short-lived signing proofs and nonce records, never paid purchases.

The first published continuity probe ended after 1,544 seconds. The source
remained connected, with no server restart; a delayed control check was suspected,
not conclusively proven. The replacement worker logs sanitized closure reasons
and has deterministic tests for transient retries, immediate denials and expiry.
Readiness checks deliberately attempt unauthenticated origin access, producing
expected Icecast authorization failures. Do not treat those as listener denials;
use the gateway's sanitized connection-end events for diagnosis.
