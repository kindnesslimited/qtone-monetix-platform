---
name: Airtel Rwanda production integration
description: Airtel's handover is not enough to authorize live collections or verify final payment states.
---

The user identifies the supplied guide as their own project's API document and does not require written Airtel approval. Do not impose a provider approval letter as a project prerequisite. Production payment implementation still needs working signature generation, collection-status lookup identifiers and final status-code meanings, and authenticated reconciliation; do not invent these technical details.

The user confirmed that the credentials saved in Replit Secrets are production credentials. Authentication alone does not establish collection, KYC, or payout availability.

**Why:** The user explicitly rejected an approval-letter prerequisite. The guide nevertheless leaves signing and status semantics unresolved, so credentials and a production URL alone cannot establish a working payment flow.

**How to apply:** Verify capabilities through documented requests where possible rather than repeatedly requesting written approval. Keep payment initiation disabled until the technical details are established and tested. Never guess signatures, lookup IDs, status mappings, or callback trust. For KYC, expose only the minimum verified name and phone needed for confirmation, not the other personal fields in Airtel's sample response.

Production KYC previously returned an explicit “IP address not allowed” error even though OAuth succeeded. A later live check again received OAuth HTTP 200 followed by user-enquiry HTTP 403; no name was returned, and the 403 body was not inspected for a more specific reason.

**Why:** A generic HTTP 403 previously obscured that the tested request was blocked by Airtel's IP allowlist, not an established phone-format error. Replit documentation states that deployment outbound IPs are not static.

**How to apply:** Check sanitized provider error messages before guessing KYC formats or permissions. A successful OAuth token does not prove the user-enquiry route is allowed. Do not treat an observed workspace egress IP as a permanent deployment IP; production may require an approved fixed-egress gateway.

After the user allowed the observed workspace IP, production v2 KYC returned `ROUTER007` with `RW opco version [2.0] NOT_ALLOWED`. A later v2 name-enquiry attempt returned HTTP 403 after OAuth succeeded; no name was returned. The documented v1 path previously responded with HTTP 200 but application-level failure (`success: false`).

**Why:** The advertised latest KYC version was not enabled for the tested Rwanda route, and HTTP 200 alone did not mean a verified name.

**How to apply:** Use the actual provider response to establish version availability. Require application success and a real returned name before labeling a lookup verified; do not treat an unsuccessful lookup as conclusive evidence of an unregistered customer without establishing the required MSISDN format. Do not switch production verification to v2 while its Rwanda endpoint returns 403.

The fixed radio-VPS egress also received `ROUTER007` with `RW opco version [2.0] NOT_ALLOWED` on v2, while v1 successfully returned a name for the user-authorized lookup.

**Why:** This confirmed that v2's failure is the Airtel Rwanda route/version, not Replit's changing egress address; moving the request to the radio VPS did not enable v2.

**How to apply:** Keep customer lookups on v2 only after Airtel enables it for Rwanda. V1 is a tested fallback, but do not switch the customer flow without the user's choice.

The tested production v1 KYC lookup requires the nine-digit Rwanda national MSISDN without `250` or a leading `0`. The same authorized number failed in international format but succeeded in nine-digit format with `success: true` and a returned name.

**Why:** The international-format request misleadingly returned “You are not Register With Airtel Money” rather than a format error.

**How to apply:** Canonicalize and validate Rwanda numbers before passing the national nine-digit value to this KYC endpoint. Do not extrapolate this format to collection or payout endpoints without checking their contracts.

Apply Airtel recipient-name verification to airtime, data-bundle and voice-package purchases across the shared customer flows, independently of enabling Airtel payments.

**Why:** The user explicitly requested customer-visible names for these purchases after live name lookups succeeded; they did not request changing the payment provider as part of that change.

**How to apply:** Display the verified name with the recipient before the existing final confirmation. Retain the optional-name rule when lookup is unavailable, do not fabricate a verified name, and do not collect or retain unrelated KYC attributes.

If using the radio VPS for Airtel egress, keep the relay isolated from Icecast and activate it only after its authenticated HTTPS route passes an external smoke test.

**Why:** The shared VPS hosts live broadcasts; an attempted relay route returned 404 and was removed without interrupting radio services.

**How to apply:** Bind the relay to loopback, expose only the authenticated name-lookup endpoint, and never route app traffic through it or restart Icecast until the full route test succeeds.

The user confirms Airtel merchant v1 is the intended live production collection path, despite the handover listing v2. The user's v1 sample shows bearer authentication without signature headers, but does not establish that production v1 is enabled or define final status semantics.

**Why:** The user's live-endpoint instruction overrides the handover's assumed route, while one production v1 attempt returned an application failure and no confirmed collection.

**How to apply:** Use v1 only as the user's directed production diagnostic path. Require an application-level accepted result and authoritative status confirmation before claiming a debit succeeded; never retry a collection with an uncertain outcome.

The production `GET /standard/v1/users/balance` check succeeded through the fixed radio-VPS egress and reported an active Airtel account. This does not prove the merchant collection product is enabled or that a collection request is valid.

**Why:** Production OAuth and the balance endpoint worked while the collection request returned an application failure.

**How to apply:** Separate account authentication/balance health from collection-product activation, request requirements and final transaction verification. Never treat a successful balance lookup as proof that payments work.

Two single-attempt production v1 collection requests—one with the Rwanda national MSISDN and one with the full `250` prefix—returned the same application failure (`500` / `1500`), and neither produced a transaction ID or a status record.

**Why:** Changing the phone representation did not change the provider result, so repeatedly retrying or changing only MSISDN format is not a justified fix.

**How to apply:** Stop collection retries until Airtel explains result `1500` or confirms the required production merchant headers/activation. Treat a missing status record as unconfirmed, not as proof of wallet receipt.
