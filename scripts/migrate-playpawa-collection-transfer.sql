-- Additive migration; no existing financial records or status values are changed.
ALTER TABLE qtone_utility_orders
  ADD COLUMN IF NOT EXISTS playpawa_evidence_cipher text;
