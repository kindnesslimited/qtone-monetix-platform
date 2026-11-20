---
name: QTONE cleanup isolation
description: Product boundaries when resetting or deleting QTONE data.
---

QTONE cleanup must leave Monetix data and live radios untouched.

**Why:** The user repeatedly specified that only QTONE should be cleaned and that Monetix has live radio that must not be touched.

**How to apply:** Establish ownership and cross-product dependencies before deleting accounts or financial records. A QTONE-prefixed table name or Rwanda country code alone is not sufficient justification for a blanket deletion in the shared database.

Normal recordkeeping for new activity must remain enabled.

**Why:** The user described the requested cleanup as a one-time restart and explicitly said the existing recordkeeping logic should apply to future activity.

**How to apply:** Do not disable payment recording, reconciliation or audit protection to make historical data disappear. This note is not authorization for any future reset.

The owner's production SQL console wraps selected statement batches in a transaction.

**Why:** The owner confirmed a harmless batch containing SET TRANSACTION, a DO isolation check and a SELECT returned successfully; earlier attempts with explicit outer BEGIN failed in the console.

**How to apply:** For owner-run console batches, let the console supply the outer transaction and retain an isolation guard. Standalone-client tests must emulate that wrapper. This does not grant Agent production write access.
