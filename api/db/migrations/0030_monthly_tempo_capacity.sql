-- +goose Up
ALTER TABLE branches ADD COLUMN tempo_monthly_limit bigint NOT NULL DEFAULT 0
    CHECK (tempo_monthly_limit BETWEEN 0 AND 999999999999999);
ALTER TABLE orders
    ADD COLUMN tempo_initial_paid bigint NOT NULL DEFAULT 0 CHECK (tempo_initial_paid >= 0),
    ADD COLUMN tempo_period_date date;

CREATE TABLE tempo_conversion_payments (
    proof_id uuid PRIMARY KEY REFERENCES payment_proofs(id) ON DELETE RESTRICT,
    order_id uuid NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
    branch_id uuid NOT NULL REFERENCES branches(id) ON DELETE RESTRICT,
    proof_hash bytea NOT NULL,
    bank_account_id uuid NOT NULL REFERENCES bank_accounts(id) ON DELETE RESTRICT,
    account_owner text NOT NULL,
    verified_amount bigint NOT NULL CHECK (verified_amount > 0),
    UNIQUE (branch_id, proof_hash)
);

-- +goose Down
-- +goose StatementBegin
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM orders WHERE tempo_initial_paid > 0 OR tempo_period_date IS NOT NULL)
       OR EXISTS (SELECT 1 FROM branches WHERE tempo_monthly_limit > 0) THEN
        RAISE EXCEPTION 'Aturan dan pembayaran Tempo baru sudah digunakan';
    END IF;
END $$;
-- +goose StatementEnd
DROP TABLE tempo_conversion_payments;
ALTER TABLE orders DROP COLUMN tempo_initial_paid, DROP COLUMN tempo_period_date;
ALTER TABLE branches DROP COLUMN tempo_monthly_limit;
