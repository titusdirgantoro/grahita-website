-- +goose Up
CREATE TABLE transfer_history_corrections (
    payment_proof_id uuid PRIMARY KEY REFERENCES payment_proofs(id) ON DELETE CASCADE,
    transfer_date    date,
    amount           bigint CHECK (amount BETWEEN 1 AND 999999999999999),
    revision         integer NOT NULL CHECK (revision > 0),
    CHECK (transfer_date IS NOT NULL OR amount IS NOT NULL)
);

-- +goose Down
-- +goose StatementBegin
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM transfer_history_corrections) THEN
        RAISE EXCEPTION 'Tidak dapat membatalkan migrasi setelah koreksi transfer dicatat';
    END IF;
END $$;
-- +goose StatementEnd
DROP TABLE transfer_history_corrections;
