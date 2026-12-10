---
name: Monetix Rwanda utility cashback
description: Approved market, cashback destination and collection split for Monetix utility purchases.
---

Monetix utility sales launch in Rwanda only because the existing utility API serves Rwanda. Mobile Money purchases offer the customer a choice: the configured reward returns to the payer's Mobile Money account, or goes to the designated collection number for Ejoheza savings. Each utility has an independent percentage, defaulting to 2%, which authorised administrators may change at any time through verified email approval. Freeze the rate and destinations for each payment; changes apply only to new payments. Bank-card purchases receive no reward. The remaining Mobile Money proceeds go to Monetix's existing Rwanda collection account. Keep Monetix's receiver and share accounting separate from QTONE's own numbers and allocations.

**Why:** The user explicitly confirmed cashback only on Mobile Money and said QTONE must keep its own collection number and share recipients. The user also requires genuine recipient-side transaction proof before any customer-facing claim that cashback arrived.

**Why:** The user later explicitly added the Ejoheza savings alternative. This is customer-selected, not a universal redirection of cashback.

**Why:** The user requested independently configurable percentages and reconfirmed “Mobile Money only” during the cashback reliability audit.

Cashback recovery must not depend on successful utility delivery or an arbitrary historical cutoff. A successful debit, supplier delivery and each receiving credit are independent states.

**Why:** A provider-confirmed cashback credit had never been recorded locally because the supplier delivery failed and stopped further payout checks. Missing local proof did not mean another payment was owed.

**How to apply:** Reconcile original provider records first, match identity/recipient/amount/type and bind each confirmed credit to one payment. Preserve unresolved obligations and alert administrators. Never compensate a missing local reference by automatically repeating a debit or credit. The approved funding model is the original combined customer collection split, not a second customer debit or an invented merchant-balance withdrawal.

**How to apply:** Apply the Mobile Money-only rule to Monetix web, WhatsApp, USSD, receipts and reports without changing the approved integration routing. Keep QTONE utility allocations and Monetix membership distributions unchanged. Preserve supplier principal and fees separately from profit. Whole-RWF cashback rounds down; display the amount before payment. A provider SUCCESSFUL status or `financialReferenceId` in the combined request is not enough: use the separate transfer GET and match transfer ID, recipient, amount and type. Even then, label it provider-confirmed disbursement, not wallet receipt; keep the payout under review and the provider reference separate from any verified wallet transaction reference. Do not initiate a live financial test without specific approval.

Display the customer payment choices as **M Mobile Money** for MoPay and **B Mobile Money** for BeSoft, with administrator-controlled availability.

**Why:** The user's approved two-provider rollout supersedes the earlier instruction to hide gateway distinctions behind a single Mobile Money label.

**How to apply:** Keep technical integration endpoints intact and make payment choices recognizable across web, WhatsApp and reports.

**Why:** Receipt `BEPAY-POCHI-00008` showed a Mobile Money transaction reference where a recipient number could be expected, obscuring the actual payout destination.

**How to apply:** Label provider references as provider references and show the masked destination in a separate field. Never classify cashback as customer-received from provider success or a reference alone; conflicting or incomplete evidence needs review.

For PlayPawa utility payments, issue the PDF only after collection and service delivery are confirmed and a separate transfer GET confirms every expected credit with matching transfer ID, recipient, amount, type and provider financial reference. Mark the result as provider-confirmed disbursement; explicitly say recipient wallet receipt is not independently verified. For other providers, keep using their documented settlement evidence.

**Why:** The user first required receipts to wait for successful service and all credits, then chose separate successful transfer GET status as the receipt-release evidence.

**How to apply:** Refresh the original provider records before sending a PDF or receipt message. Do not treat the POST response as settlement, do not label provider references as wallet transaction IDs, and never retry an ambiguous payment automatically. Keep the independent-wallet-proof flag false unless actual recipient-side evidence exists.

The provider's Subscriber Cashback transfer type enforces a maximum of 2% of the collection. Configurable business reward percentages do not override that provider limit. Do not relabel cashback as partner revenue to bypass it.

**Why:** An explicitly approved live split test on 2026-11-27 was rejected with HTTP 406 stating that total cashback must be at most 2%; no collection or transfer identifiers were returned.

**How to apply:** Check provider-supported funding and disbursement limits before another live test or higher reward. Never retry an uncertain collection automatically, and obtain new approval before changing a test's amounts or routing.

A MoPay transfer returning `SUCCESSFUL` with `transferAccountId: 0` is not necessarily undelivered: the user confirmed both recipient wallets received an authorized 98% revenue-share / 2% cashback test despite that field being zero.

**Why:** Actual recipient confirmation contradicted treating the zero field as proof of payout failure.

**How to apply:** Treat this field as inconclusive, not a reason to resend money. The user subsequently confirmed all payments worked and approved the rollout. Separate transfer GET confirmation must still match the known transfer identity, recipient, amount and type, retaining the provider financial reference; an absent parent field can be bound by the original recorded transaction reference. Do not relabel provider confirmation as independently verified wallet receipt. BeSoft likewise needs each individual credit GET, not only success in debit metadata.
