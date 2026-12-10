---
name: Company commission and settlement policy
description: Market-specific BESOFT, SIGA and DM BRODCUST roles, commission splits and financial approvals.
---

## Market-specific partner name

For Monetix the business partner is **DM BRODCUST**, replacing SIGA ART RWANDA in Monetix's company-facing presentation. QTONE's Rwanda partner remains SIGA ART RWANDA.

**Why:** The user explicitly specified the Monetix replacement on 2026-11-03.

**How to apply:** Keep market-specific labels. Do not rewrite historical entitlements or change configured receiving numbers merely to rename the partner; existing internal ledger identifiers may remain for compatibility.

For QTONE, BESOFT is the system administrator and business collection manager, and SIGA ART RWANDA is the business partner. Maintain separate company entitlements even when both receiving accounts use the same Mobile Money number. Store account destinations in protected backend settings, not source or memory.

**Why:** The user explicitly requested separate company financial records despite a shared receiving destination.

**How to apply:** Never merge company ledgers by phone number. Changing a recipient must not rewrite the identity or entitlement of either company.

Utility commissions on sale value are electricity 1.5%, MTN airtime 4.2%, Tigo/Airtel airtime 5.5%, and StarTimes 3%. The user replaced the previous 50/50 split with BESOFT 30%, SIGA ART 30%, and Creator Fund 40%, totaling 100%. The additional 2% utility-sales contribution remains removed. Other services split net earnings after supplier costs, not gross customer collections.

**Why:** The user explicitly requested “besoft 30 and siga art 30 and 40 crator fund then total is 100%,” replacing the earlier company-only split.

**How to apply:** Keep tax/supplier principal, commission entitlement, actual settlement and legacy creator rewards distinct. Do not retroactively erase earned rewards. Financial rounding must not lose undistributed entitlements.

For QTONE Rwanda airtime and voice/data bundles, allocate 1% of the sale to customer cashback, 0.5% to SIGA ART RWANDA, 0.75% to BESOFT, 1% to the Creator Fund, and 96.75% to the main collection account. All QTONE utility and subscription sales contribute to the Creator Fund according to their active, approved category rules; the qualified-view payout calculation remains unchanged. Only confirmed Creator Fund receipts back payable balances.

**Why:** The user explicitly approved this revised split and instructed that all utility and subscription sales fund the same Creator Fund on 2026-11-09, superseding the earlier airtime exception.

**How to apply:** Apply policy changes through the existing administrator email-OTP and audit flow; new splits apply only to new orders. Keep separate beneficiary entries and evidence even if destinations are shared. Provider transfers are whole RWF: use deterministic largest-remainder rounding, preserve exact debit/credit equality, and record the actual rounded recipient amounts so company balances cannot go negative. Confirm Creator Fund credits before they count as available payout backing; do not backdate missing credits or initiate unapproved live transfers.

For QTONE Rwanda StarTimes Mobile Money payments, allocate 1% of the sale to customer cashback, 1% to the Creator Fund, and 1% to BESOFT; send the remainder to main collection. For electricity, allocate 1% to customer cashback and 0.5% to the Creator Fund, with the remainder to main collection. Electricity has no SIGA or BESOFT share under this direct split.

**Why:** The user specified these direct service-value allocations on 2026-11-05.

**How to apply:** Credit the payer and configured Creator Fund/BESOFT accounts in the same Mobile Money collection-transfer flow, preserve each beneficiary's settlement evidence, and block card routes that cannot send the required split. New percentage or destination changes remain subject to email OTP approval.

QTONE monthly Creator Content API subscriptions contribute 40% of net subscription revenue to the Creator Fund. Keep the contribution in separate USD accounting until conversion; it must not increase RWF cash-out availability before verified conversion and funding.

**Why:** On 2026-11-04 the user confirmed “40% of net subscription revenue” and “Keep USD separate until converted.”

**How to apply:** Deduct verified processor fees and tax, exclude Monetix subscriptions, and handle refunds without inventing funds. Preserve the agreed rate for existing subscriptions when changing future subscription settings.

For Monetix, BESOFT and DM BRODCUST keep their company percentages in EUR. Creator currency exchange must use an online rate and an administrator approval process, with a transfer report and supporting-document attachments for manual equivalent-fund transfers.

**Why:** The user explicitly requested retained EUR company shares and transparent, documented creator currency conversion.

**How to apply:** Keep company entitlements distinct from Creator Fund conversions. Distinguish exchange quotes, approved accounting conversions, actual funding and completed transfers; a quote is not proof that money moved.

Currency exchange must be available for both country Creator Fund pools and individual creators' earned balances.

**Why:** The user explicitly selected “Both” when asked which balances need conversion.

**How to apply:** Reserve the original balance while approval is pending, preserve the source currency and actual transfer evidence, and never make the same funds withdrawable through both exchange and native cash-out.

RRA uses separate original tax principal, service charge, agent earning, and main business service-charge remainder. Apply the approved three-way split only to agent earnings, never original tax principal.

| Original RRA payment (RWF) | Service charge | Agent earning |
|---|---:|---:|
| 1–1,000 | 160 | 80 |
| 1,001–10,000 | 300 | 150 |
| 10,001–40,000 | 500 | 250 |
| 40,001–75,000 | 1,000 | 500 |
| 75,001–150,000 | 1,500 | 750 |
| 150,001–500,000 | 2,000 | 1,000 |
| 500,001–1,000,000 | 3,000 | 1,500 |
| 1,000,001–5,000,000 | 5,000 | 2,500 |
| 5,000,001+ | 10,000 | 5,000 |

**Why:** The user supplied these brackets as a distinct RRA service-charge structure.

**How to apply:** Add the charge to the original tax payment, split only agent earnings, and retain the existing tax settlement process.

The user initially selected merchant-balance distributions, then expressly approved payer-funded combined debit/credit transfers for both creator cash-outs and company distributions. Creators submit requests, the administrator receives email and confirms a reviewed batch, and the commission account owner approves the summed debit on Mobile Money. Company transfers likewise require a reviewed total debit and separate beneficiary credits. This does not authorize an unreviewed batch or merge company collection accounting.

Every administrator change to payment settings requires a single-use, expiring email OTP sent to that administrator's registered email before activation, plus an append-only audit and post-change notification.

**Why:** The user corrected the creator payout funding model and then confirmed company transfers with “Yes approve each total debit to credit real time,” while requiring verified, attributable financial changes.

**How to apply:** Use the approved funding account, not customer payment numbers, for reviewed batches. Preserve individual creator requests and separate company beneficiary records, even for identical receiving numbers. Never describe this as withdrawing an API merchant balance or label calculated shares as paid. Verify debit success and each individual credit, and obtain specific live-test approval before financial tests.

BeSoft customer payments must include a receiving credit account, not just a collection-only debit.

**Why:** The user explicitly clarified: “all the time we do debit, we must have a credit number to send the money.”

**How to apply:** Use the documented combined debit-and-credit operation, preserve the configured destination for each attempt, and keep collection and credit settlement distinct. Never retry an old collection-only attempt as a new combined charge or transfer automatically credited funds a second time.

MoPay is the default for new Rwanda Mobile Money customer transactions. BeSoft remains an alternative that the administrator may enable or disable, including displaying both choices.

**Why:** The user confirmed the live payments worked and explicitly approved this production provider policy.

**How to apply:** Prefer enabled MoPay for new Rwanda checkouts without changing existing payment attempts, Tanzania routes, beneficiary allocations or frozen accounting. Preserve later administrator availability choices across restarts and releases; the approved rollout is not permission to keep re-enabling a provider an administrator disabled.
