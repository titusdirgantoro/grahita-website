-- +goose Up
-- Preserve imported operational data and its provenance when a former admin
-- account is removed. Historical audit_logs retain the original actor identity.
-- New imports still receive the authenticated actor ID from the service.
ALTER TABLE master_import_attempts ALTER COLUMN actor_id DROP NOT NULL;
ALTER TABLE master_import_apply_runs ALTER COLUMN actor_id DROP NOT NULL;

-- +goose Down
-- Deliberately refuses rollback while deleted-author history exists; do not
-- fabricate an author or discard import history to restore NOT NULL.
ALTER TABLE master_import_attempts ALTER COLUMN actor_id SET NOT NULL;
ALTER TABLE master_import_apply_runs ALTER COLUMN actor_id SET NOT NULL;
