---
name: Monetix payment API scope
description: Creator-only website API portal, monthly pricing, and payout boundaries.
---

The portal is only for creators who already have an account in the system, not unrelated businesses. Creators want API access to connect their other websites and increase distribution of their content. API access costs US$50 monthly; the Payment API has no separate fee. Its requested collection-method list is mobile money and cards only.

**Why:** The user narrowed the earlier business-facing portal request to existing creators and specified the monthly price and free Payment API.

**How to apply:** Restrict portal eligibility to existing creator accounts; do not onboard unrelated companies. The user confirmed their external websites need both content distribution and payment collection. Keep the content API subscription separate from public content-access passes and creator earnings; do not charge it merely for issuing Payment API keys. A creator-only scope does not itself establish provider authorization to collect payments on external sites.

The user also wants creator cash-out choices through PayPal, Stripe-supported accounts, and Rwanda/Tanzania mobile money.

**Why:** The user explicitly requested these payout choices. Collection support does not itself establish payout support.

**How to apply:** Verify each provider's payout capability, account authorization, and supported markets before enabling a method. Never label a payer-funded transfer as a withdrawal of collected merchant funds. Do not allow sandbox balances to fund real payouts or offer live self-activation without the necessary provider approval.

Creator-website card checkout is part of the free Payment API, not the public €1 access pass and not the US$50 content-feed subscription. Keep setup simple for existing creators and their registered official websites.

**Why:** The user explicitly asked to enable live card collection for creators’ official sites and said it must be “simple and easy and quick.”

**How to apply:** Use server-side live API keys and Stripe-hosted checkout, without requiring the content subscription to collect payments. Attribute collections to the creator website under the platform merchant. Do not imply that collecting a card payment automatically credits creator reward earnings or authorizes a cash-out.

Use server-side PayPal API credentials for Monetix rather than requiring the account-connection card.

**Why:** The user explicitly chose “use secret key” after the PayPal connection offer and supplied credentials through the secure secret form.

**How to apply:** Do not repeatedly ask the user to connect PayPal through the connector. Authentication and even a payouts OAuth scope do not prove that live creator payouts have been approved.
