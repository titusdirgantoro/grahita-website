-- +goose Up
ALTER TYPE email_kind ADD VALUE IF NOT EXISTS 'hasil_resmi';
ALTER TYPE email_kind ADD VALUE IF NOT EXISTS 'hasil_reminder';

-- +goose Down
SELECT 1;
