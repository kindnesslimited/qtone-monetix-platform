---
name: QTONE website embedding
description: Rules for showing creator-owned websites inside QTONE without bypassing website security headers.
---

Website profile links may render in a sandboxed in-app iframe only when the destination permits framing. Do not proxy a site or strip its `X-Frame-Options`/CSP headers to force it into QTONE. Keep a direct-open fallback for sites that still block framing. For QTONE production, the site owner must remove conflicting `X-Frame-Options` and allow `https://qtone.info` and `https://www.qtone.info` with its `Content-Security-Policy` `frame-ancestors` directive.

**Why:** B&B's live site returns `X-Frame-Options: SAMEORIGIN`, which browsers enforce and QTONE cannot override. Bypassing that protection would be unsafe and would misrepresent a blocked embed as working.

**How to apply:** Use the iframe only for the creator's Website link, require a public HTTPS hostname, keep social-platform flows separate, and verify the destination response headers before claiming the embedded view works.
