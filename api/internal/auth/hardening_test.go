package auth

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/grahita/portal/api/internal/platform/clock"
)

func TestPasswordChangeRevokesPreviouslyIssuedReset(t *testing.T) {
	for _, kind := range []Kind{KindAdmin, KindBranch} {
		t.Run(string(kind), func(t *testing.T) {
			store, svc, mail, _ := newResetFixture(t)
			email := "bandung@example.test"
			if kind == KindAdmin {
				hash, err := HashPassword("rahasia123")
				if err != nil {
					t.Fatal(err)
				}
				email = "admin@example.test"
				store.PutAdmin(Credentials{UserID: "admin", Kind: kind, Role: RoleSuperadmin, Email: email, PasswordHash: hash, Active: true})
			}
			ctx := context.Background()
			session, err := svc.Login(ctx, email, "rahasia123", RequestMeta{})
			if err != nil {
				t.Fatal(err)
			}
			if err := svc.ForgotPassword(ctx, email, time.Hour, RequestMeta{}); err != nil {
				t.Fatal(err)
			}
			token := mail.sent[len(mail.sent)-1].Token
			if err := svc.ChangePassword(ctx, session.Actor, "rahasia123", "passwordbaru123", RequestMeta{}); err != nil {
				t.Fatal(err)
			}
			if err := svc.ResetPassword(ctx, token, "penimpaan123", RequestMeta{}); !errors.Is(err, ErrResetInvalid) {
				t.Fatalf("token sebelum ganti password harus ditolak: %v", err)
			}
			if _, err := svc.Authenticate(ctx, session.Token); err != nil {
				t.Fatalf("sesi peminta tetap berlaku: %v", err)
			}
			if _, err := svc.Login(ctx, email, "passwordbaru123", RequestMeta{}); err != nil {
				t.Fatal(err)
			}
		})
	}
}

type logoutFailureStore struct {
	*Memory
	lookupErr error
	revokeErr error
}

func (s *logoutFailureStore) ByTokenHash(ctx context.Context, hash []byte) (Session, error) {
	if s.lookupErr != nil {
		return Session{}, s.lookupErr
	}
	return s.Memory.ByTokenHash(ctx, hash)
}

func (s *logoutFailureStore) Revoke(ctx context.Context, id string) error {
	if s.revokeErr != nil {
		return s.revokeErr
	}
	return s.Memory.Revoke(ctx, id)
}

func TestLogoutReportsStoreFailuresAndCanBeRetried(t *testing.T) {
	for _, stage := range []string{"lookup", "revoke"} {
		t.Run(stage, func(t *testing.T) {
			mem, _, _, _ := newResetFixture(t)
			store := &logoutFailureStore{Memory: mem}
			svc := NewService(mem, store, mem, clock.System(), time.Hour, 24*time.Hour)
			ctx := context.Background()
			session, err := svc.Login(ctx, "bandung@example.test", "rahasia123", RequestMeta{})
			if err != nil {
				t.Fatal(err)
			}
			unavailable := errors.New("dummy store unavailable")
			if stage == "lookup" {
				store.lookupErr = unavailable
			} else {
				store.revokeErr = unavailable
			}
			if err := svc.Logout(ctx, session.Token); !errors.Is(err, unavailable) {
				t.Fatalf("kegagalan store harus diteruskan: %v", err)
			}
			store.lookupErr, store.revokeErr = nil, nil
			if _, err := svc.Authenticate(ctx, session.Token); err != nil {
				t.Fatalf("logout gagal tidak boleh mengaku mencabut sesi: %v", err)
			}
			if err := svc.Logout(ctx, session.Token); err != nil {
				t.Fatal(err)
			}
			if _, err := svc.Authenticate(ctx, session.Token); !errors.Is(err, ErrSessionInvalid) {
				t.Fatalf("percobaan ulang harus mencabut sesi: %v", err)
			}
			if err := svc.Logout(ctx, session.Token); err != nil {
				t.Fatalf("logout tetap idempoten: %v", err)
			}
		})
	}
}
