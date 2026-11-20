-- Additive schema only. Does not create cash-outs, rewards or payments.
BEGIN;
CREATE TABLE IF NOT EXISTS qtone_cashout_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  idempotency_key text NOT NULL UNIQUE,
  amount_minor bigint NOT NULL,
  status text NOT NULL,
  snapshot_ciphertext text NOT NULL,
  payer_last4 text NOT NULL,
  approved_by text NOT NULL,
  provider_transaction_id text,
  failure_code text,
  requested_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE qtone_creator_cashout_requests ADD COLUMN IF NOT EXISTS batch_id uuid REFERENCES qtone_cashout_batches(id);
ALTER TABLE qtone_creator_cashout_requests ADD COLUMN IF NOT EXISTS credit_transaction_id text;
CREATE INDEX IF NOT EXISTS qtone_cashout_requests_batch_idx ON qtone_creator_cashout_requests(batch_id);
COMMIT;
