-- +goose Up
-- +goose StatementBegin
DO $$
DECLARE
  owner uuid;
BEGIN
  FOR owner IN SELECT DISTINCT branch_id FROM tempo_credit_entries WHERE remaining > 0 ORDER BY branch_id LOOP
    PERFORM id FROM branches WHERE id = owner FOR UPDATE;
    INSERT INTO branch_deposit_accounts (branch_id) VALUES (owner) ON CONFLICT DO NOTHING;
    PERFORM branch_id FROM branch_deposit_accounts WHERE branch_id = owner FOR UPDATE;
    IF (SELECT balance FROM branch_deposit_accounts WHERE branch_id = owner) <>
       (SELECT COALESCE(sum(amount),0) FROM branch_deposit_transactions WHERE branch_id = owner) THEN
      RAISE EXCEPTION 'Saldo Deposit tidak cocok dengan jurnal pada cabang %', owner;
    END IF;

    WITH moved AS (
      INSERT INTO branch_deposit_transactions
       (branch_id,kind,amount,tempo_credit_entry_id,idempotency_key_hash,request_fingerprint,actor_kind,reason)
      SELECT branch_id,'tempo_credit',remaining,id,digest('tempo-credit-migration:' || id,'sha256'),
        digest(id::text || ':' || remaining::text,'sha256'),'system','Pemindahan sisa saldo Tempo ke Deposit'
      FROM tempo_credit_entries WHERE branch_id = owner AND remaining > 0
      ORDER BY created_at,id
      RETURNING amount
    )
    UPDATE branch_deposit_accounts SET
      balance = balance + (SELECT COALESCE(sum(amount),0) FROM moved),
      journal_version = journal_version + (SELECT count(*) FROM moved), updated_at = now()
    WHERE branch_id = owner;

    UPDATE tempo_credit_entries SET remaining = 0 WHERE branch_id = owner AND remaining > 0;
  END LOOP;
END $$;
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM branch_deposit_transactions WHERE tempo_credit_entry_id IS NOT NULL) THEN
    RAISE EXCEPTION 'Pemindahan saldo Tempo tercatat di jurnal Deposit';
  END IF;
END $$;
-- +goose StatementEnd
