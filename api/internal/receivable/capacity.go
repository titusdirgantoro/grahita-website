package receivable

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
)

var ErrMonthlyLimit = errors.New("plafon Tempo bulanan terlampaui")

const monthlyUsage = `
SELECT COALESCE((
    SELECT sum(c.amount-c.paid_amount)
    FROM tempo_charges c JOIN orders o ON o.id=c.order_id
    WHERE c.branch_id=$1 AND c.amount>c.paid_amount
      AND COALESCE(o.tempo_period_date,o.tanggal) >= $2::text::date
      AND COALESCE(o.tempo_period_date,o.tanggal) < ($2::text::date + interval '1 month')
),0)::bigint + COALESCE((
    SELECT sum(GREATEST(total-tempo_initial_paid,0)) FROM orders
    WHERE branch_id=$1 AND is_tempo AND status='submitted' AND tempo_approved_at IS NULL
      AND tanggal >= $2::text::date AND tanggal < ($2::text::date + interval '1 month')
),0)::bigint`

func monthStart(date time.Time) string {
	return date.Format("2006-01") + "-01"
}

// CheckCapacityTx checks an increase under the branch row lock held by the caller.
func CheckCapacityTx(ctx context.Context, tx pgx.Tx, branchID string, businessDate time.Time, amount int64) error {
	if amount <= 0 {
		return nil
	}
	var limit int64
	if err := tx.QueryRow(ctx, "SELECT tempo_monthly_limit FROM branches WHERE id=$1", branchID).Scan(&limit); err != nil {
		return err
	}
	if limit == 0 {
		return nil
	}
	var used int64
	if err := tx.QueryRow(ctx, monthlyUsage, branchID, monthStart(businessDate)).Scan(&used); err != nil {
		return err
	}
	if amount > max(limit-used, 0) {
		return fmt.Errorf("%w: tersedia Rp%d untuk periode %s", ErrMonthlyLimit, max(limit-used, 0), businessDate.Format("2006-01"))
	}
	return nil
}

// HeldTx applies the configured overdue policy and the existing grace window.
func HeldTx(ctx context.Context, tx pgx.Tx, branchID string, businessDate time.Time) (bool, error) {
	var overdue, pending int64
	var grace bool
	err := tx.QueryRow(ctx, `SELECT
  (SELECT COALESCE(sum(amount-paid_amount),0)::bigint FROM tempo_charges WHERE branch_id=$1 AND due_date<$2::date),
  (SELECT COALESCE(sum(declared_amount+deposit_amount),0)::bigint FROM tempo_receipts WHERE branch_id=$1 AND status='pending'),
  EXISTS (SELECT 1 FROM tempo_hold_grace WHERE branch_id=$1 AND ends_on >= $2::date)`,
		branchID, businessDate).Scan(&overdue, &pending, &grace)
	return overdue > 0 && (pending < overdue || !grace), err
}
