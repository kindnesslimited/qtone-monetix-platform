---
name: Utility schema rollout
description: Existing dev database drift can make Drizzle push propose truncating QTONE user rows for an unrelated unique constraint.
---

When adding utility-order columns, never accept a schema-push prompt that would truncate existing QTONE users merely to resolve an unrelated username uniqueness mismatch.

**Why:** the current development database contains existing user rows and has schema drift unrelated to additive utility-payment support fields.

**How to apply:** inspect the exact schema diff first; stop if the proposed rollout is destructive, preserve user rows, and apply only the explicitly approved additive change through a safe development-side migration path. Do not copy this workaround into production.
