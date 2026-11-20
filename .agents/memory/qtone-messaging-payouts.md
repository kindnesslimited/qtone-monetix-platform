---
name: QTONE messaging and creator cash-outs
description: Provider constraints for creator messaging and automatic withdrawals.
---

Galaxy's SMS gateway offers only an HTTP send endpoint and no inbound webhook, according to the user. The user explicitly authorized using this endpoint without HTTPS after being warned that the gateway credential, recipient and message travel unencrypted. This approval is specific to QTONE's supplied Galaxy SMS endpoint, not payment providers or arbitrary services. Keep credentials in Replit Secrets, never in source or logs; report inbound SMS and delivery confirmation as unavailable.

**Why:** The user said “Use it as it is ... even if no https” after the transport risk was explained.

**How to apply:** Require the explicit HTTP approval configuration, use only the supplied gateway, reject redirects, bound requests, and never automatically resend uncertain submissions. Do not claim delivery from an HTTP success response.

The user set a 1 RWF minimum available balance and selected partial creator cash-outs. Initially BeSoft handled grouped debit/credit requests. The user then selected PlayPawa for new Rwanda creator payouts, funded from the administrator-configured Creator Fund phone. An administrator reviews and approves the total, then that phone's owner approves one debit funding the selected individual creator credits. Debit and total creator credits must match exactly; reject any fee-bearing transfer. Reserve reward allocations until the recorded provider confirms debit success and each particular creator credit. Unknown outcomes require reconciliation, never an automatic payment retry.

**Why:** The BeSoft combined flow can collect real money from its named payer, so it is safe only under explicit per-request authorization and exact zero-fee settlement checks.

**How to apply:** For Rwanda cash-outs, show the funding account, recipients and summed amount to admins, require last-four confirmation, and initiate the explicitly selected PlayPawa or BeSoft provider only on deliberate approval. Keep the existing twenty-credit application batch limit; never silently split larger selections into extra debits. An email link opens authenticated review and must not itself start a payment. Do not test live transfers without specific batch approval. Every existing request must remain on its recorded provider for reconciliation.

WhatsApp sender selection must require a connected Cloud API number. Token authentication and an approved template alone do not establish that the sending number is registered.

**Why:** A valid token could read templates while sending still failed with Meta error 133010 because the selected number was pending registration. The user requested use of the real, connected sender.

**How to apply:** Check sender registration separately, keep creator announcements, admin communications and cash-out alerts on the same shared sender configuration, and never treat API acceptance as delivery confirmation.

Administrator messaging should have no app-imposed total audience or campaign quota; administrators should be able to confirm dispatch once rather than authorize every batch.

**Why:** The user requested unlimited admin messaging. This means removing artificial application quotas, not bypassing Meta permissions, provider limits, billing, templates or recipient consent.

**How to apply:** Retain bounded queued dispatch, honest progress, pause/resume and duplicate prevention. Pause on provider restrictions or uncertain outcomes, and do not automatically retry failed or ambiguous submissions.

Utility customers want automatic QTONE receipt SMS, not a fee or a link that opens the customer's SMS app. Electricity SMS must be at most 150 characters and include the complete electricity token. Other utility receipt SMS retain their 160-character limit.

**Why:** The user chose automatic SMS, then explicitly changed electricity SMS to 150 characters with the token included.

**How to apply:** Send only after verified delivery, preserve tokens and references without truncation, and account for SMS encoding limits. Do not claim SMS sending is enabled without configured gateway credentials and the owner-approved transport. Keep copy/save receipt access available while provider configuration is missing.

Electricity receipts must distinguish an ordinary supplier receipt from a fiscal EBM invoice. Display EBM details only when eFashe supplies explicit fiscal evidence; invoice checks must not initiate another payment or vend.

**Why:** The user requested the eFashe EBM invoice in the customer's Utilities dashboard. A token or ordinary supplier receipt number alone does not establish that an EBM invoice was issued.

**How to apply:** Keep the original token and receipt available when fiscal data is absent or a check fails. Verify the current supplier documentation/response instead of inventing an invoice endpoint or labeling a QTONE-generated receipt as a new EBM tax invoice.

QTONE defaults to SMS sender `IZERE`; administrators must be able to switch between `IZERE` and `BEPAY`.

**Why:** The user requested IZERE, then added “also bepay so admin can switch anytime.”

**How to apply:** Use QTONE's server-side sender selection for new requests, retain each existing request's sender, and audit administrator changes. Do not substitute Tanzania's sender. Sender selection alone does not establish provider approval or gateway credentials.

`IZERE` uses Galaxy, but `BEPAY` must use Swiftcome's SMS API with the wire sender ID `bepay`, not Galaxy.

**Why:** The user corrected the provider assignment and supplied Swiftcome's send-SMS request format.

**How to apply:** Route by sender, keep provider credentials separate, and preserve historical requests' actual providers. Never automatically fail over between providers after an uncertain send. Use the owner's provided Swiftcome base URL, retaining its `/api/dev` prefix when appending the supplied send-SMS path; do not silently replace it with the bare host.

Delivery retry must recover the original paid service request, not initiate another customer payment or repeat a vend whose outcome is uncertain.

**Why:** The user requested a retry button for eFashe network failures so customers can receive what they already bought.

**How to apply:** Preserve the supplier transaction and execution marker; poll that request, maintain the paid order, and reconcile unresolved failures instead of creating a replacement debit or delivery blindly.
