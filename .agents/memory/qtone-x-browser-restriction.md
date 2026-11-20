---
name: QTONE X remote browsing restriction
description: Distinguish provider-specific X access refusals from current self-hosted browsing
---

X previously returned HTTP 403 through Browserless while Google loaded. The self-hosted Chromium engine later received HTTP 200 from X. Do not carry the earlier provider-specific refusal forward as a permanent X restriction.

**Why:** Access decisions can depend on the website and hosting environment. Neither an earlier refusal nor a successful home-page response proves that every profile, post or login flow is available.

**How to apply:** Check the actual response through the current engine before declaring a site blocked. Show genuine refusals clearly. Do not evade them through IP rotation, identity spoofing or bypassing site protections.
