---
name: Utility schema rollout
description: Preserve financial and user records when development schema drift causes destructive migration proposals.
---

When adding utility-order columns, never accept a schema-push prompt that would truncate existing QTONE users merely to resolve an unrelated username uniqueness mismatch.

**Why:** the current development database contains existing user rows and has schema drift unrelated to additive utility-payment support fields.

**How to apply:** inspect the exact schema diff first; stop if the proposed rollout is destructive, preserve user rows, and apply only the explicitly approved additive change through a safe development-side migration path. Do not copy this workaround into production.

Keep persistent financial objects in the schema source of truth, rather than relying on runtime creation. A production-only object missing from development is not evidence that it should be deleted or repurposed.

**Why:** Runtime-only receipt allocation objects were present in production but absent from development. The Publish rename choice incorrectly paired an existing financial table with an unrelated new settings table, producing destructive and invalid SQL.

**How to apply:** Compare both environments read-only before resolving rename prompts. Restore legitimate missing structures additively in development and declare them in the schema, then recompute the Publish diff. Existing receipts and numbering sequences must be preserved; never truncate them to introduce an unrelated feature.
