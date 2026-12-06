package postgres

import (
	"context"
	"errors"

	"github.com/grahita/portal/api/internal/audit"
	auditpg "github.com/grahita/portal/api/internal/audit/postgres"
	"github.com/grahita/portal/api/internal/auth"
	"github.com/grahita/portal/api/internal/report"
	"github.com/jackc/pgx/v5"
)

// One row per file. A manually entered order total is usable only when the
// order has exactly one proof. A split approved per proof takes precedence.
const transferRows = `
SELECT p.id::text, COALESCE(to_char(transfer.date, 'YYYY-MM-DD'), ''), b.nama,
       p.purpose::text, COALESCE(o.nomor, ''), COALESCE(ba.id::text, ''),
       COALESCE(ba.bank::text, p.ocr_bank, ''), COALESCE(ba.nomor, ''),
       COALESCE(conversion.account_owner, NULLIF(decision.owner, ''), NULLIF(topup_check.owner, ''), ba.nama_pemilik, ''), transfer.nominal,
       CASE WHEN correction.amount IS NOT NULL THEN 'corrected'
            WHEN p.ocr_nominal > 0 THEN 'ocr'
            WHEN transfer.nominal IS NOT NULL THEN 'verified' ELSE '' END,
       CASE WHEN dt.id IS NOT NULL THEN dt.status::text
            WHEN tr.id IS NOT NULL THEN tr.status
            WHEN conversion.proof_id IS NOT NULL OR decision.hasil = 'cocok' THEN 'verified'
            WHEN decision.hasil = 'perlu_review' THEN 'needs_review'
            ELSE 'pending' END,
       p.nama_file, COALESCE(correction.revision, 0), correction.transfer_date IS NOT NULL
  FROM payment_proofs p
  JOIN branches b ON b.id = p.branch_id
  LEFT JOIN orders o ON o.id = p.order_id
  LEFT JOIN deposit_topups dt ON dt.payment_proof_id = p.id
  LEFT JOIN tempo_receipts tr ON tr.payment_proof_id = p.id
  LEFT JOIN payment_proof_economic_decisions econ ON econ.payment_proof_id = p.id
  LEFT JOIN transfer_history_corrections correction ON correction.payment_proof_id = p.id
  LEFT JOIN tempo_conversion_payments conversion ON conversion.proof_id = p.id
  LEFT JOIN LATERAL (
     SELECT d.bank_account_id, d.destination_result->>'account_owner_snapshot' AS owner
       FROM deposit_verification_logs d
      WHERE d.topup_id = dt.id AND d.result = 'verified'
      ORDER BY d.created_at DESC, d.id DESC
      LIMIT 1
  ) topup_check ON true
  LEFT JOIN LATERAL (
     SELECT NOT EXISTS (
         SELECT 1 FROM payment_proofs sibling
          WHERE sibling.order_id = o.id AND sibling.id <> p.id
     ) AS single_proof
  ) proof_count ON o.id IS NOT NULL
  LEFT JOIN LATERAL (
     SELECT v.hasil::text, v.metode::text, v.total_terbaca,
            CASE WHEN dest.item->>'status' = 'allowed' THEN dest.item->>'bank_account_id' END AS bank_id,
            CASE WHEN dest.item->>'status' = 'allowed' THEN dest.item->>'account_owner_snapshot' END AS owner
       FROM verification_logs v
       LEFT JOIN LATERAL (
          SELECT item
            FROM jsonb_array_elements(v.destination_results) AS entries(item)
           WHERE item->>'payment_proof_id' = p.id::text
           LIMIT 1
       ) dest ON true
      WHERE v.order_id = o.id AND v.created_at >= p.created_at
        AND (dest.item IS NOT NULL OR (proof_count.single_proof AND v.destination_results = '[]'::jsonb))
      ORDER BY v.created_at DESC, v.id DESC
      LIMIT 1
  ) decision ON true
  LEFT JOIN bank_accounts ba ON ba.id = COALESCE(conversion.bank_account_id, topup_check.bank_account_id, dt.bank_account_id,
                                                  tr.bank_account_id, NULLIF(decision.bank_id, '')::uuid)
  CROSS JOIN LATERAL (
    SELECT COALESCE(correction.transfer_date, p.ocr_tanggal) AS date,
           COALESCE(correction.amount, CASE WHEN p.ocr_nominal > 0 THEN p.ocr_nominal END, conversion.verified_amount, dt.verified_amount, tr.verified_amount,
           NULLIF(econ.approved_nominal, 0),
           CASE WHEN proof_count.single_proof AND decision.metode = 'manual'
                     AND decision.hasil = 'cocok' THEN NULLIF(decision.total_terbaca, 0) END) AS nominal
  ) transfer
 WHERE p.purpose IN ('order_payment', 'deposit_topup', 'tempo_repayment')
   AND ($1::date IS NULL OR transfer.date >= $1)
   AND ($2::date IS NULL OR transfer.date <= $2)
   AND ($3::text = '' OR p.branch_id = NULLIF($3, '')::uuid)
   AND ($6::uuid IS NULL OR p.id = $6)
 ORDER BY transfer.date DESC NULLS LAST, p.created_at DESC, p.id DESC
 LIMIT $4::integer OFFSET $5::integer`

func scanTransfer(rows pgx.Row) (t report.Transfer, err error) {
	err = rows.Scan(&t.ID, &t.Date, &t.Branch, &t.Source, &t.Reference, &t.BankID,
		&t.Bank, &t.Number, &t.Owner, &t.Amount, &t.AmountSource, &t.Status, &t.FileName, &t.Revision, &t.DateCorrected)
	return t, err
}

func (r *Repo) ListTransfers(ctx context.Context, f report.TransferFilter) (report.TransferPage, error) {
	rows, err := r.pool.Query(ctx, transferRows, f.From, f.Through, f.BranchID, report.TransferPageSize+1, f.Offset, nil)
	if err != nil {
		return report.TransferPage{}, err
	}
	defer rows.Close()
	out := report.TransferPage{Items: []report.Transfer{}}
	for rows.Next() {
		t, err := scanTransfer(rows)
		if err != nil {
			return report.TransferPage{}, err
		}
		if len(out.Items) == report.TransferPageSize {
			out.HasMore = true
			break
		}
		out.Items = append(out.Items, t)
	}
	return out, rows.Err()
}

func (r *Repo) StreamTransfers(ctx context.Context, f report.TransferFilter, header func([]report.TransferAccount) error, visit func(report.Transfer) error) error {
	tx, err := r.pool.BeginTx(ctx, pgx.TxOptions{AccessMode: pgx.ReadOnly, IsoLevel: pgx.RepeatableRead})
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	accounts, err := tx.Query(ctx, `
SELECT id::text, bank::text, nomor, nama_pemilik FROM bank_accounts ORDER BY bank, nama_pemilik, nomor`)
	if err != nil {
		return err
	}
	banks, err := pgx.CollectRows(accounts, pgx.RowToStructByPos[report.TransferAccount])
	if err != nil {
		return err
	}
	if err := header(banks); err != nil {
		return err
	}
	rows, err := tx.Query(ctx, transferRows, f.From, f.Through, f.BranchID, nil, int32(0), nil)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		row, err := scanTransfer(rows)
		if err != nil {
			return err
		}
		if err := visit(row); err != nil {
			return err
		}
	}
	return rows.Err()
}

func (r *Repo) TransferProof(ctx context.Context, id string) (key, mime string, err error) {
	err = r.pool.QueryRow(ctx, `SELECT storage_key, mime_type FROM payment_proofs
WHERE id = $1 AND purpose IN ('order_payment', 'deposit_topup', 'tempo_repayment')`, id).Scan(&key, &mime)
	if errors.Is(err, pgx.ErrNoRows) {
		err = report.ErrNotFound
	}
	return key, mime, err
}

func (r *Repo) CorrectTransfer(ctx context.Context, actor auth.Actor, id string, correction report.TransferCorrection) error {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)

	// Serialize edits and changes to OCR on this proof while reading its current values.
	var proofID string
	err = tx.QueryRow(ctx, `SELECT id FROM payment_proofs
WHERE id = $1 AND purpose IN ('order_payment', 'deposit_topup', 'tempo_repayment')
FOR UPDATE`, id).Scan(&proofID)
	if errors.Is(err, pgx.ErrNoRows) {
		return report.ErrNotFound
	}
	if err != nil {
		return err
	}
	current, err := scanTransfer(tx.QueryRow(ctx, transferRows, nil, nil, "", 1, 0, proofID))
	if err != nil {
		return err
	}
	if current.Revision != *correction.Revision {
		return report.ErrTransferCorrectionConflict
	}
	before := report.TransferSnapshot{Date: current.Date, Amount: current.Amount, Revision: current.Revision}
	after := before
	if correction.Date != nil && *correction.Date != current.Date {
		after.Date = *correction.Date
	} else {
		correction.Date = nil
	}
	if correction.Amount != nil && (current.Amount == nil || *correction.Amount != *current.Amount) {
		after.Amount = correction.Amount
	} else {
		correction.Amount = nil
	}
	if correction.Date == nil && correction.Amount == nil {
		return nil
	}
	after.Revision++
	if _, err := tx.Exec(ctx, `
INSERT INTO transfer_history_corrections (payment_proof_id, transfer_date, amount, revision)
VALUES ($1, $2::text::date, $3, $4)
ON CONFLICT (payment_proof_id) DO UPDATE SET
    transfer_date = COALESCE(EXCLUDED.transfer_date, transfer_history_corrections.transfer_date),
    amount = COALESCE(EXCLUDED.amount, transfer_history_corrections.amount),
    revision = EXCLUDED.revision`, proofID, correction.Date, correction.Amount, after.Revision); err != nil {
		return err
	}
	if err := auditpg.Insert(ctx, tx, audit.NewEntry(ctx, actor, audit.EntityTransferHistory, proofID, audit.ActionUpdate, before, after)); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func (r *Repo) TransferChanges(ctx context.Context, id string, before int) (report.TransferChanges, error) {
	if _, _, err := r.TransferProof(ctx, id); err != nil {
		return report.TransferChanges{}, err
	}
	rows, err := r.pool.Query(ctx, `
SELECT id::text, at, COALESCE(actor_nama, ''), "before", "after"
FROM audit_logs
WHERE entity = $1 AND entity_id = $2 AND action = $3
  AND ($4::integer = 0 OR ("after"->>'revision')::integer < $4)
ORDER BY ("after"->>'revision')::integer DESC
LIMIT $5`, audit.EntityTransferHistory, id, audit.ActionUpdate, before, report.TransferPageSize+1)
	if err != nil {
		return report.TransferChanges{}, err
	}
	items, err := pgx.CollectRows(rows, pgx.RowToStructByPos[report.TransferChange])
	if err != nil {
		return report.TransferChanges{}, err
	}
	out := report.TransferChanges{Items: items}
	if len(items) > report.TransferPageSize {
		out.Items = items[:report.TransferPageSize]
		out.NextBefore = out.Items[len(out.Items)-1].After.Revision
	}
	return out, nil
}
