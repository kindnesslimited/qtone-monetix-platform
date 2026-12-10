# Monetix USSD and WhatsApp utilities

USSD and WhatsApp use the existing Monetix utility catalogue, quote validation, Mobile Money collection, order status checks, and eFashe delivery. They do not create a second payment or fulfilment system. The assistant is scripted; no AI service or AI credits are used.

## Motari *797#

The callback route is `GET /api/motopay/ussd/handler`. `POST /api/ussd/sessions` accepts the same JSON fields for gateways configured for POST:

- `Country`
- `input`
- `language`
- `msisdn`
- `networkCode`
- `newRequest`
- `sessionId`

Interactive replies retain the documented `{"action":"FC","message":"..."}` shape. Motari's confirmed action codes are `FC` to continue and `FB` to end a session. `MOTARI_USSD_END_ACTION=FB` is configured for terminal responses. The endpoint requires `Authorization: Bearer <shared-secret>`. Configure a 32-character-or-longer `MOTARI_USSD_SHARED_SECRET` in Replit Secrets and configure the same value as the Motari callback authorization header. Do not put the value in a URL or source file.

The shared callback secret is configured in Replit Secrets. The existing Motari service and callback are not changed by this application code; its administrator must point the private gateway at the published HTTPS route and send the matching Bearer authorization header.

## WhatsApp Business

The existing verified webhook remains at `POST /api/monetix/whatsapp/webhook`. It verifies Meta's app signature, queues message IDs only once, encrypts message and response content at rest, and sends a concise scripted response through the existing Monetix WhatsApp sender. Customers can browse services, validate an account, select a quoted amount, explicitly confirm Mobile Money, and check `STATUS`. Human-help messages create an admin-visible support ticket.

The Monetix admin payment report now includes channel readiness, daily/weekly/monthly session totals, masked customer details, outcome and billing status, event history, and open support requests.

## Billing and privacy

One USSD session is recorded per Motari session ID. A 10 RWF billable-session ledger entry is created once only after the existing utility order is confirmed delivered. Failed, cancelled, and timed-out sessions remain nonbillable. This ledger is not an additional Mobile Money debit; any operator charge must be handled by the USSD gateway's agreed billing arrangement.

Customer phone, account and conversation details are encrypted at rest where retained. Reports show masked phone numbers; administrators can search an exact phone number without the report exposing the full number. Session activity stores action labels rather than raw account inputs.

## Activation checks

1. Configure the callback secret in Replit Secrets and Motari's callback header.
2. Set Motari to use `FC` for continuing and `FB` for ending sessions.
3. Point Motari to the published HTTPS callback route without changing the currently running gateway first.
4. In staging, verify a menu, quote, declined payment, approved payment, failed payment, delivered utility, duplicate callback, timeout, and status check.
5. Confirm WhatsApp webhook verification and sender delivery in Meta before accepting customer traffic.

Automated tests exercise success and failure paths with a mocked utility API, plus duplicate session/message IDs and timeout handling. They do not debit a real customer or call the live eFashe, Motari, or Mobile Money providers.
