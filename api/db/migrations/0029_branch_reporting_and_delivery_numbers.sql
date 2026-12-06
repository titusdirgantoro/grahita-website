-- +goose Up
ALTER TABLE report_jobs
    ADD COLUMN request_branch_id uuid REFERENCES branches(id) ON DELETE CASCADE,
    ADD CONSTRAINT report_job_single_request_scope
        CHECK (request_branch_id IS NULL OR diminta_oleh IS NULL);

CREATE TABLE delivery_note_counters (
    month date PRIMARY KEY CHECK (extract(day FROM month) = 1),
    last_number bigint NOT NULL CHECK (last_number BETWEEN 1 AND 999)
);

CREATE TABLE delivery_note_numbers (
    order_id uuid PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,
    number text NOT NULL UNIQUE,
    recipient text NOT NULL
);

ALTER TABLE documents ADD COLUMN delivery_number text;

-- +goose Down
-- +goose StatementBegin
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM delivery_note_numbers)
       OR EXISTS (SELECT 1 FROM report_jobs WHERE request_branch_id IS NOT NULL) THEN
        RAISE EXCEPTION 'Nomor Surat Jalan atau ekspor Cabang sudah digunakan';
    END IF;
END $$;
-- +goose StatementEnd
ALTER TABLE documents DROP COLUMN delivery_number;
DROP TABLE delivery_note_numbers;
DROP TABLE delivery_note_counters;
ALTER TABLE report_jobs
    DROP CONSTRAINT report_job_single_request_scope,
    DROP COLUMN request_branch_id;
