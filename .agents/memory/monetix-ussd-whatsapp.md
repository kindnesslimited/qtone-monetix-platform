---
name: Monetix USSD and WhatsApp utilities
description: Monetix customers should be able to buy Rwanda utilities through the existing *797# Motari gateway and WhatsApp, using shared orders and payment handling.
---

Monetix USSD uses the existing Motari `*797#` gateway. Record one 10 RWF billing entry per unique billable session; only completed sessions are billable, while failed, cancelled, and timed-out sessions are nonbillable. USSD and WhatsApp purchases reuse the existing catalogue, validation, payment and order-status records. WhatsApp shows each admin-enabled provider as “M Mobile Money” (MoPay/PlayPawa) or “B Mobile Money” (BeSoft), plus card when eligible and configured. Rwanda prefers enabled MoPay, including USSD, with enabled BeSoft as the alternative. Never switch an existing pending order to another provider. Collect recipient, validate immediately, then collect amount, payment method and Mobile Money debit number. Show the verified recipient, payer, total and reward choices before requesting payment. Selecting cashback to the paying account or Savings in Ejoheza authorizes the displayed debit: do not add a subsequent routine `OK` question or repeat validation. Card checkout keeps its explicit hosted-checkout authorization. The WhatsApp flow remains menu/intent-driven unless the user separately approves credit-billed AI.

**Why:** The user confirmed that payments work and required MoPay as the Rwanda default, immediate account validation, and direct payment after the customer's reward selection.

Any WhatsApp number may browse the Monetix utilities menu. Before Mobile Money checkout, collect and validate a separate Rwanda MTN Mobile Money payer number; show the full payer number in the final review so the customer can verify it, and keep cashback tied to that payer. Card checkout does not request a Mobile Money debit number and does not earn cashback.

**Why:** The user asked international WhatsApp customers to browse while paying with a Rwanda number and receiving the cashback there.

**How to apply:** Keep WhatsApp identity separate from the payment recipient; send a WhatsApp order's PDF receipt to the originating chat, even when the customer pays from a different Rwanda number. Do not broaden utility payment markets or start payment before the customer authorizes the displayed details. If material payment details change or a legacy session has not shown the new authorization wording, obtain fresh consent.

**Why:** The user specified the `*797#` Motari gateway, 10 RWF session price, WhatsApp purchasing/support, shared payment processing and no unapproved AI usage, then requested the admin-controlled M/B payment options across customer checkouts.

**How to apply:** Keep channel-specific interaction state and audit records separate from payment truth; only provider-confirmed payment/order status should be presented as successful. Avoid real-money tests without explicit approval.

For Monetix WhatsApp and USSD utility sales, place “BEPAY POCHI” above “MONETISE” in the opening menu and ask for the precise service identifier: recipient phone for airtime, meter for electricity, decoder/smartcard for TV, and RRA payment code. Monetix Rwanda PDF receipts default to Kinyarwanda. After confirmed payment and delivery, send the protected PDF as a WhatsApp document; request a protected PDF link by SMS for USSD sales.

Customer-facing WhatsApp utility copy must use “Monetise,” not “Monetix”; keep secure receipt URLs unchanged.

Rwanda Monetix customer receipts use “BEPAY POCHI APP” with “Partnership with EJOHEZA” and a persistent five-digit business receipt number. eFashe EBM details may appear only when the supplier returns verifiable fiscal data for a supported utility; ordinary receipts and membership purchases are not EBM invoices.

**Why:** The user asked for the BePay Pochi-led menu, clearer service prompts, Kinyarwanda PDF documents in WhatsApp, five-digit Rwanda receipts, the EJOHEZA partnership label, and eFashe invoices where supported.

**How to apply:** Keep Monetix receipt language independent of QTONE. Generate the document only after payment and delivery are confirmed, send it only in an open WhatsApp conversation unless an approved document template is configured, and never label a receipt as EBM without supplier-issued fiscal proof.

The user requires Motari-only changes: preserve existing USSD handlers and callbacks, do not modify CFMS or Besoft, back up Motari configuration and database before production changes, and test separately before deployment. Resolve the reported descriptor exhaustion before implementing new features.

**Why:** The user explicitly set these scope and rollout requirements.

**How to apply:** Do not treat the radio VPS access as access to the private Motari gateway. Verify the target service exists before any changes; source-level leak fixes need the gateway source and relevant error evidence.

Motari uses `FC` to continue a USSD session and `FB` to end it.

**Why:** The user confirmed both gateway action codes.

**How to apply:** Use `FC` for interactive menu responses and `FB` for terminal responses; do not infer that a terminal code is interchangeable with the continuation code.
