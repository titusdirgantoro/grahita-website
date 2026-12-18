package httpapi

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/grahita/portal/api/internal/auth"
	"github.com/grahita/portal/api/internal/branch"
	branchpg "github.com/grahita/portal/api/internal/branch/postgres"
	"github.com/grahita/portal/api/internal/platform/clock"
)

func TestPGCredentialChangeRevokesIssuedReset(t *testing.T) {
	for _, kind := range []auth.Kind{auth.KindAdmin, auth.KindBranch} {
		for _, mutation := range []string{"password", "email"} {
			t.Run(string(kind)+"/"+mutation, func(t *testing.T) {
				f := newPGFixture(t)
				ctx := context.Background()
				svc := f.deps.Auth
				id, email := f.userA, "a@example.test"
				if kind == auth.KindAdmin {
					id = f.adminSA
					if err := f.pool.QueryRow(ctx, `SELECT email::text FROM admin_users WHERE id=$1`, id).Scan(&email); err != nil {
						t.Fatal(err)
					}
				}
				if err := svc.ForgotPassword(ctx, email, time.Hour, auth.RequestMeta{}); err != nil {
					t.Fatal(err)
				}
				token := f.mail.tokenTerakhir(t)
				if mutation == "password" {
					session, err := svc.Login(ctx, email, "rahasia123", auth.RequestMeta{})
					if err != nil {
						t.Fatal(err)
					}
					if err := svc.ChangePassword(ctx, session.Actor, "rahasia123", "passwordbaru123", auth.RequestMeta{}); err != nil {
						t.Fatal(err)
					}
				} else if kind == auth.KindBranch {
					next := "baru-a@example.test"
					actor := auth.Actor{Kind: auth.KindAdmin, Role: auth.RoleSuperadmin, UserID: f.adminSA, Nama: "QA"}
					if _, err := branch.NewService(branchpg.New(f.pool), clock.System()).Update(ctx, actor, f.branchA, branch.Patch{Email: &next}); err != nil {
						t.Fatal(err)
					}
				} else {
					if _, err := f.pool.Exec(ctx, `UPDATE admin_users SET email='baru-admin@example.test' WHERE id=$1`, id); err != nil {
						t.Fatal(err)
					}
				}
				if err := svc.ResetPassword(ctx, token, "penimpaan123", auth.RequestMeta{}); !errors.Is(err, auth.ErrResetInvalid) {
					t.Fatalf("reset generasi lama harus ditolak: %v", err)
				}
				var revoked bool
				if err := f.pool.QueryRow(ctx, `SELECT revoked_at IS NOT NULL FROM password_reset_tokens WHERE token_hash=$1`, auth.HashToken(token)).Scan(&revoked); err != nil {
					t.Fatal(err)
				}
				if !revoked {
					t.Fatal("token belum ditandai revoked")
				}
			})
		}
	}
}

func TestPGResetRevocationRollsBackWithCredentialChange(t *testing.T) {
	f := newPGFixture(t)
	ctx := context.Background()
	if err := f.deps.Auth.ForgotPassword(ctx, "a@example.test", time.Hour, auth.RequestMeta{}); err != nil {
		t.Fatal(err)
	}
	token := f.mail.tokenTerakhir(t)
	tx, err := f.pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	if _, err := tx.Exec(ctx, `UPDATE branch_users SET email='dibatalkan@example.test' WHERE id=$1`, f.userA); err != nil {
		t.Fatal(err)
	}
	if err := tx.Rollback(ctx); err != nil {
		t.Fatal(err)
	}
	if err := f.deps.Auth.ResetPassword(ctx, token, "passwordbaru123", auth.RequestMeta{}); err != nil {
		t.Fatalf("rollback perubahan email harus mempertahankan token: %v", err)
	}
}
