package postgres

import (
	"context"
	"fmt"

	"github.com/jackc/pgx/v5"
)

// TempoReceiptMovementLocked posts a reservation, release or transfer surplus
// to the same journal used by other Deposit operations. The caller locks the
// branch and Deposit account before changing the receipt or any order.
func TempoReceiptMovementLocked(ctx context.Context, tx pgx.Tx, branchID, receiptID, kind, actorKind, actorID string, amount int64) error {
	_, err := tx.Exec(ctx, `INSERT INTO branch_deposit_transactions
 (branch_id,kind,amount,tempo_receipt_id,idempotency_key_hash,request_fingerprint,actor_kind,actor_id)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8)`, branchID, kind, amount, receiptID,
		keyHash(kind+":"+receiptID), keyHash(fmt.Sprintf("%s:%d", receiptID, amount)), actorKind, actorID)
	if err != nil {
		return fmt.Errorf("tulis mutasi Deposit untuk pelunasan: %w", err)
	}
	_, err = updateAccount(ctx, tx, branchID, amount)
	return err
}

// TempoRevisionCreditLocked returns a verified invoice surplus to Deposit.
func TempoRevisionCreditLocked(ctx context.Context, tx pgx.Tx, branchID, revisionID, actorID string, amount int64) error {
	_, err := tx.Exec(ctx, `INSERT INTO branch_deposit_transactions
 (branch_id,kind,amount,tempo_revision_id,idempotency_key_hash,request_fingerprint,actor_kind,actor_id)
 VALUES($1,'tempo_credit',$2,$3,$4,$5,'admin',$6)`, branchID, amount, revisionID,
		keyHash("tempo-revision:"+revisionID), keyHash(fmt.Sprintf("%s:%d", revisionID, amount)), actorID)
	if err != nil {
		return fmt.Errorf("tulis pengembalian revisi Tempo ke Deposit: %w", err)
	}
	_, err = updateAccount(ctx, tx, branchID, amount)
	return err
}
