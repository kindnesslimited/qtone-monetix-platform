# BeSoft customer debit and business credit

Customer collections use `POST /api/v1/public/payments/debit-credit`, not collection-only `/debit`.

- Rwanda utilities, creator verification, and creator-website collections credit the active Payment and Commission Settings **main business receiving number**, with the existing protected settlement-number setting as the legacy fallback.
- Tanzania Monetix passes, verification, and creator-website collections credit the existing protected Tanzania Monetix receiving-number setting.
- Radio splits and reviewed creator/company payout batches retain their existing explicit multiple-credit requests.
- Current collections credit the exact customer total. No fee is silently subtracted or added. BeSoft must accept a zero-fee merchant configuration; a definitive validation rejection is a failed, uncharged attempt, not permission to retry with another amount.
- Each attempt freezes its encrypted routing in `besoft_collections` before sending the request. The same request key can never initiate another debit, including after a lost response.
- Debit and credit have separate, stable idempotency keys and transaction references. Provider HTTP acceptance is not payment or settlement proof.
- New purchases complete only when the matching debit and matching beneficiary credit have succeeded. A failed or unknown credit after a successful debit remains held for reconciliation. Never tell the customer to pay again.
- Historical collect-only purchases remain read-only reconciliation paths. They are not resubmitted or converted into new charges.
- New automatically credited utility purchases are excluded from legacy manual collection-transfer availability to avoid transferring them twice.

## Verified owner names

The uploaded merchant OpenAPI and the live public API catalog do not document a phone-owner lookup. Debit, credit, history, status and retry operations are not pre-charge owner-name verification.

Owner-name verification is optional. For airtime and bundles, a supplier-verified recipient name is shown when returned, encrypted in the quote, and compared with fresh supplier validation before any charge. A missing name does not block payment: customers can explicitly confirm the recipient number and total. If both quoted and fresh names are present but different, require a fresh quote and review.

An optional future lookup requires a documented endpoint, request and response contract, authentication requirements and supported networks. Never invent a name, accept a buyer-typed name as verification, or initiate a charge solely to learn the name.

## Release verification

Publish applies the additive routing-table and encrypted quote-name column schema changes. Check the receiving accounts in protected settings before release.

Pure safety tests use fixtures only; they do not prove real payment delivery. No new live payment is authorized by a code change. A new live test requires a specific approved amount, payer and recipient, followed by matching provider debit/credit evidence and actual supplier delivery. Never mark a fixture, API acceptance, or code check as a successful live payment.
