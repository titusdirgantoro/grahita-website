-- +goose Up
ALTER TYPE branch_deposit_transaction_kind ADD VALUE IF NOT EXISTS 'tempo_credit';
ALTER TYPE branch_deposit_transaction_kind ADD VALUE IF NOT EXISTS 'tempo_payment_debit';
ALTER TYPE branch_deposit_transaction_kind ADD VALUE IF NOT EXISTS 'tempo_payment_release';

-- +goose Down
-- PostgreSQL enum values are retained for journal compatibility.
SELECT 1;
