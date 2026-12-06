package receivable

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/grahita/portal/api/internal/audit"
	auditpg "github.com/grahita/portal/api/internal/audit/postgres"
	"github.com/grahita/portal/api/internal/auth"
	depositpg "github.com/grahita/portal/api/internal/deposit/postgres"
	"github.com/grahita/portal/api/internal/platform/storage"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

const maxProofBytes = 10 << 20

type Repayment struct {
	ID              string    `json:"id"`
	BranchID        string    `json:"branch_id"`
	BranchName      string    `json:"branch_name,omitempty"`
	Bank            string    `json:"bank,omitempty"`
	AccountNumber   string    `json:"account_number,omitempty"`
	Filename        string    `json:"filename,omitempty"`
	RejectionReason string    `json:"rejection_reason,omitempty"`
	DeclaredAmount  int64     `json:"declared_amount"`
	VerifiedAmount  *int64    `json:"verified_amount,omitempty"`
	DepositAmount   int64     `json:"deposit_amount"`
	DepositApplied  int64     `json:"deposit_applied"`
	Status          string    `json:"status"`
	SubmittedAt     time.Time `json:"submitted_at"`
}

type UploadInput struct {
	Amount        int64
	DepositAmount int64
	RequestKey    string
	BankAccountID string
	Filename      string
	Body          []byte
}

var ErrDepositAmount = errors.New("nominal Deposit melebihi saldo tersedia atau sisa tagihan")
var ErrPaymentReplay = errors.New("permintaan sudah dipakai untuk rincian pembayaran lain")

func (s *Service) ProofURL(ctx context.Context, actor auth.Actor, store storage.Store, id string) (string, error) {
	if !actor.IsBranch() && !actor.Can(auth.CapAdminVerify) {
		return "", ErrForbidden
	}
	if !uuidPattern.MatchString(id) {
		return "", ErrNotFound
	}
	var branchID, key string
	err := s.pool.QueryRow(ctx, `SELECT r.branch_id::text,p.storage_key
FROM tempo_receipts r JOIN payment_proofs p ON p.id=r.payment_proof_id
WHERE r.id=$1`, id).Scan(&branchID, &key)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", ErrNotFound
	}
	if err != nil {
		return "", err
	}
	if actor.IsBranch() && actor.BranchID != branchID {
		return "", ErrNotFound
	}
	return store.PresignGet(ctx, key, 10*time.Minute)
}

// UploadProof stores a branch-owned receipt. The object is deleted if the
// database transaction fails, so a failed request cannot leave a usable proof.
func (s *Service) UploadProof(ctx context.Context, actor auth.Actor, store storage.Store, in UploadInput) (Repayment, error) {
	if !actor.IsBranch() || actor.BranchID == "" {
		return Repayment{}, ErrForbidden
	}
	if in.Amount < 0 || in.Amount > 1_000_000_000_000 || in.DepositAmount < 0 || in.DepositAmount > 1_000_000_000_000 ||
		(in.Amount == 0 && in.DepositAmount == 0) ||
		(in.DepositAmount > 0 && strings.TrimSpace(in.RequestKey) == "") || len(in.RequestKey) > 128 {
		return Repayment{}, ErrInvalid
	}
	var key, mime string
	var keepProof bool
	if in.Amount > 0 {
		mime = http.DetectContentType(in.Body)
		if len(in.Body) == 0 || len(in.Body) > maxProofBytes || !uuidPattern.MatchString(in.BankAccountID) ||
			(mime != "application/pdf" && mime != "image/jpeg" && mime != "image/png") {
			return Repayment{}, ErrInvalid
		}
		nonce := make([]byte, 16)
		if _, err := rand.Read(nonce); err != nil {
			return Repayment{}, err
		}
		key = "tempo-proof/" + actor.BranchID + "/" + hex.EncodeToString(nonce)
		if err := store.Put(ctx, key, bytes.NewReader(in.Body), int64(len(in.Body)), mime); err != nil {
			return Repayment{}, err
		}
		defer func() {
			if !keepProof {
				_ = store.Delete(context.WithoutCancel(ctx), key)
			}
		}()
	} else if len(in.Body) != 0 || in.BankAccountID != "" {
		return Repayment{}, ErrInvalid
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return Repayment{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	var branchID string
	if err := tx.QueryRow(ctx, `SELECT id::text FROM branches WHERE id=$1 AND is_active FOR UPDATE`, actor.BranchID).Scan(&branchID); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return Repayment{}, ErrForbidden
		}
		return Repayment{}, err
	}
	hash := sha256.Sum256(in.Body)
	if in.RequestKey != "" {
		out, exists, err := existingRepayment(ctx, tx, branchID, in, hash[:])
		if err != nil || exists {
			return out, err
		}
	}
	if in.DepositAmount > 0 {
		account, err := depositpg.LockAccount(ctx, tx, branchID)
		if err != nil {
			return Repayment{}, err
		}
		var open int64
		if err := tx.QueryRow(ctx, `SELECT COALESCE(sum(amount-paid_amount),0)::bigint FROM tempo_charges WHERE branch_id=$1`, branchID).Scan(&open); err != nil {
			return Repayment{}, err
		}
		if in.DepositAmount > account.Balance || in.DepositAmount > open {
			return Repayment{}, ErrDepositAmount
		}
	}
	requestTime := s.clk.Now()
	out := Repayment{BranchID: branchID, DeclaredAmount: in.Amount, DepositAmount: in.DepositAmount, SubmittedAt: requestTime}
	if in.Amount == 0 {
		out.Status, out.DepositApplied = "verified", in.DepositAmount
		err := tx.QueryRow(ctx, `INSERT INTO tempo_receipts
 (branch_id,declared_amount,deposit_amount,deposit_applied,status,submitted_at,verified_at,request_key)
 VALUES($1,0,$2,$2,'verified',$3,$3,$4) RETURNING id::text,submitted_at`,
			branchID, in.DepositAmount, requestTime, in.RequestKey).Scan(&out.ID, &out.SubmittedAt)
		if err != nil {
			return Repayment{}, err
		}
		if err := depositpg.TempoReceiptMovementLocked(ctx, tx, branchID, out.ID, "tempo_payment_debit", "branch", actor.UserID, -in.DepositAmount); err != nil {
			return Repayment{}, err
		}
		debts, _, err := openDebts(ctx, tx, branchID)
		if err != nil {
			return Repayment{}, err
		}
		if err := allocateRepayment(ctx, tx, out, debts, 0); err != nil {
			return Repayment{}, err
		}
		if err := auditpg.Insert(ctx, tx, audit.NewEntry(ctx, actor, "tempo_receipt", out.ID, audit.ActionCreate, nil,
			map[string]any{"status": out.Status, "deposit_applied": out.DepositApplied})); err != nil {
			return Repayment{}, err
		}
		if err := clearGraceIfPaid(ctx, tx, branchID); err != nil {
			return Repayment{}, err
		}
		return out, tx.Commit(ctx)
	}
	var active bool
	if err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM branch_bank_accounts x
 JOIN bank_accounts ba ON ba.id=x.bank_account_id
 JOIN branches b ON b.id=x.branch_id
 WHERE x.branch_id=$1 AND x.bank_account_id=$2 AND x.is_allowed AND ba.is_active AND b.is_active)`,
		actor.BranchID, in.BankAccountID).Scan(&active); err != nil {
		return Repayment{}, err
	}
	if !active {
		return Repayment{}, ErrInvalid
	}
	var proofID string
	var converted bool
	if err := tx.QueryRow(ctx, "SELECT EXISTS(SELECT 1 FROM tempo_conversion_payments WHERE branch_id=$1 AND proof_hash=$2)",
		actor.BranchID, hash[:]).Scan(&converted); err != nil {
		return Repayment{}, err
	}
	if converted {
		return Repayment{}, ErrDuplicateProof
	}
	err = tx.QueryRow(ctx, `INSERT INTO payment_proofs
 (order_id,branch_id,purpose,storage_key,nama_file,mime_type,ukuran_byte,sha256,
 uploaded_by_kind,uploaded_by_id,uploaded_by_nama)
 VALUES(NULL,$1,'tempo_repayment',$2,$3,$4,$5,$6,'branch',$7,$8) RETURNING id::text`,
		actor.BranchID, key, in.Filename, mime, len(in.Body), hash[:], actor.UserID, actor.Nama).Scan(&proofID)
	if err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.ConstraintName == "payment_proofs_tempo_hash_once" {
			return Repayment{}, ErrDuplicateProof
		}
		return Repayment{}, fmt.Errorf("simpan bukti Tempo: %w", err)
	}
	err = tx.QueryRow(ctx, `INSERT INTO tempo_receipts
 (branch_id,payment_proof_id,bank_account_id,declared_amount,submitted_at,deposit_amount,request_key)
 VALUES($1,$2,$3,$4,$5,$6,NULLIF($7,'')) RETURNING id::text,status,submitted_at`,
		branchID, proofID, in.BankAccountID, in.Amount, requestTime, in.DepositAmount, in.RequestKey).Scan(&out.ID, &out.Status, &out.SubmittedAt)
	if err != nil {
		return Repayment{}, err
	}
	if in.DepositAmount > 0 {
		if err := depositpg.TempoReceiptMovementLocked(ctx, tx, branchID, out.ID, "tempo_payment_debit", "branch", actor.UserID, -in.DepositAmount); err != nil {
			return Repayment{}, err
		}
	}
	var overdue int64
	if err := tx.QueryRow(ctx, `SELECT COALESCE(sum(amount-paid_amount),0)::bigint
 FROM tempo_charges WHERE branch_id=$1
 AND due_date<$2::date`, actor.BranchID, requestTime.In(jakarta).Format("2006-01-02")).Scan(&overdue); err != nil {
		return Repayment{}, err
	}
	var pending int64
	if err := tx.QueryRow(ctx, `SELECT COALESCE(sum(declared_amount+deposit_amount),0)::bigint
FROM tempo_receipts WHERE branch_id=$1 AND status='pending'`, actor.BranchID).Scan(&pending); err != nil {
		return Repayment{}, err
	}
	if overdue > 0 && pending >= overdue {
		until := GraceEnd(out.SubmittedAt)
		if _, err := tx.Exec(ctx, `INSERT INTO tempo_hold_grace(branch_id,started_at,ends_on)
 VALUES($1,$2,$3) ON CONFLICT(branch_id) DO NOTHING`, actor.BranchID, out.SubmittedAt, until); err != nil {
			return Repayment{}, err
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return Repayment{}, err
	}
	keepProof = true
	return out, nil
}

func existingRepayment(ctx context.Context, tx pgx.Tx, branchID string, in UploadInput, hash []byte) (Repayment, bool, error) {
	var out Repayment
	var bank string
	var savedHash []byte
	err := tx.QueryRow(ctx, `SELECT r.id::text,r.branch_id::text,r.declared_amount,r.verified_amount,r.deposit_amount,r.deposit_applied,
 r.status,r.submitted_at,COALESCE(r.bank_account_id::text,''),p.sha256
 FROM tempo_receipts r LEFT JOIN payment_proofs p ON p.id=r.payment_proof_id
 WHERE r.branch_id=$1 AND r.request_key=$2`, branchID, in.RequestKey).Scan(&out.ID, &out.BranchID, &out.DeclaredAmount,
		&out.VerifiedAmount, &out.DepositAmount, &out.DepositApplied, &out.Status, &out.SubmittedAt, &bank, &savedHash)
	if errors.Is(err, pgx.ErrNoRows) {
		return Repayment{}, false, nil
	}
	if err != nil {
		return Repayment{}, false, err
	}
	if out.DeclaredAmount != in.Amount || out.DepositAmount != in.DepositAmount || bank != in.BankAccountID ||
		(in.Amount > 0 && !bytes.Equal(savedHash, hash)) {
		return Repayment{}, true, ErrPaymentReplay
	}
	return out, true, nil
}

// List shows a branch its own repayments, or the verification queue to admin.
func (s *Service) List(ctx context.Context, actor auth.Actor, onlyPending bool) ([]Repayment, error) {
	if !actor.IsBranch() && !actor.Can(auth.CapAdminVerify) {
		return nil, ErrForbidden
	}
	query := `SELECT r.id::text,r.branch_id::text,r.declared_amount,r.verified_amount,r.deposit_amount,r.deposit_applied,r.status,r.submitted_at,
 b.nama,COALESCE(ba.bank::text,''),COALESCE(ba.nomor,''),COALESCE(p.nama_file,''),COALESCE(r.rejection_reason,'')
 FROM tempo_receipts r JOIN branches b ON b.id=r.branch_id
 LEFT JOIN bank_accounts ba ON ba.id=r.bank_account_id LEFT JOIN payment_proofs p ON p.id=r.payment_proof_id
 WHERE ($1::uuid IS NULL OR r.branch_id=$1::uuid)
 AND (NOT $2::boolean OR r.status='pending') ORDER BY r.submitted_at DESC,r.id DESC`
	var branch any
	if actor.IsBranch() {
		branch = actor.BranchID
	}
	rows, err := s.pool.Query(ctx, query, branch, onlyPending)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Repayment{}
	for rows.Next() {
		var r Repayment
		if err := rows.Scan(&r.ID, &r.BranchID, &r.DeclaredAmount, &r.VerifiedAmount, &r.DepositAmount, &r.DepositApplied, &r.Status, &r.SubmittedAt,
			&r.BranchName, &r.Bank, &r.AccountNumber, &r.Filename, &r.RejectionReason); err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

// Decide allocates a verified transfer and consumes any needed Deposit reserve.
// Only a Superadmin can credit a transfer surplus to Deposit.
func (s *Service) Decide(ctx context.Context, actor auth.Actor, receiptID, decision string, amount int64, reason string) (Repayment, error) {
	if !actor.Can(auth.CapAdminVerify) {
		return Repayment{}, ErrForbidden
	}
	if !uuidPattern.MatchString(receiptID) {
		return Repayment{}, ErrNotFound
	}
	if decision != "verify" && decision != "reject" {
		return Repayment{}, ErrInvalid
	}
	if decision == "verify" && (amount <= 0 || amount > 1_000_000_000_000) {
		return Repayment{}, ErrInvalid
	}
	if decision == "reject" && strings.TrimSpace(reason) == "" {
		return Repayment{}, ErrInvalid
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return Repayment{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	var branchID string
	if err := tx.QueryRow(ctx, `SELECT branch_id::text FROM tempo_receipts WHERE id=$1`, receiptID).Scan(&branchID); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return Repayment{}, ErrNotFound
		}
		return Repayment{}, err
	}
	if _, err := tx.Exec(ctx, `SELECT id FROM branches WHERE id=$1 FOR UPDATE`, branchID); err != nil {
		return Repayment{}, err
	}
	if _, err := depositpg.LockAccount(ctx, tx, branchID); err != nil {
		return Repayment{}, err
	}
	var out Repayment
	err = tx.QueryRow(ctx, `SELECT id::text,branch_id::text,declared_amount,verified_amount,deposit_amount,deposit_applied,status,submitted_at
 FROM tempo_receipts WHERE id=$1 FOR UPDATE`, receiptID).
		Scan(&out.ID, &out.BranchID, &out.DeclaredAmount, &out.VerifiedAmount, &out.DepositAmount, &out.DepositApplied, &out.Status, &out.SubmittedAt)
	if err != nil {
		return Repayment{}, err
	}
	if out.Status != "pending" {
		return Repayment{}, ErrConflict
	}
	if decision == "reject" {
		if _, err := tx.Exec(ctx, `UPDATE tempo_receipts SET status='rejected',rejection_reason=$2
 WHERE id=$1`, receiptID, reason); err != nil {
			return Repayment{}, err
		}
		out.Status = "rejected"
		out.RejectionReason = reason
	} else {
		debts, sum, err := openDebts(ctx, tx, branchID)
		if err != nil {
			return Repayment{}, err
		}
		if amount > sum && actor.Role != auth.RoleSuperadmin {
			return Repayment{}, ErrSuperadmin
		}
		out.DepositApplied = min(out.DepositAmount, max(sum-amount, 0))
		if err := allocateRepayment(ctx, tx, out, debts, min(amount, sum)); err != nil {
			return Repayment{}, err
		}
		if surplus := amount - sum; surplus > 0 {
			if err := depositpg.TempoReceiptMovementLocked(ctx, tx, branchID, receiptID, "tempo_credit", "admin", actor.UserID, surplus); err != nil {
				return Repayment{}, err
			}
		}
		if _, err := tx.Exec(ctx, `UPDATE tempo_receipts SET status='verified',verified_amount=$2,
 verified_by=$3,verified_at=now(),deposit_applied=$4 WHERE id=$1`, receiptID, amount, actor.UserID, out.DepositApplied); err != nil {
			return Repayment{}, err
		}
		out.Status = "verified"
		out.VerifiedAmount = &amount
	}
	if release := out.DepositAmount - out.DepositApplied; release > 0 {
		if err := depositpg.TempoReceiptMovementLocked(ctx, tx, branchID, receiptID, "tempo_payment_release", "admin", actor.UserID, release); err != nil {
			return Repayment{}, err
		}
	}
	if err := auditpg.Insert(ctx, tx, audit.NewEntry(ctx, actor, "tempo_receipt", receiptID,
		audit.ActionVerify, map[string]any{"status": "pending", "deposit_reserved": out.DepositAmount},
		map[string]any{"status": out.Status, "amount": out.VerifiedAmount, "deposit_applied": out.DepositApplied, "reason": reason})); err != nil {
		return Repayment{}, err
	}
	if err := clearGraceIfPaid(ctx, tx, branchID); err != nil {
		return Repayment{}, err
	}
	return out, tx.Commit(ctx)
}

type debt struct {
	id, orderID string
	remaining   int64
}

func openDebts(ctx context.Context, tx pgx.Tx, branchID string) ([]debt, int64, error) {
	rows, err := tx.Query(ctx, `SELECT c.id::text,c.order_id::text,c.amount-c.paid_amount
 FROM tempo_charges c JOIN orders o ON o.id=c.order_id
 WHERE c.branch_id=$1 AND c.amount>c.paid_amount AND o.status='approved_unpaid'
 ORDER BY o.tanggal,o.id,c.created_at,c.id FOR UPDATE OF c`, branchID)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()
	var debts []debt
	var total int64
	for rows.Next() {
		var d debt
		if err := rows.Scan(&d.id, &d.orderID, &d.remaining); err != nil {
			return nil, 0, err
		}
		debts = append(debts, d)
		total += d.remaining
	}
	return debts, total, rows.Err()
}

func allocateRepayment(ctx context.Context, tx pgx.Tx, receipt Repayment, debts []debt, transfer int64) error {
	remaining := transfer + receipt.DepositApplied
	deposit := receipt.DepositApplied
	for _, d := range debts {
		if remaining == 0 {
			break
		}
		applied := min(d.remaining, remaining)
		fromDeposit := min(deposit, applied)
		if _, err := tx.Exec(ctx, `INSERT INTO tempo_allocations(branch_id,order_id,charge_id,receipt_id,amount,deposit_amount)
 VALUES($1,$2,$3,$4,$5,$6)`, receipt.BranchID, d.orderID, d.id, receipt.ID, applied, fromDeposit); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `UPDATE tempo_charges SET paid_amount=paid_amount+$2 WHERE id=$1`, d.id, applied); err != nil {
			return err
		}
		if err := increasePaid(ctx, tx, d.orderID, applied); err != nil {
			return err
		}
		remaining -= applied
		deposit -= fromDeposit
	}
	if remaining != 0 {
		return ErrConflict
	}
	return nil
}

func clearGraceIfPaid(ctx context.Context, tx pgx.Tx, branchID string) error {
	var overdue int64
	if err := tx.QueryRow(ctx, `SELECT COALESCE(sum(amount-paid_amount),0)::bigint
 FROM tempo_charges WHERE branch_id=$1
 AND due_date<(now() AT TIME ZONE 'Asia/Jakarta')::date`, branchID).Scan(&overdue); err != nil {
		return err
	}
	if overdue == 0 {
		if _, err := tx.Exec(ctx, `DELETE FROM tempo_hold_grace WHERE branch_id=$1`, branchID); err != nil {
			return err
		}
	}
	return nil
}
