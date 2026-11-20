# Rwanda Mobile Money provider choice

QTONE utility checkout offers BeSoft Mobile Money and PlayPawa Mobile Money.
The selected provider is frozen on the order before making an external request.
A repeat submission returns the existing order; it never switches providers or
resubmits an uncertain payment.

## PlayPawa routing

POST https://payments.playpawa.com/api/v1.1/payments/collectionTransfers

## Rwanda creator cash-outs

Administrators choose PlayPawa or BeSoft before each new payout approval; BeSoft
is the default. The server freezes that choice and rejects reuse of an approval
key with a different provider. Never move an uncertain debit between providers.
Read the funding phone from the active
payment policy's **Creator Fund** account, not from the company commission account.
The administrator selects 1–20 requested cash-outs, reviews the exact total and
recipients, confirms the fund phone's last four digits, and deliberately sends
one debit prompt. A single cash-out uses the same batch pathway.

The full debit equals the sum of the individual creator credits. Each credit
is `typeId: 1` (revenue share), carries a unique frozen request message, and uses
that creator's verified Rwanda payout number. The funding phone owner approves
the actual Mobile Money prompt; a balance being available is not authorization.

Persist the provider and approved destinations in the encrypted batch snapshot
before submitting. Store numeric collection/transfer lookup IDs separately from
the MC/MT references. Poll the original records and verify payer, recipient,
amount, type and parent collection where available before marking each credit paid.
API acceptance and aggregate collection success alone do not settle creators.
Unknown responses, missing references, fees and failed individual credits remain
reserved for review, never automatically resubmitted.

A non-2xx response is also unresolved, even HTTP 406: a wallet debit may already
have occurred. Preserve the response body encrypted and extract any available
collection/transfer lookup references for read-only reconciliation. Never mark a
utility payment failed or invite another charge based solely on an HTTP error.

## Cancelling utility checkout

The signed-in owner can cancel an untouched quote using
`POST /api/qtone/utilities/orders/{orderId}/cancel`. The update is conditional on
the quote still being unsubmitted, with no provider reference, confirmed collection
or supplier execution. It races atomically against payment submission. A repeated
cancel of an already cancelled quote is safe.

After payment submission, no documented provider cancellation endpoint is
available. The UI tells customers to decline the Mobile Money prompt on their
phone, keeps the existing order tracked, and checks the original payment. It does
not claim to stop a submitted debit remotely or cancel paid fulfilment.

Existing snapshots without a provider are historical BeSoft batches. Their
reconciliation must continue through BeSoft; never reroute an uncertain old debit
to PlayPawa. No production database migration is required for the encrypted
snapshot's additional fields.

Uses the existing server-only PlayPawa API user and secret headers. Payload:

- `collection`: approved payer, full customer charge (including any RRA service
  charge), and a QTONE order reference as the customer-visible message.
- `transfers`: one full-amount business collection credit, `typeId: 1`, to the
  configured main collection number. This follows existing BeSoft routing.

The provider's example recipients and 2% cashback are not defaults. The user
confirmed that existing commission rules must remain unchanged. Company and
creator entitlements are still allocated by the existing approved policy after
confirmed supplier delivery. No immediate company commission or cashback
distributions are introduced by this provider option.

## Verification and recovery

Store numeric collection/transfer lookup IDs separately from MC/MT references.
GET `/collections/{id}` and `/transfers/{id}` use their numeric record IDs, as
required by the previously observed live API. Preserve all returned references.

Before vending, verify collection identity, amount and payer, then verify the
linked business credit's identity, amount, recipient and type. Acceptance, unnamed
numeric status codes and unknown status names are never proof of settlement.
Only explicit known success names allow delivery. If the provider supplies only
numeric final statuses, obtain its authoritative status-code mapping before
adding support; never guess.

Uncertain submissions remain on the original order. There is no automatic
resubmission, provider fallback or second debit. Missing IDs and failed or
mismatched credits require reconciliation, not another customer charge.
Admin utility reports include linked credit IDs, MT references and last checked
states. Evidence containing recipients is encrypted at rest.

## Database and release

Apply `scripts/migrate-playpawa-collection-transfer.sql` to the target database
before running this version of the API. This additive migration has been applied
to development. Publishing must also include the new nullable column in the
production schema. The ordinary Drizzle schema push includes it.

Existing PlayPawa collection-only orders have no combined evidence and retain
their existing reconciliation behavior. BeSoft orders remain unchanged.

No real debit is required or performed by the regression tests. A live acceptance
test requires separate approval of a real payer and amount. Verify the debit,
linked credit, eFashe delivery, access grant and receipt before claiming live
end-to-end payment success.
