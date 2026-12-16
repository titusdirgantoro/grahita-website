package postgres

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/grahita/portal/api/internal/datareset"
	"github.com/grahita/portal/api/internal/platform/jobs"
)

const transactionTables = `branch_deposit_accounts, branch_deposit_transactions, cnc_reminders,
delivery_note_numbers, deposit_allocations, deposit_topups, deposit_verification_logs, documents,
email_outbox, invoice_revision_requests, invoice_revisions, order_events, order_lines, orders,
payment_ai_assessments, payment_proof_economic_decisions, payment_proofs, push_queue, report_jobs, result_files, result_groups, result_imports, result_reminders, result_rows, tempo_adjustments,
tempo_allocations, tempo_charges, tempo_conversion_payments, tempo_credit_entries, tempo_hold_grace,
tempo_receipts, tempo_reminders, tempo_statement_lines, tempo_statements, transfer_history_corrections,
verification_deposit_sources, verification_logs, verification_proof_splits`

var transactionJobKinds = []string{
	jobs.KindRenderDokumen, jobs.KindRevisiInvoice, jobs.KindReportXLSX, jobs.KindOCRBukti,
}

func resetData(ctx context.Context, tx pgx.Tx, scope datareset.Scope) error {
	if scope != datareset.Transactions && scope != datareset.Master && scope != datareset.All {
		return datareset.ErrScope
	}
	if err := lockTransactionReset(ctx, tx); err != nil {
		return err
	}
	if scope != datareset.Transactions {
		if _, err := tx.Exec(ctx, `LOCK TABLE bank_accounts, branch_bank_accounts, branch_prices,
branch_tariff_versions, branch_users, branches, master_import_apply_changes, master_import_apply_runs,
master_import_artifacts, master_import_attempts, master_import_identities, master_import_preview_items,
password_reset_tokens, product_variants, products, registration_tokens, sessions IN ACCESS EXCLUSIVE MODE NOWAIT`); err != nil {
			return resetBusy(err)
		}
	}
	if scope == datareset.Master {
		var inUse bool
		err := tx.QueryRow(ctx, `SELECT EXISTS (
    SELECT 1 FROM orders
    UNION ALL SELECT 1 FROM payment_proofs
    UNION ALL SELECT 1 FROM branch_deposit_transactions
    UNION ALL SELECT 1 FROM branch_deposit_accounts WHERE balance <> 0 OR journal_version <> 0
    UNION ALL SELECT 1 FROM tempo_receipts
    UNION ALL SELECT 1 FROM tempo_credit_entries
    UNION ALL SELECT 1 FROM tempo_charges
    UNION ALL SELECT 1 FROM tempo_hold_grace
    UNION ALL SELECT 1 FROM tempo_reminders
    UNION ALL SELECT 1 FROM tempo_statements
    UNION ALL SELECT 1 FROM report_jobs
    UNION ALL SELECT 1 FROM result_imports
    UNION ALL SELECT 1 FROM email_outbox WHERE jenis NOT IN ('reset_password','undangan_admin')
)`).Scan(&inUse)
		if err != nil {
			return err
		}
		if inUse {
			return datareset.ErrMasterInUse
		}
	}
	if scope != datareset.Master {
		if err := resetTransactions(ctx, tx); err != nil {
			return err
		}
	}
	if scope != datareset.Transactions {
		return resetMaster(ctx, tx)
	}
	return nil
}

func lockTransactionReset(ctx context.Context, tx pgx.Tx) error {
	// Setelah lock ini, worker River tidak dapat memulai job baru hingga reset selesai.
	if _, err := tx.Exec(ctx, `LOCK TABLE river_job IN EXCLUSIVE MODE NOWAIT`); err != nil {
		return resetBusy(err)
	}
	var busy bool
	err := tx.QueryRow(ctx, `SELECT EXISTS (
    SELECT 1 FROM river_job WHERE state = 'running'
    AND (kind = ANY($1::text[]) OR kind IN ('tempo_daily','email_outbox_pindai','backup_jadwal','portal_push'))
)`, transactionJobKinds).Scan(&busy)
	if err != nil {
		return err
	}
	if busy {
		return datareset.ErrBusy
	}
	_, err = tx.Exec(ctx, "LOCK TABLE "+transactionTables+" IN ACCESS EXCLUSIVE MODE NOWAIT")
	return resetBusy(err)
}

func resetTransactions(ctx context.Context, tx pgx.Tx) error {
	// Antrian yang belum berjalan kehilangan referensinya ketika transaksi dihapus.
	if _, err := tx.Exec(ctx, `DELETE FROM river_job WHERE kind = ANY($1::text[])`, transactionJobKinds); err != nil {
		return err
	}
	// email_outbox mereferensikan orders, sedangkan email akses akun perlu dipertahankan.
	if _, err := tx.Exec(ctx, `CREATE TEMP TABLE saved_account_emails ON COMMIT DROP AS
SELECT * FROM email_outbox WHERE order_id IS NULL AND jenis IN ('reset_password','undangan_admin')`); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, "TRUNCATE TABLE "+transactionTables+" RESTRICT"); err != nil {
		return err
	}
	_, err := tx.Exec(ctx, `INSERT INTO email_outbox SELECT * FROM saved_account_emails`)
	return err
}

func resetMaster(ctx context.Context, tx pgx.Tx) error {
	_, err := tx.Exec(ctx, `
DELETE FROM email_outbox e WHERE e.jenis = 'reset_password'
    AND EXISTS (SELECT 1 FROM branch_users u WHERE u.email = ANY(e.to_addr::citext[]))
    AND NOT EXISTS (SELECT 1 FROM admin_users a WHERE a.email = ANY(e.to_addr::citext[]));
DELETE FROM password_reset_tokens WHERE actor_kind = 'branch';
DELETE FROM sessions WHERE actor_kind = 'branch';
DELETE FROM registration_tokens;
DELETE FROM branch_users;
DELETE FROM branch_deposit_accounts;
DELETE FROM branch_bank_accounts;
DELETE FROM branch_prices;
DELETE FROM branch_tariff_versions;
DELETE FROM product_variants;
DELETE FROM master_import_identities;
DELETE FROM master_import_apply_changes;
DELETE FROM master_import_apply_runs;
DELETE FROM master_import_preview_items;
DELETE FROM master_import_attempts;
DELETE FROM master_import_artifacts;
DELETE FROM products;
DELETE FROM bank_accounts;
DELETE FROM branches;`)
	return err
}
