# Monetise utility cashback: verification and release

## Scope and funding

- Rwanda Mobile Money utility payments only; cards remain ineligible.
- Each utility defaults to 2%. Administrators enter percentages, while the API stores integer basis points (200 = 2%).
- Rates are independent for airtime, voice/data, pay television, RRA tax, cash in/out and electricity.
- A single combined collection debits the payer for the approved total. Its credit legs allocate the whole-RWF reward and business remainder. Do not add a second debit or assume access to a merchant-balance payout API.
- Round the reward down and retain the exact remainder in the business credit. Omit zero-valued API transfer legs.
- Freeze the rate, policy version, paying number, reward destination and business collection number before submission. Later configuration changes never rewrite existing purchases.
- Ejoheza remains an optional destination for the same reward, not an additional reward. A savings collection is not an official Ejoheza account credit.

## Evidence and recovery

Treat customer debit, supplier delivery, business credit and cashback credit as separate states. An API acceptance or aggregate `SUCCESSFUL` response does not prove a customer wallet credit.

For cashback, verify the provider transfer's identity, phone, amount, type, parent collection when returned, explicit success and Mobile Money `financialReferenceId`. Store the original collection ID, transfer lookup ID, provider references and wallet reference separately.

Database uniqueness prevents reuse of a collection reference within Monetise and reuse of a cashback transfer ID or network reference for a different order. Repeated observations are idempotent; state transitions retain encrypted audit details and timestamps.

Recovery polls the original provider records even after supplier delivery fails. Persisted leases and bounded exponential backoff coordinate autoscale instances. There is no arbitrary age cutoff for unresolved cashback. If submission omitted transfer IDs, recovery can use IDs returned by the original verified collection lookup.

**Recovery never automatically submits a new collection, compensating payment, refund or replacement transfer.** A failed or ambiguous original credit remains visible as an outstanding obligation and an administrator alert. Provider-side resolution or a separately authorised, documented recovery operation is required before money can safely be sent again.

## Administration

Open Monetix administration → Payments → Cashback.

- Percentage changes require the administrator's existing authorised session and an expiring, single-use code sent to their registered verified email.
- Approvals are actor/email-bound, rate-limited, locked after five incorrect codes and rejected if another administrator changed the policy.
- History retains the approved version, rates, administrator, time and notification status.
- Reports show payment, delivery and disbursement independently, full split legs, recipient numbers, references, dates, amounts and overdue/failed/ambiguous-credit alerts.
- Totals cover the complete filter, not just the current page. CSV export covers all filtered transactions and escapes spreadsheet formulas.
- “Check original payment” performs provider status reads only. It is not a payout retry.

## Verification and release boundary

Automated tests use synthetic orders, a controlled provider transport and notification stubs. They cover debit/credit equality, rounding, 0%/100%, pending/failed/timed-out credits, recovery after supplier failure, recipient/amount/type/parent mismatches, duplicate credit rejection, observation idempotency, rate snapshots and approval expiry/replay/actor/stale-version/lockout checks. Fixtures are cleaned from development.

Browser verification must distinguish locally intercepted supplier/payment responses from real provider execution. Never describe a mocked browser payment as live financial acceptance.

Before production release, an authorised owner must complete the protected administrator UI/approval check. Any live financial pilot requires separate approval of the exact payer, amount, utility and reward destination. Verify the one debit, each credit's provider evidence, supplier outcome, report and receipt before claiming live end-to-end success. No live test is authorised merely because a funding account has money.

Apply schema changes only through the normal Publish flow. Do not add startup DDL, deployment migration hooks or direct production alterations.
