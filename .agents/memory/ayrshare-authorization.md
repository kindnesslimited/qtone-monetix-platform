---
name: Ayrshare authorization
description: User-approved provider route, profile costs, and safe activation boundaries.
---

Use the direct Ayrshare API for creator-authorized social connections and supported publishing. The user approved per-creator profile costs on the existing account.

**Why:** The user selected direct Ayrshare, supplied its key through Secrets, and explicitly answered “Yes, approve profile costs.”

**How to apply:** Create an isolated profile only when that creator chooses to connect. Do not bulk-provision unused accounts or activate unrelated plan upgrades. Never use the operator's primary social account for creators. Publishing is an external action: require the creator to select destinations and explicitly confirm. Keep native originals and existing imports separate.

Ambiguous provider responses must not trigger automatic profile creation or publication retries.

**Why:** A timeout can occur after a billed profile or public post was created. Blind retries can create duplicate charges or duplicate public posts.

**How to apply:** Preserve a durable reservation before the external action and require reconciliation after an uncertain result; do not report an accepted request as confirmed platform publication.
