package datareset

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"github.com/grahita/portal/api/internal/auth"
	"github.com/grahita/portal/api/internal/platform/clock"
	"github.com/grahita/portal/api/internal/platform/mailer"
)

var ErrScope = errors.New("unknown data reset scope")

type Service struct {
	repo  Repository
	mail  mailer.Mailer
	clock clock.Clock
}

func NewService(repo Repository, mail mailer.Mailer, clk clock.Clock) *Service {
	return &Service{repo: repo, mail: mail, clock: clk}
}

func canReset(actor auth.Actor) bool {
	return actor.IsAdmin() && actor.Role == auth.RoleSuperadmin && actor.SessionID != ""
}

func (s *Service) RequestCode(ctx context.Context, actor auth.Actor, scope Scope) (Challenge, error) {
	if !canReset(actor) {
		return Challenge{}, ErrForbidden
	}
	var label string
	switch scope {
	case Transactions:
		label = "transaksi"
	case Master:
		label = "master data"
	case All:
		label = "transaksi dan master data"
	default:
		return Challenge{}, ErrScope
	}
	if s.mail == nil || strings.TrimSpace(actor.Email) == "" {
		return Challenge{}, ErrUnavailable
	}
	code, err := newCode()
	if err != nil {
		return Challenge{}, err
	}
	now := s.clock.Now()
	challenge, err := s.repo.Issue(ctx, Ticket{
		Actor: actor, Scope: scope, CodeHash: hashCode(code),
		CreatedAt: now, ExpiresAt: now.Add(CodeTTL),
	})
	if err != nil {
		return Challenge{}, err
	}
	message := mailer.Message{
		To: []string{actor.Email}, Subject: "Kode verifikasi reset data Grahita",
		Text: fmt.Sprintf("Permintaan reset Grahita mencakup %s.\n\nKode verifikasi Anda %s\n\nMasukkan kode di Pengaturan dalam %d menit. Abaikan email ini jika Anda tidak meminta reset.",
			label, code, int(CodeTTL.Minutes())),
	}
	if err := s.mail.Send(ctx, message); err != nil {
		return Challenge{}, ErrUnavailable
	}
	if err := s.repo.MarkSent(ctx, challenge.ID); err != nil {
		return Challenge{}, err
	}
	return challenge, nil
}

func (s *Service) Confirm(ctx context.Context, actor auth.Actor, id, code string) (Result, error) {
	if !canReset(actor) {
		return Result{}, ErrForbidden
	}
	if len(id) != 36 || len(normalizeCode(code)) != 12 {
		return Result{}, ErrInvalidCode
	}
	return s.repo.Confirm(ctx, actor, id, hashCode(code))
}
