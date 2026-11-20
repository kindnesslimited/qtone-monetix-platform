---
name: Scorebat paid football
description: User-confirmed football provider and paid-playback permission, distinct from guaranteed fixture coverage.
---

The user states that they pay for Scorebat and explicitly confirmed “Paid playback permitted” when asked whether their Scorebat agreement permits paid live playback.

**Why:** The user wants official football streams and Premier League content in QTONE using their existing Scorebat subscription. API-Football is a separate results source, not a replacement video provider.

**How to apply:** Continue with the official Scorebat integration and existing platform access rules. Treat paid-playback permission as the user's confirmation, not an independent licence audit or a guarantee that every Premier League fixture or territory is covered. Verify actual supplied streams before promising a particular match for sale.

## Country-qualified league identities

Do not identify England's Premier League from the words “Premier League” alone.

**Why:** Scorebat supplies similarly named leagues from several countries; an unqualified match can falsely label Singapore or Kazakhstan fixtures as English matches.

**How to apply:** Use the provider's country-qualified competition identifier or name when ranking, counting, or filtering the major European leagues.

## Football browsing scope

Keep live-stream and replay browsing focused on England's Premier League, Spain's La Liga, Germany's Bundesliga, Italy's Serie A, France's Ligue 1, and UEFA Champions League. Put Premier League first; retain worldwide country search for scores.

**Why:** The user wants a focused European video offering alongside broadly searchable country results.

**How to apply:** Do not substitute unrelated leagues when an official stream or replay is unavailable. State provider coverage limits clearly.

## Results subscription provider

The user chose the direct API-Sports endpoint `v3.football.api-sports.io`, replacing their earlier RapidAPI choice.

**Why:** The two services use different authentication, and purchasing credits does not by itself subscribe the selected RapidAPI application to API-Football.

**How to apply:** Use the direct API-Sports connection and request its dashboard key securely. Do not assume a RapidAPI key or subscription transfers to the direct service.
