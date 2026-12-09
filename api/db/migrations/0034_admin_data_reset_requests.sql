-- +goose Up
CREATE TABLE admin_data_reset_requests (
    id uuid PRIMARY KEY DEFAULT uuidv7(),
    admin_id uuid NOT NULL UNIQUE REFERENCES admin_users(id) ON DELETE CASCADE,
    session_id uuid NOT NULL,
    recipient_email text NOT NULL,
    scope text NOT NULL CHECK (scope IN ('transactions', 'master', 'all')),
    code_hash bytea NOT NULL CHECK (octet_length(code_hash) = 32),
    attempts smallint NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
    created_at timestamptz NOT NULL,
    expires_at timestamptz NOT NULL CHECK (expires_at > created_at),
    sent_at timestamptz,
    completed_at timestamptz
);

-- +goose Down
DROP TABLE admin_data_reset_requests;
