---
name: QTONE service suppliers
description: Separate PlayPawa utility collection from eFashe service delivery and verify country support.
---

Customer-facing QTONE and Monetix Mobile Money checkouts use “B Mobile Money” for BeSoft and “M Mobile Money” for MoPay/PlayPawa. The company administrator controls which options are offered to new checkouts; BeSoft is the default, while MoPay remains off until its recipient-credit route is verified. Preserve each existing attempt's original provider and reconciliation route.

**Why:** The user now requested both providers as selectable customer payment options and an admin switch to show either one or both. A live MoPay transfer was reported SUCCESSFUL but had `transferAccountId: 0` and did not reach the wallet.

**How to apply:** Preserve the original provider through reconciliation; never switch providers or invite another debit while a charge is uncertain. For MoPay credits, require the separate transfer GET to match ID, collection, recipient, amount and type, with a funded transfer account and provider reference. A type-2 cashback is not wallet-confirmed without separate recipient evidence; do not send the final utility receipt until every required credit and service delivery are confirmed. Keep BeSoft collection/credit and eFashe delivery confirmation distinct. Treat sample numbers and the example 98% revenue/2% cashback as illustrative, not configured routing or an authorised business-policy change.

For combined Mopay/PlayPawa collections, use the configured airtime and voice/data bundle split, including the same customer cashback. Do not invent the example 2% cashback from sample API payloads. Keep supplier delivery and financial settlement evidence distinct.

**Why:** The user confirmed existing commission rules for combined collections and later specified that voice/data bundles use the same cashback process as airtime.

**How to apply:** Treat collection, business credit, delivery and company/creator settlement as distinct confirmations. Unknown numeric provider statuses must not be guessed as success.

Do not assume a PlayPawa HTTP error means that no wallet debit occurred.

**Why:** A live combined debit/credit request returned HTTP 406 without a usable collection ID, while the user reported approving the prompt and having money deducted. Provider settlement and the credit remained unverified.

**How to apply:** Keep such attempts unresolved and block repeat debits. Reconcile the original collection and each credit using provider references or provider-side logs. A user's report of deduction is not proof that the recipient credit succeeded.

BeSoft remains the default for creator payouts; administrators may select
PlayPawa or BeSoft for a new payout approval.

**Why:** The user requested BeSoft and administrator choice for payouts. The later customer-facing Mopay request does not authorize silently changing creator payout routing.

PlayPawa Partner Revenue Share recipients require provider authorization. A payee-permission error must not be worked around by changing transfer types, recipients or approved splits.

**Why:** Combined collections can reject a revenue-share recipient while leaving the customer's debit uncertain.

**How to apply:** Ask the provider to authorize the configured payees and reconcile the original attempt before another collection.

Creator payouts may debit only the administrator-configured Creator Fund wallet.

**Why:** When explicitly offered other administrator-approved funding wallets, the user selected “Creator Fund wallet only.”

**How to apply:** Provider selection does not permit an arbitrary funding phone or company collection wallet. Keep creditor entitlement checks and fund reservations separate from the funding phone's approval.

**How to apply:** New approvals use the administrator-configured Creator Fund phone, not a merchant balance or the company commission-account setting. The user explicitly reconfirmed one approved total debit funding the requested creators' individual credits. Freeze the administrator's provider selection; never switch existing uncertain payouts to another provider. Funds availability is not approval of recipients or an amount; the administrator must review the selection and the funding phone owner must approve the prompt.

In Rwanda, the customer selects a supplier service and pays that service's price. Grant 30 days of QTONE access only after confirmed service delivery.

**Why:** The user explicitly chose service purchases, rather than a separate Rwanda access fee, as the qualifying action.

**How to apply:** Do not unlock access for a pending or failed delivery, even when PlayPawa confirmed collection. Keep paid-but-undelivered orders visible for support reconciliation; do not automatically charge again. Treat a provider-reported amount that differs from the requested amount as review until the user confirms a fee rule.

Automatically fulfil the customer's selected eFashe service after verified payment. Check supplier float before requesting payment; if it is below the service value, show “This service is temporarily unavailable. We'll be back soon.”

**Why:** The user called this the key service rule: successful payments must lead directly to the requested service, and insufficient eFashe balance must stop new customer payments.

**How to apply:** Check the selected amount during price preview and revalidate supplier float immediately before debit. Never collect for a known unavailable service, treat an acceptance as delivery, or ask for another payment if a paid service is delayed.

The supplied documentation labels `https://sb-api.efashe.com/rw/v2` as Rwanda production and `https://qa-sb-api.efashe.com/rw/v2` as Rwanda QA. Do not infer that the `sb` hostname is a sandbox.

**Why:** The production hostname is misleading without consulting the documented server descriptions.

**How to apply:** The user confirmed that the supplied credentials are live credentials and requested the live eFashe environment, including connection checks. Treat them as live even if their environment-variable names contain QA. Use read-only catalog checks, not real vending transactions, for connectivity tests. Rwanda documentation does not establish Tanzania service coverage; verify that independently before enabling TZS service purchases.

Documentation: https://sb-vapi.efashe.com/rw/api-docs/index.html

PlayPawa's live collection-status URL requires the numeric collection record ID, not the `MC…` transaction reference.

**Why:** A live status request using an MC reference returned an explicit Java Integer conversion error, despite the supplied documentation naming that path parameter `transactionId`. A local HTTP 202 is not proof that the provider accepted or settled a collection.

**How to apply:** Preserve the provider's numeric ID when available, separately from the meaning of its MC reference. If an ambiguous collection has no lookup ID, obtain the numeric record ID from PlayPawa before reconciliation. Never repeat a charge or mark it settled merely because the customer reports a deduction.

For Rwanda voice/data bundles, the live `vend/validate` response is authoritative. It uses nested `ers_bundle_group` entries (package and duration) with `ers_bundle` leaves, not only the flat stock schema in the older documentation. Preserve each bundle's identity even when multiple packages have the same price.

**Why:** Bundle availability depends on the recipient number and the live supplier catalog; invented or stale bundle options can cause failed purchases.

**How to apply:** Ask for the recipient number, recursively inspect the live catalog, preserve category/duration/ID/price, and revalidate the selected ID plus price before collection. The live `stockExtraInfoKey` is `bundle_id`; pass the chosen ID in vend execution's `extraInfo`, not just the amount.

The Airtel Rwanda bundle catalog can be present in nested `stock` even when `selectAmount` is null and pricing is flexible. The tested live response omitted the registered account name.

**Why:** Reading only the legacy flat schema incorrectly suggested that no bundles were available. A successful validation is still not proof of recipient identity.

**How to apply:** Never invent packages from a flexible amount range or assume missing choices without inspecting the live response structure.

Owner-name verification is optional for airtime and bundle purchases. Display the verified name when returned; otherwise customers can confirm the recipient number and continue paying.

**Why:** The user explicitly clarified: “name verification is not mandatory” and “if not provide please let owner customer continue pay.”

**How to apply:** Never block solely because an owner name is unavailable. Show the recipient number, selected package and exact total, and require explicit confirmation. Retain supplier revalidation, debit-and-credit routing and duplicate-payment protections. Do not invent verified names or charge solely to discover a name. If a previously displayed name changes, require review of fresh details.

For a definitively failed debit, show only “Payment failed. Please try again.” and a customer-controlled retry action.

**Why:** The user requested “If debit not pass message must only ask customer try again.”

**How to apply:** Keep provider diagnostics in financial records, not the customer failure paragraph. This does not authorize automatic retries or treating pending, uncertain, contradictory, or paid-but-undelivered transactions as failed.

Live eFashe airtime validation can omit the recipient-number echo as well as the owner name.

**Why:** A live validation returned valid stock, balance, price limits and a transaction ID but no `customerAccountNumber`; requiring a nonempty echo incorrectly blocked the test.

**How to apply:** Preserve the explicitly submitted recipient throughout validation and execution. A missing echo is not a different recipient; compare canonical Rwanda formats if an echo is provided and review actual mismatches.

An unconfirmed eFashe execution response can still correspond to successful delivery.

**Why:** A live execution returned an unconfirmed response, while polling the same supplier transaction subsequently returned a successful delivery and receipt.

**How to apply:** Persist the execution attempt before submitting, then poll that same transaction. Never repeat the vend or create another debit merely because execution timed out or returned an unexpected response.

After confirmed customer payment and successful eFashe delivery, automatically prepare a PDF receipt and send the original payer a secure SMS link. The receipt must not be exposed before both are confirmed; the SMS link can carry a high-entropy bearer token in its URL fragment, never in its server-visible path or query.

**Why:** The user requested an automatic first-time service flow with a PDF proof and SMS link, and manual review only for failures.

**How to apply:** Keep payment, supplier delivery, receipt generation and SMS submission as distinct states. An SMS failure must not reverse confirmed payment or delivery. Never re-debit or re-vend to recover a receipt; do not label an SMS as delivered when the gateway only confirms submission.
