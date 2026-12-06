package receivable

import (
	"context"
	"errors"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/grahita/portal/api/internal/audit"
	auditpg "github.com/grahita/portal/api/internal/audit/postgres"
	"github.com/grahita/portal/api/internal/auth"
	"github.com/jackc/pgx/v5"
)

type ConversionPayment struct {
	ProofID       string `json:"proof_id"`
	BankAccountID string `json:"bank_account_id"`
	Amount        int64  `json:"amount"`
}

type ConversionInput struct {
	Reason   string              `json:"reason"`
	Payments []ConversionPayment `json:"payments"`
}

type ConversionResult struct {
	DueDate  string `json:"tempo_due_date"`
	Deposit  int64  `json:"deposit_applied"`
	Transfer int64  `json:"verified_transfer"`
	Financed int64  `json:"financed_amount"`
}

var ErrConversionProof = errors.New("bukti transfer tidak sesuai atau sudah digunakan")
var ErrTempoDisabled = errors.New("Tempo belum diaktifkan untuk cabang")
var ErrTempoHeld = errors.New("Tempo ditahan karena tunggakan cabang")
var ErrConversionAmount = errors.New("nominal pembayaran harus kurang dari total pesanan")

// Convert verifies the selected transfers, keeps the current Deposit allocations,
// and creates the receivable in the same transaction as the conversion audit.
func (s *Service) Convert(ctx context.Context, actor auth.Actor, orderID string, in ConversionInput) (ConversionResult, error) {
	out := ConversionResult{}
	if !actor.IsAdmin() || !actor.Can(auth.CapAdminBranches) {
		return out, ErrForbidden
	}
	if !uuidPattern.MatchString(orderID) {
		return out, ErrNotFound
	}
	reason := strings.TrimSpace(in.Reason)
	if reason == "" || utf8.RuneCountInString(reason) > 500 || len(in.Payments) > 20 {
		return out, ErrInvalid
	}
	seen := map[string]bool{}
	for _, p := range in.Payments {
		id := strings.ToLower(p.ProofID)
		if !uuidPattern.MatchString(id) || !uuidPattern.MatchString(p.BankAccountID) || p.Amount <= 0 ||
			p.Amount > 999_999_999_999_999 || seen[id] {
			return out, ErrInvalid
		}
		seen[id] = true
		out.Transfer += p.Amount
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return out, err
	}
	defer tx.Rollback(ctx)
	// Match the bank-policy -> branch -> order lock order used by verification.
	if _, err := tx.Exec(ctx, "SELECT pg_advisory_xact_lock(22102, 2)"); err != nil {
		return out, err
	}
	var branchID string
	err = tx.QueryRow(ctx, "SELECT branch_id FROM orders WHERE id=$1", orderID).Scan(&branchID)
	if errors.Is(err, pgx.ErrNoRows) {
		return out, ErrNotFound
	}
	if err != nil {
		return out, err
	}
	var enabled, hold bool
	var payDay *int16
	if err := tx.QueryRow(ctx, `SELECT is_active AND is_tempo,tanggal_bayar,tahan_bila_telat
FROM branches WHERE id=$1 FOR UPDATE`, branchID).Scan(&enabled, &payDay, &hold); err != nil {
		return out, err
	}
	if !enabled || payDay == nil {
		return out, ErrTempoDisabled
	}
	var total int64
	var status string
	var isTempo, isDeposit, revising bool
	if err := tx.QueryRow(ctx, `SELECT total,status::text,is_tempo,is_cnc,revision_payment_state IS NOT NULL
FROM orders WHERE id=$1 FOR UPDATE`, orderID).Scan(&total, &status, &isTempo, &isDeposit, &revising); err != nil {
		return out, err
	}
	if status != "submitted" || isTempo || revising {
		return out, ErrConflict
	}
	if err := tx.QueryRow(ctx, `SELECT COALESCE(sum(amount-reversed_amount),0)::bigint FROM deposit_allocations
WHERE order_id=$1`, orderID).Scan(&out.Deposit); err != nil {
		return out, err
	}
	if out.Deposit < 0 || out.Deposit >= total || out.Transfer >= total-out.Deposit {
		return out, ErrConversionAmount
	}
	out.Financed = total - out.Deposit - out.Transfer
	now := s.clk.Now().In(jakarta)
	businessDate := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, jakarta)
	if hold {
		held, err := HeldTx(ctx, tx, branchID, businessDate)
		if err != nil {
			return out, err
		}
		if held {
			return out, ErrTempoHeld
		}
	}
	if err := CheckCapacityTx(ctx, tx, branchID, businessDate, out.Financed); err != nil {
		return out, err
	}

	for _, transfer := range in.Payments {
		tag, err := tx.Exec(ctx, `
INSERT INTO tempo_conversion_payments
    (proof_id,order_id,branch_id,proof_hash,bank_account_id,account_owner,verified_amount)
SELECT p.id,p.order_id,p.branch_id,p.sha256,ba.id,ba.nama_pemilik,$5
FROM payment_proofs p
JOIN branch_bank_accounts x ON x.branch_id=p.branch_id AND x.is_allowed AND x.bank_account_id=$4
JOIN bank_accounts ba ON ba.id=x.bank_account_id AND ba.is_active
WHERE p.id=$1 AND p.order_id=$2 AND p.branch_id=$3 AND p.purpose='order_payment'
  AND NOT EXISTS (
      SELECT 1 FROM payment_proofs other
      LEFT JOIN orders previous ON previous.id=other.order_id
      LEFT JOIN tempo_receipts receipt ON receipt.payment_proof_id=other.id
      WHERE other.branch_id=p.branch_id AND other.sha256=p.sha256 AND other.id<>p.id
        AND (previous.status='done' OR receipt.status IN ('pending','verified')
             OR EXISTS (SELECT 1 FROM deposit_topups t WHERE t.payment_proof_id=other.id AND t.status='verified'))
  )
ON CONFLICT DO NOTHING`, transfer.ProofID, orderID, branchID, transfer.BankAccountID, transfer.Amount)
		if err != nil {
			return out, err
		}
		if tag.RowsAffected() != 1 {
			return out, ErrConversionProof
		}
	}
	initial := out.Deposit + out.Transfer
	if _, err := tx.Exec(ctx, `UPDATE orders SET is_cnc=false,is_tempo=true,tanggal_bayar_snapshot=$2,
tempo_initial_paid=$3,tempo_period_date=$4::text::date WHERE id=$1`, orderID, *payDay, initial, businessDate.Format("2006-01-02")); err != nil {
		return out, err
	}
	out.DueDate, err = s.approveLocked(ctx, tx, actor, orderID, branchID, businessDate, int(*payDay), total, initial)
	if err != nil {
		return out, err
	}
	if err := auditpg.Insert(ctx, tx, audit.NewEntry(ctx, actor, audit.EntityOrder, orderID, audit.ActionTempoConvert,
		map[string]any{"is_cnc": isDeposit, "total": total},
		map[string]any{"reason": reason, "conversion": out, "payments": in.Payments})); err != nil {
		return out, err
	}
	if _, err := tx.Exec(ctx, `INSERT INTO order_events (order_id,icon,teks,actor_kind,actor_id)
VALUES($1,'wallet','Sisa pembayaran dialihkan ke Tempo','admin',$2)`, orderID, actor.UserID); err != nil {
		return out, err
	}
	return out, tx.Commit(ctx)
}
