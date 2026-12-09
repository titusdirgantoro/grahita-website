package postgres

import (
	"context"
	"crypto/sha256"
	"crypto/subtle"
	"errors"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	"github.com/grahita/portal/api/internal/audit"
	auditpg "github.com/grahita/portal/api/internal/audit/postgres"
	"github.com/grahita/portal/api/internal/auth"
	"github.com/grahita/portal/api/internal/datareset"
	"github.com/grahita/portal/api/internal/platform/database"
)

type Repo struct {
	pool *database.Pool
}

func New(pool *database.Pool) *Repo {
	return &Repo{pool: pool}
}

func (r *Repo) Issue(ctx context.Context, ticket datareset.Ticket) (datareset.Challenge, error) {
	var challenge datareset.Challenge
	err := r.pool.QueryRow(ctx, `INSERT INTO admin_data_reset_requests
    (admin_id, session_id, recipient_email, scope, code_hash, created_at, expires_at)
VALUES ($1, $2, $3, $4, $5, $6, $7)
ON CONFLICT (admin_id) DO UPDATE SET
    id = EXCLUDED.id, session_id = EXCLUDED.session_id,
    recipient_email = EXCLUDED.recipient_email,
    scope = EXCLUDED.scope, code_hash = EXCLUDED.code_hash, created_at = EXCLUDED.created_at,
    expires_at = EXCLUDED.expires_at, attempts = 0, sent_at = NULL, completed_at = NULL
WHERE admin_data_reset_requests.created_at <= $8
RETURNING id::text, scope, expires_at`, ticket.Actor.UserID, ticket.Actor.SessionID,
		ticket.Actor.Email, ticket.Scope, ticket.CodeHash[:], ticket.CreatedAt, ticket.ExpiresAt,
		ticket.CreatedAt.Add(-datareset.RequestCooldown)).Scan(&challenge.ID, &challenge.Scope, &challenge.ExpiresAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return datareset.Challenge{}, datareset.ErrCooldown
	}
	return challenge, err
}

func (r *Repo) MarkSent(ctx context.Context, id string) error {
	tag, err := r.pool.Exec(ctx, `UPDATE admin_data_reset_requests SET sent_at = clock_timestamp()
WHERE id = $1 AND attempts = 0 AND sent_at IS NULL AND expires_at > clock_timestamp()`, id)
	if err != nil {
		return err
	}
	if tag.RowsAffected() != 1 {
		return datareset.ErrInvalidCode
	}
	return nil
}

func (r *Repo) Confirm(ctx context.Context, actor auth.Actor, id string, codeHash [sha256.Size]byte) (datareset.Result, error) {
	if !actor.IsAdmin() || actor.Role != auth.RoleSuperadmin || actor.SessionID == "" {
		return datareset.Result{}, datareset.ErrForbidden
	}
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return datareset.Result{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	if _, err := tx.Exec(ctx, `SET LOCAL lock_timeout = '2s'`); err != nil {
		return datareset.Result{}, err
	}
	if _, err := tx.Exec(ctx, `LOCK TABLE admin_data_reset_requests IN SHARE ROW EXCLUSIVE MODE NOWAIT`); err != nil {
		return datareset.Result{}, resetBusy(err)
	}
	scope, completed, err := checkChallenge(ctx, tx, actor.UserID, actor.SessionID, id, codeHash)
	if err != nil {
		return datareset.Result{}, resetBusy(err)
	}
	if completed {
		return datareset.Result{Scope: scope}, nil
	}
	if err := resetData(ctx, tx, scope); err != nil {
		return datareset.Result{}, resetBusy(err)
	}
	if _, err := tx.Exec(ctx, `UPDATE admin_data_reset_requests SET completed_at = clock_timestamp() WHERE id = $1`, id); err != nil {
		return datareset.Result{}, err
	}
	if _, err := tx.Exec(ctx, `UPDATE admin_data_reset_requests SET attempts = $1 WHERE completed_at IS NULL`, datareset.MaxAttempts); err != nil {
		return datareset.Result{}, err
	}
	entry := audit.NewEntry(ctx, actor, audit.EntityDataReset, id, audit.ActionResetData, nil, map[string]any{"scope": scope})
	if err := auditpg.Insert(ctx, tx, entry); err != nil {
		return datareset.Result{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return datareset.Result{}, err
	}
	return datareset.Result{Scope: scope}, nil
}

func resetBusy(err error) error {
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) && (pgErr.Code == "55P03" || pgErr.Code == "40P01") {
		return datareset.ErrBusy
	}
	return err
}

func checkChallenge(ctx context.Context, tx pgx.Tx, adminID, sessionID, id string, codeHash [sha256.Size]byte) (datareset.Scope, bool, error) {
	var scope datareset.Scope
	var expected []byte
	var valid, completed bool
	err := tx.QueryRow(ctx, `SELECT request.scope, request.code_hash,
    request.sent_at IS NOT NULL AND request.expires_at > clock_timestamp() AND request.attempts < $4,
    request.completed_at IS NOT NULL
FROM admin_data_reset_requests request
JOIN admin_users requestor ON requestor.id = request.admin_id
JOIN sessions s ON s.id = request.session_id AND s.user_id = requestor.id
WHERE request.admin_id = $1 AND request.session_id = $2 AND request.id::text = $3
  AND requestor.is_active AND requestor.role = 'superadmin' AND requestor.activated_at IS NOT NULL
  AND requestor.email = request.recipient_email
  AND s.actor_kind = 'admin' AND s.revoked_at IS NULL AND s.expires_at > clock_timestamp()
FOR UPDATE OF request FOR SHARE OF requestor, s`, adminID, sessionID, id, datareset.MaxAttempts).Scan(&scope, &expected, &valid, &completed)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", false, datareset.ErrInvalidCode
	}
	if err != nil {
		return "", false, err
	}
	if !valid {
		return "", false, datareset.ErrInvalidCode
	}
	if subtle.ConstantTimeCompare(expected, codeHash[:]) != 1 {
		if !completed {
			if _, err := tx.Exec(ctx, `UPDATE admin_data_reset_requests SET attempts = attempts + 1 WHERE id = $1`, id); err != nil {
				return "", false, err
			}
			if err := tx.Commit(ctx); err != nil {
				return "", false, err
			}
		}
		return "", false, datareset.ErrInvalidCode
	}
	return scope, completed, nil
}
