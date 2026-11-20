---
name: QTONE WhatsApp OTP transport
description: The owner-approved shared sender rule for QTONE and Monetix phone sign-in.
---

QTONE phone sign-in uses the approved Monetix WhatsApp sender and authentication template for WhatsApp delivery. Phone identities, account records, sessions, OTP challenges, and all other customer data remain platform-specific.

**Why:** The QTONE WhatsApp connector credential expired, and the user explicitly approved reusing the Monetix sender rather than using the old connection.

**How to apply:** Share only WhatsApp OTP transport; do not merge QTONE and Monetix accounts or reuse B&B credentials/webhooks. Keep QTONE's WhatsApp OTP admin toggle and SMS fallback intact. Check provider readiness before enabling sends, and never treat provider acceptance as confirmed message delivery.
