---
name: Monetix card access
description: Paid access after the three-minute preview, EUR settlement minimums and safe checkout recovery.
---

## Stripe contract and failed-attempt recovery

Keep an explicit stable card-only checkout API contract rather than assuming the newest SDK's writable fields match this merchant account's supported request.

**Why:** The account rejected the SDK's dynamic payment-method filter. Changing the request then hit Stripe's remembered idempotency result, not a fresh checkout.

**How to apply:** Never rotate keys for an ambiguous timeout or missing local session ID. Recover/replay the original request first. Preserve any recovered session; only a definitive provider rejection allows a separately idempotent corrected request on the same local order. Do not raise the approved price silently.

Monetix collects card-access payments through the existing BESOFT IT Stripe account. The approved offer is €0.50 for thirty days, one time, without automatic renewal. PayPal is also an available method when its readiness checks pass. BeSoft Mobile Money costs 500 TZS in Tanzania; Rwanda uses Mopay Mobile Money for 100 RWF per thirty-day pass.

**Why:** On 2026-11-03 the user approved €0.50 for one thirty-day period after the account's EUR settlement minimum rejected US$0.50; the user also confirmed 500 TZS for thirty days. On 2026-11-26, they set Rwanda mobile access to 100 RWF permanently and requested Mopay collection.

The BESOFT IT Stripe account settles in EUR. Stripe rejected nominal US$0.50 as `amount_too_small`, because minimums apply after settlement-currency conversion.

**Why:** Both the live account's read-only currency response and an uncharged checkout request confirmed this constraint.

**How to apply:** Use the approved €0.50 offer, not nominal US$0.50. Obtain user approval before changing its currency or price. Preserve valid old checkouts; replace an unlinked old dollar attempt only after a definitive below-minimum rejection, never on a network failure.

**How to apply:** After the three-minute preview, require verified payment before Monetix playback. Preserve already-paid passes and pending legacy-price attempts; verify each checkout against its stored amount and currency, not today's offer. Keep international card sales out of Rwanda's utility pool.

## Tanzania mobile-money pricing and payment safety

Set a Tanzania pass price only from an explicit operator-approved TZS amount; do not infer it from the €1 card price or the creator verification fee.

The user approved 500 TZS for Tanzania's 30-day mobile-money access pass.

**Why:** These are different products, and guessing an exchange rate or reusing another fee would authorize an unintended customer charge.

**How to apply:** Keep collection unavailable until a price is configured. Preserve uncertain payment attempts across retries and payment-method switches; only verified settlement grants access.

Both Monetix and QTONE allow three minutes of anonymous media preview before requesting payment. Do not issue seven-day trials. Old long-trial records remain for history but cannot unlock playback.

**Why:** The user subsequently requested three free minutes for everyone joining, superseding immediate paid-only access and QTONE's thirty-second preview.

**How to apply:** Honor the signed three-minute preview separately for each market, reject legacy long-trial cookies, and preserve valid paid entitlements. Do not silently increase a price if account settlement-currency minimums reject it; explain the provider restriction.

Do not run account-wide Stripe webhook cleanup. Keep development callbacks and production callbacks at different URLs, with their own signing secrets.

**Why:** This is an existing merchant account, not a new dedicated account. Account-wide cleanup can affect other products. Separate databases can create different signing secrets; registering both against the same callback URL causes valid events to be rejected by the other environment.

**How to apply:** Touch only endpoints explicitly owned by Monetix, and initialize the published callback in the published environment.

Verify that Stripe migrations actually created the expected schema before declaring checkout ready.

**Why:** The sync package can resolve its migration call successfully while silently skipping a missing SQL directory after bundling.

**How to apply:** Preserve the package's migration assets and check a required relation, rather than treating a resolved migration promise as proof of success.

Keep Monetix checkout opted out of account-default Stripe Managed Payments; BESOFT IT remains the intended merchant.

**Why:** The live account enables Managed Payments by default. Stripe rejected the card-only checkout filter with an explicit conflict until the request disabled Managed Payments. A rejected Stripe attempt also blocked the subsequent PayPal choice through the shared pending-pass guard.

**How to apply:** Apply the merchant choice consistently to public access and Content API subscription checkout. Recover a missing Stripe session with the original durable idempotency key, then expire an unpaid checkout before switching to PayPal; never discard an ambiguous or completed payment.

Recreating a deleted Monetix webhook needs a new, deterministic creation-key generation, not the deleted endpoint's original creation key.

**Why:** Stripe can replay an earlier creation result under the original idempotency key even after that endpoint was deleted. A missing callback must not leave card initialization permanently unavailable.

**How to apply:** Replace only an explicit missing-resource 404 on the approved account; include the previous endpoint identity in the replacement key. Fail closed on disabled endpoints, ownership/address mismatches, permission errors and transient failures. Keep each environment's signing secret separate.

A copied development callback mapping is not a working production webhook. A narrowly verified copy may be replaced without enabling the disabled development endpoint.

**Why:** A published database contained a production callback row referencing this project's disabled development endpoint. Treating that as a generic disabled production callback prevented legitimate card setup from recovering.

**How to apply:** Require the approved merchant account, exact current workspace, owned product metadata and matching callback path before creating a new production endpoint and environment-specific signing secret. Never reactivate an endpoint at the correct production URL automatically, share development signing secrets, or modify unrelated merchant callbacks.
