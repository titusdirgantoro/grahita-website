-- +goose Up
CREATE TABLE push_subscriptions (
    id uuid PRIMARY KEY DEFAULT uuidv7(),
    endpoint text NOT NULL UNIQUE,
    session_id uuid NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    auth_key text NOT NULL,
    public_key text NOT NULL
);
CREATE INDEX push_subscriptions_session ON push_subscriptions (session_id);

CREATE TABLE push_queue (
    id uuid PRIMARY KEY DEFAULT uuidv7(),
    subscription_id uuid NOT NULL REFERENCES push_subscriptions(id) ON DELETE CASCADE,
    event_key text NOT NULL,
    title text NOT NULL,
    body text NOT NULL,
    path text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    next_try_at timestamptz NOT NULL DEFAULT now(),
    attempts int NOT NULL DEFAULT 0,
    UNIQUE (subscription_id, event_key)
);
CREATE INDEX push_queue_pending ON push_queue (next_try_at, id);

-- +goose StatementBegin
CREATE FUNCTION grahita_enqueue_push(target_branch uuid, notification_key text, notification_title text,
                                    notification_body text, notification_path text)
RETURNS void LANGUAGE sql AS $$
    INSERT INTO push_queue (subscription_id, event_key, title, body, path)
    SELECT p.id, notification_key, notification_title, notification_body, notification_path
    FROM push_subscriptions p
    JOIN sessions s ON s.id=p.session_id AND s.revoked_at IS NULL AND s.expires_at > now()
    WHERE (target_branch IS NULL AND s.actor_kind='admin' AND EXISTS (
             SELECT 1 FROM admin_users a WHERE a.id=s.user_id AND a.is_active
           )) OR (target_branch IS NOT NULL AND s.actor_kind='branch' AND s.branch_id=target_branch AND EXISTS (
             SELECT 1 FROM branch_users u JOIN branches b ON b.id=u.branch_id
             WHERE u.id=s.user_id AND u.branch_id=s.branch_id AND u.is_active AND b.is_active
           ))
    ON CONFLICT DO NOTHING
$$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE FUNCTION grahita_push_transaction_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.status IS NOT DISTINCT FROM OLD.status THEN
        RETURN NEW;
    END IF;
    IF TG_TABLE_NAME='orders' THEN
        IF OLD.status::text='draft' AND NEW.status::text IN ('submitted','done') THEN
            PERFORM grahita_enqueue_push(NULL, 'order:new:' || NEW.id,
                'Pesanan masuk', 'Pesanan cabang baru tersedia di portal admin.', '/pesanan');
        END IF;
        IF NEW.status::text IN ('done','approved_unpaid') THEN
            PERFORM grahita_enqueue_push(NEW.branch_id, 'order:verified:' || NEW.id || ':' || NEW.status::text,
                'Pesanan diverifikasi', 'Status pesanan Anda sudah diperbarui.', '/pesanan');
        END IF;
    ELSIF TG_TABLE_NAME='deposit_topups' AND NEW.status::text='verified' THEN
        PERFORM grahita_enqueue_push(NEW.branch_id, 'deposit:verified:' || NEW.id,
            'Top-up diverifikasi', 'Saldo deposit Anda sudah diperbarui.', '/deposit');
    ELSIF TG_TABLE_NAME='tempo_receipts' AND NEW.status::text='verified' THEN
        PERFORM grahita_enqueue_push(NEW.branch_id, 'tempo:verified:' || NEW.id,
            'Pembayaran tagihan diverifikasi', 'Pembayaran Anda sudah masuk ke Tagihan Tempo.', '/tagihan');
    ELSIF TG_TABLE_NAME='email_outbox' AND NEW.status::text='sent' THEN
        IF NEW.jenis='hasil_resmi' AND EXISTS (SELECT 1 FROM result_groups WHERE latest_email_id=NEW.id) THEN
            PERFORM grahita_enqueue_push(NULL, 'result:sent:' || NEW.id,
                'Hasil berhasil dikirim', 'Periksa status pengiriman di Upload Hasil.', '/hasil');
        END IF;
    END IF;
    RETURN NEW;
END;
$$;
-- +goose StatementEnd

CREATE TRIGGER orders_portal_push AFTER UPDATE OF status ON orders
    FOR EACH ROW EXECUTE FUNCTION grahita_push_transaction_change();
CREATE TRIGGER deposits_portal_push AFTER UPDATE OF status ON deposit_topups
    FOR EACH ROW EXECUTE FUNCTION grahita_push_transaction_change();
CREATE TRIGGER tempo_portal_push AFTER UPDATE OF status ON tempo_receipts
    FOR EACH ROW EXECUTE FUNCTION grahita_push_transaction_change();
CREATE TRIGGER email_portal_push AFTER UPDATE OF status ON email_outbox
    FOR EACH ROW EXECUTE FUNCTION grahita_push_transaction_change();

-- +goose Down
DROP TRIGGER email_portal_push ON email_outbox;
DROP TRIGGER tempo_portal_push ON tempo_receipts;
DROP TRIGGER deposits_portal_push ON deposit_topups;
DROP TRIGGER orders_portal_push ON orders;
DROP FUNCTION grahita_push_transaction_change();
DROP FUNCTION grahita_enqueue_push(uuid, text, text, text, text);
DROP TABLE push_queue, push_subscriptions;
