-- +goose Up
-- +goose StatementBegin
CREATE FUNCTION revoke_reset_on_credential_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    UPDATE password_reset_tokens
       SET revoked_at = now()
     WHERE actor_kind = TG_ARGV[0]::actor_kind
       AND user_id = NEW.id
       AND used_at IS NULL
       AND revoked_at IS NULL;
    RETURN NEW;
END;
$$;
-- +goose StatementEnd

CREATE TRIGGER admin_credential_reset_revocation
AFTER UPDATE OF password_hash, email ON admin_users
FOR EACH ROW
WHEN (OLD.password_hash IS DISTINCT FROM NEW.password_hash OR OLD.email IS DISTINCT FROM NEW.email)
EXECUTE FUNCTION revoke_reset_on_credential_change('admin');

CREATE TRIGGER branch_credential_reset_revocation
AFTER UPDATE OF password_hash, email ON branch_users
FOR EACH ROW
WHEN (OLD.password_hash IS DISTINCT FROM NEW.password_hash OR OLD.email IS DISTINCT FROM NEW.email)
EXECUTE FUNCTION revoke_reset_on_credential_change('branch');

-- +goose Down
DROP TRIGGER branch_credential_reset_revocation ON branch_users;
DROP TRIGGER admin_credential_reset_revocation ON admin_users;
DROP FUNCTION revoke_reset_on_credential_change();
