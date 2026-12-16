package push

import (
	"context"
	"crypto/ecdh"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	webpush "github.com/SherClockHolmes/webpush-go"
	"github.com/jackc/pgx/v5"

	"github.com/grahita/portal/api/internal/auth"
	"github.com/grahita/portal/api/internal/platform/database"
)

var (
	ErrInvalid  = errors.New("langganan notifikasi tidak valid")
	ErrDisabled = errors.New("notifikasi perangkat belum dikonfigurasi")
)

type Service struct {
	pool                     *database.Pool
	public, private, contact string
	client                   *http.Client
}

func New(pool *database.Pool, public, private, contact string) *Service {
	transport := http.DefaultTransport.(*http.Transport).Clone()
	transport.Proxy = nil
	return &Service{pool: pool, public: public, private: private, contact: contact, client: &http.Client{
		Transport: transport, Timeout: 10 * time.Second,
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}}
}

func (s *Service) PublicKey() string {
	if s.private == "" || s.contact == "" {
		return ""
	}
	return s.public
}

func allowedEndpoint(raw string) bool {
	u, err := url.Parse(raw)
	if err != nil || len(raw) > 2048 || u.Scheme != "https" || u.User != nil ||
		u.Port() != "" || u.Fragment != "" || len(u.Path) < 2 {
		return false
	}
	host := u.Hostname()
	return host == "fcm.googleapis.com" || host == "updates.push.services.mozilla.com" ||
		host == "web.push.apple.com" || strings.HasSuffix(host, ".push.apple.com") ||
		strings.HasSuffix(host, ".notify.windows.com")
}

func (s *Service) Subscribe(ctx context.Context, actor auth.Actor, input webpush.Subscription) error {
	if s.PublicKey() == "" {
		return ErrDisabled
	}
	secret, err := base64.RawURLEncoding.DecodeString(input.Keys.Auth)
	if err != nil || len(secret) != 16 || !allowedEndpoint(input.Endpoint) || actor.SessionID == "" {
		return ErrInvalid
	}
	key, err := base64.RawURLEncoding.DecodeString(input.Keys.P256dh)
	if err != nil {
		return ErrInvalid
	}
	if _, err := ecdh.P256().NewPublicKey(key); err != nil {
		return ErrInvalid
	}

	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, input.Endpoint); err != nil {
		return err
	}
	// The same installation can be signed in under a different account.
	// Delete old queued messages before reassigning it to the new session.
	_, err = tx.Exec(ctx, `DELETE FROM push_subscriptions WHERE endpoint=$1 AND session_id<>$2::uuid`, input.Endpoint, actor.SessionID)
	if err != nil {
		return err
	}
	_, err = tx.Exec(ctx, `INSERT INTO push_subscriptions (endpoint, session_id, auth_key, public_key)
		VALUES ($1,$2::uuid,$3,$4)
		ON CONFLICT (endpoint) DO UPDATE SET auth_key=EXCLUDED.auth_key, public_key=EXCLUDED.public_key
		WHERE push_subscriptions.session_id=EXCLUDED.session_id`, input.Endpoint, actor.SessionID, input.Keys.Auth, input.Keys.P256dh)
	if err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func (s *Service) Unsubscribe(ctx context.Context, actor auth.Actor, endpoint string) error {
	if actor.SessionID == "" {
		return ErrInvalid
	}
	_, err := s.pool.Exec(ctx, `DELETE FROM push_subscriptions WHERE endpoint=$1 AND session_id=$2::uuid`, endpoint, actor.SessionID)
	return err
}

type message struct {
	ID, SubscriptionID string               `json:"-"`
	Title              string               `json:"title"`
	Body               string               `json:"body"`
	Path               string               `json:"path"`
	Subscription       webpush.Subscription `json:"-"`
}

func (s *Service) Process(ctx context.Context) error {
	if s.PublicKey() == "" {
		return nil
	}
	_, err := s.pool.Exec(ctx, `DELETE FROM push_queue q WHERE created_at<now()-interval '1 day' OR attempts>=8 OR NOT EXISTS (
		SELECT 1 FROM push_subscriptions p JOIN sessions s ON s.id=p.session_id
		WHERE p.id=q.subscription_id AND s.revoked_at IS NULL AND s.expires_at>now())`)
	if err != nil {
		return err
	}
	rows, err := s.pool.Query(ctx, `
		WITH claim AS (
			SELECT q.id FROM push_queue q JOIN push_subscriptions p ON p.id=q.subscription_id
			JOIN sessions s ON s.id=p.session_id AND s.revoked_at IS NULL AND s.expires_at>now()
			WHERE q.next_try_at <= now() ORDER BY q.next_try_at, q.id LIMIT 10 FOR UPDATE OF q SKIP LOCKED
		)
		UPDATE push_queue q SET attempts=q.attempts+1, next_try_at=now()+interval '3 minutes'*(1<<q.attempts)
		FROM claim, push_subscriptions p WHERE q.id=claim.id AND p.id=q.subscription_id
		RETURNING q.id::text, p.id::text, q.title, q.body, q.path, p.endpoint, p.auth_key, p.public_key`)
	if err != nil {
		return err
	}
	messages, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (message, error) {
		var m message
		err := row.Scan(&m.ID, &m.SubscriptionID, &m.Title, &m.Body, &m.Path, &m.Subscription.Endpoint,
			&m.Subscription.Keys.Auth, &m.Subscription.Keys.P256dh)
		return m, err
	})
	if err != nil {
		return err
	}
	var failures []error
	for _, m := range messages {
		if err := s.send(ctx, m); err != nil {
			failures = append(failures, err)
		}
		if ctx.Err() != nil {
			break
		}
	}
	return errors.Join(failures...)
}

func (s *Service) send(ctx context.Context, m message) error {
	var active bool
	err := s.pool.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM push_subscriptions p
		JOIN sessions s ON s.id=p.session_id WHERE p.id=$1::uuid AND s.revoked_at IS NULL AND s.expires_at>now())`,
		m.SubscriptionID).Scan(&active)
	if err != nil || !active {
		return err
	}

	if !allowedEndpoint(m.Subscription.Endpoint) {
		_, err := s.pool.Exec(ctx, `DELETE FROM push_subscriptions WHERE id=$1::uuid`, m.SubscriptionID)
		return err
	}
	data, err := json.Marshal(m)
	if err != nil {
		return err
	}
	response, err := webpush.SendNotificationWithContext(ctx, data, &m.Subscription, &webpush.Options{
		HTTPClient: s.client, Subscriber: s.contact, TTL: 300, VAPIDPublicKey: s.public, VAPIDPrivateKey: s.private,
	})
	if err != nil {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		return errors.New("penerbit push tidak dapat dihubungi")
	}
	defer response.Body.Close()
	_, _ = io.Copy(io.Discard, io.LimitReader(response.Body, 4096))
	switch {
	case response.StatusCode == http.StatusNotFound, response.StatusCode == http.StatusGone:
		_, err = s.pool.Exec(ctx, `DELETE FROM push_subscriptions WHERE id=$1::uuid`, m.SubscriptionID)
	case response.StatusCode >= 200 && response.StatusCode < 300:
		_, err = s.pool.Exec(ctx, `DELETE FROM push_queue WHERE id=$1::uuid`, m.ID)
	default:
		err = fmt.Errorf("penerbit push merespons HTTP %d", response.StatusCode)
	}
	return err
}
