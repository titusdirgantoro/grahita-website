package datareset

import (
	"context"
	"crypto/sha256"
	"errors"
	"time"

	"github.com/grahita/portal/api/internal/auth"
)

const CodeTTL = 10 * time.Minute
const RequestCooldown = time.Minute
const MaxAttempts = 5

var (
	ErrForbidden   = errors.New("reset data requires superadmin")
	ErrCooldown    = errors.New("reset code request cooldown")
	ErrInvalidCode = errors.New("reset code invalid or expired")
	ErrBusy        = errors.New("data reset already running or data in use")
	ErrMasterInUse = errors.New("transactions still reference master data")
	ErrUnavailable = errors.New("reset verification email unavailable")
)

type Scope string

const (
	Transactions Scope = "transactions"
	Master       Scope = "master"
	All          Scope = "all"
)

type Challenge struct {
	ID        string    `json:"id"`
	Scope     Scope     `json:"scope"`
	ExpiresAt time.Time `json:"expires_at"`
}

type Ticket struct {
	Actor     auth.Actor
	Scope     Scope
	CodeHash  [sha256.Size]byte
	CreatedAt time.Time
	ExpiresAt time.Time
}

type Result struct {
	Scope Scope `json:"scope"`
}

type Repository interface {
	Issue(context.Context, Ticket) (Challenge, error)
	MarkSent(context.Context, string) error
	Confirm(context.Context, auth.Actor, string, [sha256.Size]byte) (Result, error)
}
