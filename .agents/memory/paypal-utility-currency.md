---
name: PayPal utility currency
description: Keep foreign-currency utility receipts distinct from local wallet settlement funds.
---

PayPal utility checkout uses a customer-approved, expiring USD conversion of the RWF service total. Preserve the original RWF price, accepted exchange rate, USD capture and provider net/fee evidence separately. Do not add a new customer surcharge without approval.

**Why:** PayPal does not settle these purchases in RWF. A successful USD capture can fund a prepaid supplier service, but is not evidence that the Rwanda business Mobile Money wallet received that equivalent.

**How to apply:** Exclude unconverted PayPal receipts from Rwanda wallet settlement availability. Keep utility delivery conditional on authoritative payment confirmation, and retain refund review and audit evidence.
