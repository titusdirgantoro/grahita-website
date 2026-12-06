-- +goose Up
-- migration-check: allow-constraint-replacement
-- Verify the transfer-only checks before extending them to Deposit repayments.
ALTER TABLE tempo_receipts
  ADD CONSTRAINT __c1_expected_tempo_receipts_declared_amount_check CHECK (declared_amount > 0) NOT VALID,
  ADD CONSTRAINT __c1_expected_tempo_receipt_verified CHECK ((
    (status = 'verified' AND verified_amount IS NOT NULL AND verified_by IS NOT NULL AND verified_at IS NOT NULL)
    OR (status <> 'verified' AND verified_amount IS NULL AND verified_by IS NULL AND verified_at IS NULL)
  ) IS TRUE) NOT VALID;

ALTER TABLE branch_deposit_transactions
  ADD CONSTRAINT __c1_expected_branch_deposit_transaction_sign CHECK ((
    (kind IN ('topup_credit','overpay_credit','allocation_reversal_credit') AND amount > 0)
    OR (kind IN ('order_allocation_debit','topup_reversal_debit','overpay_reversal_debit') AND amount < 0)
  ) IS TRUE) NOT VALID,
  ADD CONSTRAINT __c1_expected_branch_deposit_transaction_order_fields CHECK ((
    (kind IN ('order_allocation_debit','allocation_reversal_credit','overpay_credit','overpay_reversal_debit')
      AND order_id IS NOT NULL AND order_version IS NOT NULL)
    OR (kind IN ('topup_credit','topup_reversal_debit') AND order_id IS NULL AND order_version IS NULL)
  ) IS TRUE) NOT VALID;

-- +goose StatementBegin
DO $$
DECLARE
  prior record;
  actual_expr text;
  expected_expr text;
BEGIN
  FOR prior IN
    SELECT * FROM (VALUES
      ('tempo_receipts'::regclass, 'tempo_receipts_declared_amount_check'),
      ('tempo_receipts'::regclass, 'tempo_receipt_verified'),
      ('branch_deposit_transactions'::regclass, 'branch_deposit_transaction_sign'),
      ('branch_deposit_transactions'::regclass, 'branch_deposit_transaction_order_fields')
    ) AS checks(table_id, constraint_name)
  LOOP
    SELECT pg_get_expr(conbin, conrelid, false) INTO actual_expr
    FROM pg_constraint WHERE conrelid = prior.table_id AND conname = prior.constraint_name;
    SELECT pg_get_expr(conbin, conrelid, false) INTO STRICT expected_expr
    FROM pg_constraint WHERE conrelid = prior.table_id AND conname = '__c1_expected_' || prior.constraint_name;
    IF actual_expr IS DISTINCT FROM expected_expr THEN
      RAISE EXCEPTION 'Constraint % pada % berbeda dari skema yang diharapkan', prior.constraint_name, prior.table_id;
    END IF;
  END LOOP;
END $$;
-- +goose StatementEnd

ALTER TABLE tempo_receipts
  DROP CONSTRAINT __c1_expected_tempo_receipts_declared_amount_check,
  DROP CONSTRAINT __c1_expected_tempo_receipt_verified;
ALTER TABLE branch_deposit_transactions
  DROP CONSTRAINT __c1_expected_branch_deposit_transaction_sign,
  DROP CONSTRAINT __c1_expected_branch_deposit_transaction_order_fields;

ALTER TABLE tempo_receipts
  ALTER COLUMN payment_proof_id DROP NOT NULL,
  ALTER COLUMN bank_account_id DROP NOT NULL,
  DROP CONSTRAINT tempo_receipts_declared_amount_check,
  DROP CONSTRAINT tempo_receipt_verified,
  ADD COLUMN deposit_amount bigint NOT NULL DEFAULT 0 CHECK (deposit_amount >= 0),
  ADD COLUMN deposit_applied bigint NOT NULL DEFAULT 0 CHECK (deposit_applied BETWEEN 0 AND deposit_amount),
  ADD COLUMN request_key text CHECK (length(request_key) BETWEEN 1 AND 128),
  ADD CONSTRAINT tempo_receipt_payment_source CHECK ((
    (declared_amount > 0 AND payment_proof_id IS NOT NULL AND bank_account_id IS NOT NULL)
    OR (declared_amount = 0 AND deposit_amount > 0 AND payment_proof_id IS NULL AND bank_account_id IS NULL AND status = 'verified')
  ) IS TRUE),
  ADD CONSTRAINT tempo_receipt_verified CHECK ((
    (status = 'verified' AND verified_at IS NOT NULL AND (
      (declared_amount > 0 AND verified_amount IS NOT NULL AND verified_by IS NOT NULL)
      OR (declared_amount = 0 AND verified_amount IS NULL AND verified_by IS NULL AND deposit_applied = deposit_amount)
    )) OR (status <> 'verified' AND verified_amount IS NULL AND verified_by IS NULL AND verified_at IS NULL AND deposit_applied = 0)
  ) IS TRUE);

CREATE UNIQUE INDEX tempo_receipt_request_once ON tempo_receipts (branch_id, request_key)
  WHERE request_key IS NOT NULL;

ALTER TABLE tempo_allocations ADD COLUMN deposit_amount bigint NOT NULL DEFAULT 0 CHECK (deposit_amount BETWEEN 0 AND amount);

ALTER TABLE branch_deposit_transactions
  ADD COLUMN tempo_receipt_id uuid REFERENCES tempo_receipts(id) ON DELETE RESTRICT,
  ADD COLUMN tempo_credit_entry_id uuid REFERENCES tempo_credit_entries(id) ON DELETE RESTRICT,
  ADD COLUMN tempo_revision_id uuid REFERENCES invoice_revisions(id) ON DELETE RESTRICT,
  DROP CONSTRAINT branch_deposit_transaction_sign,
  DROP CONSTRAINT branch_deposit_transaction_order_fields,
  ADD CONSTRAINT branch_deposit_transaction_sign CHECK ((
    (kind IN ('topup_credit','overpay_credit','allocation_reversal_credit','tempo_credit','tempo_payment_release') AND amount > 0)
    OR (kind IN ('order_allocation_debit','topup_reversal_debit','overpay_reversal_debit','tempo_payment_debit') AND amount < 0)
  ) IS TRUE),
  ADD CONSTRAINT branch_deposit_transaction_order_fields CHECK ((
    (kind IN ('order_allocation_debit','allocation_reversal_credit','overpay_credit','overpay_reversal_debit')
      AND order_id IS NOT NULL AND order_version IS NOT NULL)
    OR (kind IN ('topup_credit','topup_reversal_debit','tempo_credit','tempo_payment_debit','tempo_payment_release')
      AND order_id IS NULL AND order_version IS NULL)
  ) IS TRUE),
  ADD CONSTRAINT branch_deposit_tempo_source CHECK ((
    (kind = 'tempo_credit' AND num_nonnulls(tempo_receipt_id, tempo_credit_entry_id, tempo_revision_id) = 1)
    OR (kind IN ('tempo_payment_debit','tempo_payment_release') AND tempo_receipt_id IS NOT NULL
      AND tempo_credit_entry_id IS NULL AND tempo_revision_id IS NULL)
    OR (kind NOT IN ('tempo_credit','tempo_payment_debit','tempo_payment_release')
      AND num_nonnulls(tempo_receipt_id, tempo_credit_entry_id, tempo_revision_id) = 0)
  ) IS TRUE);

CREATE UNIQUE INDEX branch_deposit_tempo_receipt_once ON branch_deposit_transactions (tempo_receipt_id, kind)
  WHERE tempo_receipt_id IS NOT NULL;
CREATE UNIQUE INDEX branch_deposit_tempo_credit_once ON branch_deposit_transactions (tempo_credit_entry_id)
  WHERE tempo_credit_entry_id IS NOT NULL;
CREATE UNIQUE INDEX branch_deposit_tempo_revision_once ON branch_deposit_transactions (tempo_revision_id)
  WHERE tempo_revision_id IS NOT NULL;

-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM branch_deposit_transactions WHERE kind IN ('tempo_credit','tempo_payment_debit','tempo_payment_release')) THEN
    RAISE EXCEPTION 'Jurnal Deposit untuk pelunasan Tempo sudah dipakai';
  END IF;
END $$;
-- +goose StatementEnd
DROP INDEX branch_deposit_tempo_receipt_once, branch_deposit_tempo_credit_once, branch_deposit_tempo_revision_once;
ALTER TABLE branch_deposit_transactions
  DROP CONSTRAINT branch_deposit_tempo_source,
  DROP COLUMN tempo_receipt_id, DROP COLUMN tempo_credit_entry_id, DROP COLUMN tempo_revision_id,
  DROP CONSTRAINT branch_deposit_transaction_sign,
  DROP CONSTRAINT branch_deposit_transaction_order_fields,
  ADD CONSTRAINT branch_deposit_transaction_sign CHECK ((
    (kind IN ('topup_credit','overpay_credit','allocation_reversal_credit') AND amount > 0)
    OR (kind IN ('order_allocation_debit','topup_reversal_debit','overpay_reversal_debit') AND amount < 0)
  ) IS TRUE),
  ADD CONSTRAINT branch_deposit_transaction_order_fields CHECK ((
    (kind IN ('order_allocation_debit','allocation_reversal_credit','overpay_credit','overpay_reversal_debit')
      AND order_id IS NOT NULL AND order_version IS NOT NULL)
    OR (kind IN ('topup_credit','topup_reversal_debit') AND order_id IS NULL AND order_version IS NULL)
  ) IS TRUE);
ALTER TABLE tempo_allocations DROP COLUMN deposit_amount;
ALTER TABLE tempo_receipts
  DROP CONSTRAINT tempo_receipt_payment_source, DROP CONSTRAINT tempo_receipt_verified,
  DROP COLUMN deposit_applied, DROP COLUMN deposit_amount, DROP COLUMN request_key,
  ALTER COLUMN payment_proof_id SET NOT NULL, ALTER COLUMN bank_account_id SET NOT NULL,
  ADD CHECK (declared_amount > 0),
  ADD CONSTRAINT tempo_receipt_verified CHECK ((
    (status = 'verified' AND verified_amount IS NOT NULL AND verified_by IS NOT NULL AND verified_at IS NOT NULL)
    OR (status <> 'verified' AND verified_amount IS NULL AND verified_by IS NULL AND verified_at IS NULL)
  ) IS TRUE);
