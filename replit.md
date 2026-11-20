# Monetix

A public radio listening service and private administrator portal for managing radio station profiles and preparing broadcaster handoffs. The user named the system Monetix and supplied the Monetix and B&B KIGALI FM logos.

## Run & Operate

- `pnpm --filter @workspace/api-server run dev` — run the API server (port 5000)
- `pnpm --filter @workspace/radio-control run dev` — run the Radio Control web app
- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from the OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)
- Required environment: `DATABASE_URL`; Clerk-managed auth variables are provisioned by Replit.

## Stack

- pnpm workspaces, Node.js 24, TypeScript 5.9
- API: Express 5
- DB: PostgreSQL + Drizzle ORM
- Validation: Zod (`zod/v4`), `drizzle-zod`
- API codegen: Orval (from OpenAPI spec)
- Build: esbuild (CJS bundle)

## Where things live

- `artifacts/radio-control` — authenticated web portal and public landing page
- `artifacts/api-server/src/routes/radio.ts` — authenticated station and server-reference API
- `lib/db/src/schema/radio.ts` — PostgreSQL schema for stations and per-user server reference
- `lib/api-spec/openapi.yaml` — source of truth for the radio API contract

## Architecture decisions

- Management endpoints require a Clerk-verified email in the owner-configured `MONETIX_ADMIN_EMAILS` environment allowlist. Never grant administration to the first visitor or all Google users. Fail closed when access cannot be verified.
- Station and server-reference data is scoped to the signed-in administrator's Clerk user ID.
- Broadcaster source passwords are stored as one-way hashes and shown only at creation or rotation.
- The portal's station-profile credentials and server-reference fields do not provision the external audio server.
- B&B KIGALI FM (89.7 FM) is the first public station. Its origin runs on a separate Italian Icecast VPS. The public API reports real source status and relays this single fixed MP3 origin through the website's secure connection to avoid browser mixed-content blocking.
- EFM Tanzania shares that Italian VPS as a second, isolated stream on `/efm.mp3`; its SHOUTcast DSP base port is 8002 (the paired source socket is 8003). Icecast is configured for two simultaneous sources total, enough for B&B and EFM but not additional stations.
- Public station identity and publishing visibility persist separately from private customer profiles. Disabling publication stops active public relays, but does not shut down the studio or Icecast.
- The HTTPS relay transports listener audio through the API server, consuming its bandwidth and concurrent connections; it is not a replacement for dedicated TLS streaming delivery at scale.

## Product

Visitors listen without signing in. Administrators can edit the published station's identity and visibility, and create/search private station profiles, copy setup details, edit/disable profiles, and rotate source passwords. Profile password changes must also be applied manually on the external streaming server and broadcaster; Monetix does not sync them remotely.

## User preferences

The station-management portal is the requested app; keep the live audio server separate from Replit.
- The user requires “Italian hosting” for the radio server. Do not substitute a non-Italian hosting option without asking; clarify company location versus physical server location if needed.

## Requested marketplace expansion — not yet implemented

- The October 2026 handover requests extending this existing portal, not rebuilding it. Preserve the B&B KIGALI FM studio feed and Italian Icecast installation.
- Required roles are platform administrator, approved radio owner, explicitly permissioned station staff, and listener. Keep each owner's stations, customers and finances isolated.
- The user confirmed €1 for 30 days of listening access to one radio station and explicitly chose to deduct provider fees first, then split the remainder 70% to the radio owner and 30% to Monetix. This supersedes the handover's unapproved gross-split illustration. Treat this as a one-time timed pass: automatic recurring charges were not authorised. Confirm tax/refund responsibilities before enabling live charges.
- The user said launch countries and currencies depend on the country the radio belongs to. Do not assume all stations use Rwanda or Tanzania payment methods, or silently convert the €1 price into local currency without an agreed conversion policy.
- The user explicitly approved B&B KIGALI FM's local launch price: 1,000 RWF for 30 days of listening access to that station. Use this fixed approved RWF price, not an automatic conversion from €1. This price approval alone does not authorise enabling charges before the remaining launch safeguards are complete.
- The user stated the BeSoft merchant provider fee is 0%. At that rate, a 1,000 RWF purchase allocates 700 RWF to B&B KIGALI FM and 300 RWF to Monetix. This is user-reported, not yet provider-verified; confirm that the live merchant fee configuration agrees before submitting charges or claiming settlement.
- The user explicitly approved using the same payout wallet for both B&B KIGALI FM's owner share and Monetix's share. Treat this as intentional for B&B, not a duplicate-recipient input error; retain separate 700 RWF / 300 RWF allocations. This destination choice is not verification of wallet ownership, provider eligibility or actual settlement, and must not become the default for other radio owners.
- Owner allocation is not owner settlement. Verify payout destinations and actual provider settlement references; keep unpaid, failed, reversed and pending outcomes explicit.
- Paid listening must eventually protect the gateway, original Icecast listener ports, old stream links and embeds, with expiry and concurrent-session enforcement. Do not charge for listening while any bypass remains open. Do not interrupt the current free B&B broadcast during development.
- Reuse only authorised EFM integration knowledge and securely supplied credentials. Never change EFM's deployment, database, payment routing, customers or credentials. Its pricing and free-access rules do not apply here.
- Supplied handover documents specify BeSoft mobile-money debit/multiple-credit routing, Stripe hosted card checkout with verified marketplace payout capabilities, and FastHub for Tanzanian SMS with sender `SpeedApp`. Do not invent API hosts, assume payout corridors, or substitute non-Tanzanian SMS providers as Tanzania fallbacks.
- Request missing credentials through the destination project's Secrets flow, never chat. No live debits, payouts or paid test messages without explicit approval of the amount and recipient.

## Gotchas

- A generated username/password is not automatically registered with the external server, so it is not usable until the operator configures it there.
- A saved host, port, or player URL is not proof that the external server is online or that a stream URL is valid.
- A rotated password only changes the portal's stored hash; it does not revoke or replace the password on the external server.

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details
