---
name: SHOUTcast DSP compatibility
description: External encoder settings for Icecast's SHOUTcast-compatible socket.
---

SHOUTcast Source DSP should use the listener/base port and explicit v1.x mode when connecting to Icecast's SHOUTcast compatibility configuration. Leave DJ/User ID blank for a plain source password.

**Why:** Icecast exposes the legacy source socket at base port plus one, while the DSP's port setting is the base port. Giving the DSP the raw source port causes the wrong connection target. A DJ ID in v1 mode can also cause the DSP to format the password as login:password, which does not match a plain Icecast source password.

**How to apply:** Distinguish the encoder's port-setting convention from the actual network socket. Do not assume every encoder takes the same port. Stream ID is disabled in DSP v1.x mode. See the Source DSP plug-in configuration documentation before changing settings for another client.
