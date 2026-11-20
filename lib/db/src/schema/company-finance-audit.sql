-- Audit protection definition for database administration.
-- Not executed by application startup, requests, or deployment build commands.
CREATE OR REPLACE FUNCTION reject_company_finance_audit_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Company financial audit records are append-only';
END $$;

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgname = 'company_finance_audit_immutable'
      AND tgrelid = 'company_finance_audit'::regclass
  ) THEN
    CREATE TRIGGER company_finance_audit_immutable
    BEFORE UPDATE OR DELETE OR TRUNCATE ON company_finance_audit
    FOR EACH STATEMENT EXECUTE FUNCTION reject_company_finance_audit_mutation();
  END IF;
END $$;
