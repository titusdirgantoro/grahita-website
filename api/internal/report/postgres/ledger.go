package postgres

import (
	"context"

	"github.com/grahita/portal/api/internal/report"
)

const ledgerQuery = `
WITH scope AS (
    SELECT id, nama FROM branches
    WHERE cardinality($1::uuid[]) = 0 OR id=ANY($1::uuid[])
), events AS (
    SELECT 'deposit' AS akun, t.created_at AS at, t.id, b.nama, t.amount,
           CASE t.kind::text
             WHEN 'topup_credit' THEN 'Top-up deposit'
             WHEN 'order_allocation_debit' THEN 'Bayar pesanan dari deposit'
             WHEN 'tempo_payment_debit' THEN 'Bayar tagihan dari deposit'
             WHEN 'tempo_credit' THEN 'Penambahan saldo dari Tempo'
             WHEN 'tempo_payment_release' THEN 'Pengembalian saldo pembayaran Tempo'
             WHEN 'overpay_credit' THEN 'Penambahan saldo dari kelebihan bayar'
             WHEN 'allocation_reversal_credit' THEN 'Pengembalian saldo dari pesanan'
             WHEN 'topup_reversal_debit' THEN 'Pembalikan top-up'
             WHEN 'overpay_reversal_debit' THEN 'Pembalikan kelebihan bayar'
             ELSE 'Mutasi deposit' END AS jenis
    FROM branch_deposit_transactions t JOIN scope b ON b.id=t.branch_id
    UNION ALL
    SELECT 'tempo', o.tempo_approved_at, o.id, b.nama,
           charges.amount - adjustments.amount - o.tempo_initial_paid, 'Tagihan Tempo'
    FROM orders o JOIN scope b ON b.id=o.branch_id
    CROSS JOIN LATERAL (SELECT COALESCE(sum(amount),0)::bigint AS amount FROM tempo_charges c WHERE c.order_id=o.id) charges
    CROSS JOIN LATERAL (SELECT COALESCE(sum(delta_amount),0)::bigint AS amount FROM tempo_adjustments a WHERE a.order_id=o.id) adjustments
    WHERE o.tempo_approved_at IS NOT NULL
    UNION ALL
    SELECT 'tempo', a.created_at, a.id, b.nama, a.delta_amount, 'Revisi tagihan Tempo'
    FROM tempo_adjustments a JOIN scope b ON b.id=a.branch_id
    UNION ALL
    SELECT 'tempo', a.created_at, a.id, b.nama, -a.amount, 'Bayar tagihan'
    FROM tempo_allocations a JOIN scope b ON b.id=a.branch_id
    UNION ALL
    SELECT 'tempo', t.created_at, t.id, b.nama, t.amount, 'Pengembalian pembayaran Tempo'
    FROM branch_deposit_transactions t JOIN scope b ON b.id=t.branch_id
    WHERE t.tempo_revision_id IS NOT NULL
    UNION ALL
    SELECT 'tempo', e.created_at, e.id, b.nama, e.amount, 'Pengembalian pembayaran Tempo'
    FROM tempo_credit_entries e JOIN scope b ON b.id=e.branch_id
    WHERE e.revision_id IS NOT NULL
), bounded AS (
    SELECT *, (at AT TIME ZONE 'Asia/Jakarta')::date AS tanggal
    FROM events WHERE amount <> 0 AND
         (NULLIF($3,'') IS NULL OR (at AT TIME ZONE 'Asia/Jakarta')::date <= NULLIF($3,'')::date)
), activity AS (
    SELECT *, (NULLIF($2,'') IS NULL OR tanggal>=NULLIF($2,'')::date) AS in_period,
           sum(amount) OVER (PARTITION BY akun ORDER BY at,id ROWS UNBOUNDED PRECEDING)::bigint AS saldo
    FROM bounded
), totals AS (
    SELECT
        COALESCE(sum(amount) FILTER (WHERE akun='deposit' AND NOT in_period),0)::bigint AS deposit_awal,
        COALESCE(sum(amount) FILTER (WHERE akun='deposit'),0)::bigint AS deposit_akhir,
        COALESCE(sum(amount) FILTER (WHERE akun='tempo' AND NOT in_period),0)::bigint AS tempo_awal,
        COALESCE(sum(amount) FILTER (WHERE akun='tempo'),0)::bigint AS tempo_akhir,
        count(*) FILTER (WHERE in_period) AS total
    FROM activity
), page AS (
    SELECT * FROM activity WHERE in_period ORDER BY at,id LIMIT NULLIF($4::int,0) OFFSET $5::int
)
SELECT COALESCE(p.akun,''), COALESCE(p.tanggal::text,''), COALESCE(p.nama,''), COALESCE(p.jenis,''),
       COALESCE(p.amount,0), COALESCE(p.saldo,0), t.deposit_awal,t.deposit_akhir,t.tempo_awal,t.tempo_akhir,t.total
FROM totals t LEFT JOIN page p ON true ORDER BY p.at,p.id
`

func (r *Repo) Ledger(ctx context.Context, q report.Query, visit func(report.LedgerLine) error) (report.LedgerPage, error) {
	branches := q.Cabang
	if branches == nil {
		branches = []string{}
	}
	from, through := tanggalParam(q.Dari), tanggalParam(q.Sampai)
	rows, err := r.pool.Query(ctx, ledgerQuery, branches, from, through, q.Batch, q.Offset)
	if err != nil {
		return report.LedgerPage{}, err
	}
	defer rows.Close()
	var out report.LedgerPage
	first := true
	for rows.Next() {
		var line report.LedgerLine
		if err := rows.Scan(&line.Account, &line.Date, &line.Branch, &line.Kind, &line.Amount, &line.Balance,
			&out.Deposit.Opening, &out.Deposit.Closing, &out.Tempo.Opening, &out.Tempo.Closing, &out.Total); err != nil {
			return out, err
		}
		if first && q.Batch == 0 {
			for _, opening := range []report.LedgerLine{
				{Account: report.LedgerDeposit, Date: from, Kind: "Saldo awal", Balance: out.Deposit.Opening},
				{Account: report.LedgerTempo, Date: from, Kind: "Saldo awal", Balance: out.Tempo.Opening},
			} {
				if err := visit(opening); err != nil {
					return out, err
				}
			}
		}
		first = false
		if line.Account != "" {
			if err := visit(line); err != nil {
				return out, err
			}
		}
	}
	if err := rows.Err(); err != nil {
		return out, err
	}
	if q.Batch == 0 {
		for _, closing := range []report.LedgerLine{
			{Account: report.LedgerDeposit, Date: through, Kind: "Saldo akhir", Balance: out.Deposit.Closing},
			{Account: report.LedgerTempo, Date: through, Kind: "Saldo akhir", Balance: out.Tempo.Closing},
		} {
			if err := visit(closing); err != nil {
				return out, err
			}
		}
	}
	return out, nil
}
