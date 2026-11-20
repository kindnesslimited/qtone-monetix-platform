---
name: B&B radio access
description: B&B subscribers may listen through B&B's authenticated website without a second Monetix payment.
---

B&B customers logged into B&B's own subscription system must be able to listen on its website without an additional Monetix payment. The user clarified that only bbkigali.com is used; web.bbkigali.com does not need integration testing. Another agent or developer manages their backend. Monetix's own paid-pass and station-code paths remain protected. Never expose the upstream stream URL.

**Why:** The user clarified that B&B has its own subscription system and needs authenticated website listening, not unrestricted public website access.

**How to apply:** Integrate B&B's server-side login/subscription validation with the protected radio relay. Origin or Referer alone is not authentication. A copied public link must not grant access without authorization. Do not claim the website integration works until B&B's backend has been connected and tested.

Treat B&B as an existing integration when diagnosing a new outage: the user says the embed connection was already set up and previously worked.

**Why:** The user corrected an assumption that the website needed a new backend integration.

**How to apply:** Inspect our recent stream and access changes before requesting the external backend again. An anonymous 401 is expected and does not establish whether authenticated B&B subscribers can listen.
