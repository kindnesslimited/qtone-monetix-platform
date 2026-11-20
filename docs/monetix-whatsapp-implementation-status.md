# Monetix WhatsApp implementation status

Reviewed: 11 November 2026.

This is a progress report, **not a declaration that the complete WhatsApp/AI specification is finished**.

## Implemented

- Monetix creator requests for a business number, with international-number validation, duplicate prevention, encrypted phone storage and creator-visible request history.
- Admin request review with private notes and an audit trail. A manual review cannot mark a number active.
- Live Meta account, registered-number inventory, central OTP sender and exact approved authentication-template checks.
- Admin assignment of an already registered number only after live Meta evidence confirms the matching requested phone, connected state, verified ownership and approved display name.
- Protection against duplicate number/request assignments, cross-market access and assignment of the central authentication sender.
- Creator visibility of their own assigned number without exposing provider IDs or private administrator notes.
- Admin pause, re-verified resume and permanent local disconnection. These controls do not deregister a number from Meta.
- Explicit blocked states for failed provider checks. Incomplete or failed inventory checks do not silently activate or disconnect accounts.
- OTP readiness checks now distinguish approved authentication templates from unrelated templates. Readiness does not prove recipient delivery.

## Latest Rwanda sender setup

The owner selected the Rwanda BEPAY sender. Live Meta checks confirmed that it belongs to a different WhatsApp account from the earlier +1 555 sender. The owner securely supplied its two-step verification PIN, and one Cloud API registration request succeeded. A subsequent Meta read confirmed CONNECTED status and VERIFIED ownership; the display name remains PENDING_REVIEW.

The Rwanda account initially had no templates. The agent created `monetix_login_code`, `en_US`, AUTHENTICATION, with a copy-code button, anti-sharing notice and ten-minute expiry. Meta returned APPROVED. The dedicated Monetix account and sender environment variables now point to the verified Rwanda assets. A fresh provider check passed authorization, complete account inventory, sender connectivity and OTP-template readiness.

The development API restarted successfully with this configuration. A separate existing Stripe setup warning remains unresolved. No customer message was sent, and no B&B or other app subscription was changed during the Rwanda setup.

**Release gate:** Republish the updated Monetix environment before running the explicit production webhook setup against the new account. The callback enforces the configured account and sender, so an old production deployment must not be treated as ready for the new account's events. Production subscription reconciliation, a newly authorized recipient delivery test, and actual phone-login integration/verification remain outstanding. Provider readiness is not proof of customer receipt or a working login journey.

## Earlier provider setup and delivery history

The owner supplied credentials and asset identifiers for an independent MONETIX app. The original USER credential expired during recipient testing (Meta error 190, subcode 463). The owner replaced it, and token inspection now confirms a valid SYSTEM_USER credential belonging to the configured app, with WhatsApp messaging and management permissions and no scheduled expiry reported. The configured phone was found in the supplied WABA and reported CONNECTED and VERIFIED. Its last verified display name is BEPAY, with name status PENDING_REVIEW. The replacement secret still needs to be republished into the running production deployment.

The new account initially returned no message templates, despite the owner's reported approval. The agent submitted `monetix_login_code`, `en_US`, AUTHENTICATION, with a copy-code button, anti-sharing notice and ten-minute expiry. Meta returned APPROVED.

Monetix's admin provider inventory now uses only the dedicated Monetix credentials and IDs. Assignments recorded against another WABA are neither synchronized nor changed by these new-account controls. The existing shared connector and legacy QTONE/B&B callback remain unchanged.

The independent callback is `/api/monetix/whatsapp/webhook`. It verifies GET challenges using a dedicated token or a domain-separated HMAC derived from the Monetix app secret; POST requests require the Monetix app's signature and expected WABA. Delivery logs retain aggregate statuses and numeric failure codes, not customer numbers, message bodies or OTPs.

After publishing, run the explicit owner-run setup script with the production origin obtained from deployment metadata:

```sh
NODE_ENV=production pnpm --filter @workspace/scripts exec tsx ../artifacts/api-server/src/scripts/setup-monetix-whatsapp.ts https://monetix.it
```

The script first checks the live production callback, the token's app association, the sender and approved template. It then configures only the Monetix app's messages callback and its own WABA subscription, and reconciles other apps' subscriptions without changing them. It never runs on startup or during publishing. Following the owner's publication confirmation, the script completed successfully and confirmed the Monetix subscription without changing other apps. A correctly signed synthetic event was also accepted by the production callback.

An initial authorized recipient test used the replacement system-user credential. Meta accepted the authentication-template request with HTTP 200 and a message ID. The independent production webhook then reported `failed` with error `131042`: Meta documents this as a payment/billing configuration problem. Read-only account checks confirmed APPROVED account review and configured currency/timezone; the token could not inspect the requested funding metadata, so a missing payment method was not presented as proven. Unrelated SIP/calling health errors did not explain this messaging failure.

The owner subsequently confirmed that billing was fixed and explicitly authorized one retry. Meta accepted that retry, and the signed production webhook reported `sent` with no delivery error. The owner reported that no message arrived; no `delivered` event was found in the subsequent log check. Receipt has not succeeded.

The account inventory contains only the configured Meta-provided +1 555 sender, whose display name is PENDING_REVIEW. Meta's official Embedded Signup documentation explicitly requires 555 numbers to have approved display names before sending. This is a confirmed setup blocker, not evidence that every possible delivery problem has been excluded. Provider readiness and the sender helper now block this sender until its name is approved; the admin flag says “OTP sending checks” rather than incorrectly presenting sender readiness as template approval alone. The guard and the replacement token require publication. The owner can either complete Meta's sender approval or register a dedicated business number. No further test was sent during this investigation. No recipient number, code, token, card details or raw provider error payload was logged.

The new sender helper is implemented, but Monetix phone sign-in is **not yet integrated or enabled**; existing email sign-in remains unchanged. Real delivery and app OTP verification must be completed before claiming end-to-end OTP success.

## Remaining specification

| Area | Remaining work |
| --- | --- |
| Number onboarding | Actual Meta number registration, ownership verification, display-name lifecycle and signed provider-event synchronization. Current assignment selects an already registered number only. |
| Customer messaging | Inbound webhook routing per assigned number, persistent conversations and a retry/idempotency-protected outbound queue. |
| Support | Inbox, tickets, staff replies, human takeover and explicit AI resume. |
| AI assistant | Tenant-specific instructions, knowledge grounding, conversation memory, language selection, safe fallback and human escalation. |
| Knowledge | Document upload/extraction, knowledge CRUD, search and an assistant test interface. |
| Automation | Visual menu/workflow builder, nested options, conditions, follow-up scheduling and purchase checks. |
| CRM | Contacts, tags, consent records, imports/exports, segments and conversation history. |
| Campaigns | Approved templates, scheduling, opt-out enforcement, frequency limits and delivery/read/failure reporting. |
| Sales | Conversation-based content/subscription flows using verified existing payment services, without inferred payment success or duplicate charges. |
| Media | Controlled media delivery and supported voice-note transcription. |
| Packages | Configurable service packages, quotas, costs and enforcement that distinguish provider charges from Monetix fees. |
| Analytics/admin | Real conversation, campaign, conversion, usage, cost and moderation reports. Current request/number controls are not this complete dashboard. |
| Verification | Real inbound/outbound messaging, OTP receipt and verification, human handoff, payment scenarios and production regression checks. |

Publishing the independent provider/callback update does not complete or activate the remaining specification above.

## Latest publication checks

- The independent callback passed local GET-challenge verification, rejected unsigned POSTs, and accepted a correctly signed synthetic event. These are security checks, not a real Meta delivery test.
- API and frontend type checks passed. Ten focused new/legacy WhatsApp configuration and webhook tests passed, including the 555 display-name guard and non-555 compatibility.
- The Monetix mobile guest screen loaded successfully after the workflows restarted.
- After publication, the owner-run setup completed, confirmed the Monetix-only subscription and preserved all other apps' subscriptions. The production callback accepted a correctly signed synthetic event. This does not prove real OTP delivery.
- The original token-expiry blocker was resolved with a validated SYSTEM_USER credential. The initial test failed with Meta billing error `131042`. After the owner confirmed the billing correction, one explicitly authorized retry was accepted and received a signed `sent` event with no delivery error. The owner reported non-receipt, and no subsequent delivered event was found. The 555 sender's pending display-name approval is a confirmed unmet requirement; the new guard prevents additional sends until that requirement is met.
- Replit's official deployment guidance confirms that changing a workspace secret does not automatically update a running published deployment. Republish after the credential/billing changes before claiming the live app has the replacement sending credential.
- A separate startup warning led to a read-only Stripe check: the saved key matches the configured Stripe account, which has charges and payouts enabled with no currently-due requirements. The development webhook is disabled. A complete Stripe endpoint listing did not contain the configured production callback `https://monetix.it/api/monetix/card/webhook`. This needs reconciliation before declaring card payments launch-ready. No Stripe endpoint, payment or financial record was modified during this check.

## Verification and release limits

- API/frontend type checks and production builds passed.
- Nine focused helper tests passed, including OTP-template checks, encryption/phone matching, manual-activation prevention and assignment guards.
- Unauthenticated number/provider endpoints returned 401; the QTONE market was excluded with 404.
- The mobile guest access screen loaded correctly.
- A browser test created a development creator, submitted a request, confirmed persistence after reload, checked the duplicate-submit guard, verified ordinary-creator admin denial, checked the 390px mobile layout, and signed out.
- A second development creator could not see the first creator's request, phone, business details or notes. Its own request/number endpoints returned empty arrays.
- Both temporary test creator/user records, the test request and the two test authentication identities were removed after verification.
- Live registration, assignment, recipient OTP delivery and authenticated admin operations have **not** been proven end to end.
- The existing request/review tables and endpoints were observed in production. The new number-assignment table was added only to development; its additive schema must accompany a later publish.
- No production reset, payment, refund, radio configuration or production identity change was performed.

Do not advertise the complete WhatsApp/AI system as available or call it production-ready until the remaining implementation and live checks are complete.
