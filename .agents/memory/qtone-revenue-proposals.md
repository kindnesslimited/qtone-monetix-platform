---
name: QTONE member and creator reward rules
description: User-confirmed member access and utility reward allocation for QTONE.
---

The earlier PDF's 2% customer savings, 2% creator reward pool, and 1% QTONE revenue are not the current rule. The user set public member access at 100 local currency for 30 days in mobile-money markets, split 50% to the QTONE creator reward pool and 50% to administration. Countries without mobile money are intended to use a €0.50 card pass for 30 days, but card checkout is not active until an application-ready payment provider is connected.

The user subsequently instructed that the additional 2% utility creator contribution be ignored when confirming the BESOFT/SIGA commission structure. Do not continue treating that earlier allocation as the current business rule. Preserve already-earned rewards and transaction history; a prospective financial-policy change must not silently reduce historical entitlements.

**Why:** After the electricity commission shortfall was explained, the user explicitly removed the additional 2% contribution. Shared receiving numbers do not themselves erase or combine the two companies' separate entitlements.

**How to apply:** Follow [Company payment policy](company-payment-policy.md) for the newer commission rules and required approval. Keep historical qualified-view rewards distinct from future utility commission accounting.

The user requires active paid access before creator profile, listed-channel, or individual content pages can be opened. QTONE grants 30 days after a successfully paid and delivered utility linked to the signed-in account, or alternatively through the user-approved one-time 1,500 RWF membership. See [QTONE membership options](qtone-membership-options.md). Monetix access requires its active paid 30-day pass. Signed-in visits to those pages count toward the visited creator's reward allocation once per member and target every 30 days; the viewer is not paid for viewing.

**Why:** The user confirmed that any member or creator who has valid access should be able to visit other creator pages, and that each eligible page visit should count toward creator earnings.

**How to apply:** Enforce paid access on creator/content data and media endpoints. Keep profile, channel, and post visits as separate targets; one channel/post action must not also emit a profile visit. Qualify only server-verified app visits, exclude self/admin activity, and enforce the 30-day repeat limit server-side. Preserve historical reward periods and distinguish in-app page visits from external platform statistics; cross-origin frames do not expose internal clicks without a supported provider API or participating-site integration.

Eligible item opens/clicks must qualify immediately, without a 30-second playback requirement. A paid member or creator visiting another creator's post, video, profile or listed channel earns one eligible view for that target, not an additional reward for starting playback on the same item.

**Why:** The user explicitly removed watch-time qualification and requested direct access to the creator's proportional share to encourage creators and utility purchases.

**How to apply:** Use a single deduplicated reward basis for content opens and playback starts; never sum both as separate views. Keep the existing per-member, per-target 30-day repeat rule. Do not reclassify unpaid historical activity or rewrite settled rewards.

Do not restrict an already-qualified QTONE visit by the visitor's country; the visited creator's market determines the fund being shared.

**Why:** Paid members visiting Rwanda creators can have non-Rwanda country settings. Filtering their nationality after qualifying the visit made the displayed eligible activity disagree with the reward allocation.

**How to apply:** Keep creator-market separation and event-time paid-access verification, but include all already-qualified member visits in Rwanda fund calculations, including manual period calculations.

Creator Fund allocations must have no minimum pool threshold; even 1 RWF may be shared. Creators may request their confirmed available share starting at 1 RWF, retaining existing administrator approval and verified credit settlement.

**Why:** The user said any money available in the Creator Fund must be shared when creators request it, even if the fund is 1 RWF.

**How to apply:** Do not let per-creator whole-RWF rounding leave every creator at zero while an allocatable franc remains. Preserve total funds; a 1 RWF pool cannot pay 1 RWF to multiple creators. An allocation or request is never proof of a real payout, and unconfirmed supplier receipts are not spendable funds.

Creator income is a proportional share of available Creator Fund money, not a fixed amount per visit. Utility purchases and subscriptions fund the pool under their respective approved percentages; eligible member visits determine creators' shares.

**Why:** On 2026-11-04 the user clarified that visits should show how much can be paid “based on what in creators funds available.”

**How to apply:** Distinguish live estimates, released rewards and actual confirmed cash. Never allocate the same funds to multiple reward periods or let cash-out reservations exceed verified funding. Keep administrator approval and individual provider-credit confirmation.

Current shares of confirmed, unallocated Rwanda funds can be requested without waiting for a manually created reward period; freeze all eligible creators' shares together when a request needs those funds.

**Why:** The user wants creators to have direct access to money generated by eligible clicks. Allocating all shares together prevents an earlier requester consuming other creators' shares of the same pool.

**How to apply:** A live share can change until requested. Preserve fund conservation, existing commitments and currency separation; automatic accounting release is not payment approval or proof of a credited wallet.

The user requires detailed revenue-allocation percentages, funding sources, share calculations and visit-qualification rules to remain admin-only. Member and creator surfaces may show personal activity, estimates, confirmed/available balances and payout status, but must not expose global pools, company splits or internal counting rules.

**Why:** On 2026-11-08 the user reported that allocation details were shown publicly and explicitly limited this information to administrators.

**How to apply:** Keep finance-policy and reconciliation endpoints behind administrator authorization. Creator statements and APIs should return only the creator's personal totals and statuses; public pages, profiles and guide videos must not reveal allocation formulas or detailed qualification mechanics.
