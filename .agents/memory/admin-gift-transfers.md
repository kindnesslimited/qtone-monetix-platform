---
name: Admin gift transfers
description: Global gift payments must use the provider's current paired Mobile Money routes.
---

Administrators can create named gifts with one payer and one or more individually priced recipients. Keep gifts draft-only until an administrator explicitly submits one. New gifts use one MoPay/PlayPawa `collectionTransfers` request with Revenue Share type 1 credits. Mark a gift complete only after a separate collection GET verifies the exact amount and payer and separate transfer GETs verify every recipient, amount, type, and financial reference. This proves provider disbursement, not independent recipient-wallet receipt. Never retry an uncertain request. Every type-1 recipient must be authorized by the provider.

The current MoPay gift route supports Rwanda only, with an MTN payer number in the 078/079 ranges; recipients must use Rwanda mobile numbers. Tanzania is not supported for new MoPay gifts. Existing submitted BeSoft gifts can still be reconciled on their original references, but old BeSoft drafts must not be sent.

**Why:** the user selected MoPay for gifts and Revenue Share type 1; the supplied API and existing client do not provide a generic gift type or Tanzania collection route.

**How to apply:** show Rwanda only for new gifts, tell the payer to cancel if the prompt amount differs or an extra fee appears, and use GET-only reconciliation after submission.
