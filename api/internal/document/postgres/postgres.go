// Package postgres adalah implementasi repository dokumen di PostgreSQL.
//
// Paket ini memegang SATU-SATUNYA jalur tulis ke tabel `documents` (Database.md
// §4.6) dan membaca snapshot pesanan/cabang/rekening yang dibutuhkan generator
// dokumen (SystemDesign.md §8). Membaca `orders`, `order_lines`, dan
// `branches` dari sini sah karena querynya terpisah dari repository pesanan —
// tidak ada ketergantungan paket antar-domain.
package postgres

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"sort"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/grahita/portal/api/internal/db/sqlc"
	"github.com/grahita/portal/api/internal/document"
	"github.com/grahita/portal/api/internal/platform/database"
	"github.com/grahita/portal/api/internal/platform/documentevents"
	"github.com/grahita/portal/api/internal/platform/pgtypes"
)

// Repo adalah repository dokumen berbasis sqlc.
type Repo struct {
	pool *database.Pool
	q    *sqlc.Queries
}

// New membuat repository dokumen.
func New(pool *database.Pool) *Repo { return &Repo{pool: pool, q: sqlc.New(pool)} }

// OrderForDocument membaca snapshot pesanan lengkap: header, identitas cabang,
// baris pesanan, dan rekening pembayaran AKTIF yang berlaku sekarang.
func (r *Repo) OrderForDocument(ctx context.Context, orderID string) (document.Order, error) {
	row, err := r.q.GetOrderForDocument(ctx, orderID)
	if errors.Is(err, pgx.ErrNoRows) {
		return document.Order{}, document.ErrNotFound
	}
	if err != nil {
		return document.Order{}, fmt.Errorf("query GetOrderForDocument: %w", err)
	}

	lines, err := r.q.ListOrderLines(ctx, orderID)
	if err != nil {
		return document.Order{}, fmt.Errorf("query ListOrderLines(dokumen): %w", err)
	}
	type historicalAccount struct{ ID, Bank, Owner, Number string }
	rekening := []historicalAccount{}
	if row.IsTempo {
		accounts, err := r.pool.Query(ctx, `SELECT ba.id::text,ba.bank::text,ba.nama_pemilik,ba.nomor
FROM branch_bank_accounts bba JOIN bank_accounts ba ON ba.id=bba.bank_account_id
WHERE bba.branch_id=$1 AND bba.is_allowed AND ba.is_active ORDER BY ba.bank,ba.id`, row.BranchID)
		if err != nil {
			return document.Order{}, fmt.Errorf("baca rekening Tempo: %w", err)
		}
		for accounts.Next() {
			var a historicalAccount
			if err := accounts.Scan(&a.ID, &a.Bank, &a.Owner, &a.Number); err != nil {
				accounts.Close()
				return document.Order{}, err
			}
			rekening = append(rekening, a)
		}
		if err := accounts.Err(); err != nil {
			accounts.Close()
			return document.Order{}, err
		}
		accounts.Close()
	}
	if row.Status == "done" && !row.IsTempo {
		var pointer *string
		var destinationJSON []byte
		var logOrderID, logResult *string
		if err := r.pool.QueryRow(ctx, `SELECT o.done_verification_log_id::text,v.destination_results,
 v.order_id::text,v.hasil::text
 FROM orders o LEFT JOIN verification_logs v ON v.id=o.done_verification_log_id
 WHERE o.id=$1`, orderID).Scan(&pointer, &destinationJSON, &logOrderID, &logResult); err != nil {
			return document.Order{}, fmt.Errorf("baca pointer verifikasi dokumen: %w", err)
		}
		if pointer == nil {
			return document.Order{}, fmt.Errorf("invariant dokumen: pesanan done tanpa pointer verifikasi")
		}
		if logOrderID == nil || *logOrderID != orderID || logResult == nil || *logResult != "cocok" {
			return document.Order{}, fmt.Errorf("invariant dokumen: pointer verifikasi bukan attempt sukses milik pesanan")
		}
		type destinationSnapshot struct {
			PaymentProofID            string `json:"payment_proof_id"`
			Status                    string `json:"status"`
			BankAccountID             string `json:"bank_account_id"`
			BankSnapshot              string `json:"bank_snapshot"`
			AccountOwnerSnapshot      string `json:"account_owner_snapshot"`
			AccountLastDigitsSnapshot string `json:"account_last_digits_snapshot"`
		}
		var snapshots []destinationSnapshot
		if err := json.Unmarshal(destinationJSON, &snapshots); err != nil {
			return document.Order{}, fmt.Errorf("invariant dokumen: destination_results rusak: %w", err)
		}
		proofRows, err := r.pool.Query(ctx, `SELECT id::text FROM payment_proofs WHERE order_id=$1 ORDER BY id`, orderID)
		if err != nil {
			return document.Order{}, fmt.Errorf("baca bukti dokumen: %w", err)
		}
		proofIDs := map[string]bool{}
		for proofRows.Next() {
			var proofID string
			if err := proofRows.Scan(&proofID); err != nil {
				proofRows.Close()
				return document.Order{}, fmt.Errorf("baca id bukti dokumen: %w", err)
			}
			proofIDs[proofID] = true
		}
		if err := proofRows.Err(); err != nil {
			proofRows.Close()
			return document.Order{}, fmt.Errorf("baca bukti dokumen: %w", err)
		}
		proofRows.Close()
		if len(snapshots) != len(proofIDs) {
			return document.Order{}, fmt.Errorf("invariant dokumen: snapshot tujuan tidak lengkap")
		}
		seenProof, seenAccount := map[string]bool{}, map[string]bool{}
		for _, snap := range snapshots {
			if snap.Status != "allowed" || snap.PaymentProofID == "" || !proofIDs[snap.PaymentProofID] || seenProof[snap.PaymentProofID] ||
				snap.BankAccountID == "" || strings.TrimSpace(snap.BankSnapshot) == "" ||
				strings.TrimSpace(snap.AccountOwnerSnapshot) == "" || strings.TrimSpace(snap.AccountLastDigitsSnapshot) == "" {
				return document.Order{}, fmt.Errorf("invariant dokumen: snapshot tujuan tidak valid")
			}
			seenProof[snap.PaymentProofID] = true
			var bankCode, number string
			if err := r.pool.QueryRow(ctx, `SELECT bank::text,nomor FROM bank_accounts WHERE id=$1`, snap.BankAccountID).Scan(&bankCode, &number); err != nil {
				return document.Order{}, fmt.Errorf("invariant dokumen: master rekening snapshot hilang: %w", err)
			}
			if bankCode != snap.BankSnapshot || !strings.HasSuffix(number, snap.AccountLastDigitsSnapshot) {
				return document.Order{}, fmt.Errorf("invariant dokumen: identitas rekening tidak cocok dengan snapshot")
			}
			if seenAccount[snap.BankAccountID] {
				continue
			}
			seenAccount[snap.BankAccountID] = true
			rekening = append(rekening, historicalAccount{ID: snap.BankAccountID, Bank: snap.BankSnapshot,
				Owner: snap.AccountOwnerSnapshot, Number: number})
		}
		sort.Slice(rekening, func(i, j int) bool {
			if rekening[i].Bank == rekening[j].Bank {
				return rekening[i].ID < rekening[j].ID
			}
			return rekening[i].Bank < rekening[j].Bank
		})
	}

	out := document.Order{
		ID:               row.ID,
		Nomor:            row.Nomor,
		Status:           row.Status,
		Versi:            int(row.Versi),
		BranchID:         row.BranchID,
		IsCNC:            row.IsCnc,
		IsTempo:          row.IsTempo,
		TempoInitialPaid: row.TempoInitialPaid,
		IsSertifikat:     row.IsSertifikat,
		Total:            row.Total,
		Catatan:          row.Catatan,
		Cabang: document.Cabang{
			Nama:    row.CabangNama,
			Kepala:  row.CabangKepala,
			Email:   row.CabangEmail,
			Telepon: row.CabangTelepon,
		},
	}
	if row.Tanggal != nil {
		out.Tanggal = *row.Tanggal
	}
	if row.TempoDueDate != nil {
		out.TempoDueDate = *row.TempoDueDate
	}
	// Charges are created by approval, not submission. Pending orders must
	// remain readable so List can return an empty document list and Ensure
	// can enforce ErrNotDone. Keep the charge invariant for approved invoices.
	if row.IsTempo && (row.Status == "approved_unpaid" || row.Status == document.StatusDone) {
		dueRows, err := r.pool.Query(ctx, `SELECT due_date,SUM(amount)::bigint
FROM tempo_charges WHERE order_id=$1 AND amount>0
GROUP BY due_date ORDER BY due_date`, orderID)
		if err != nil {
			return document.Order{}, fmt.Errorf("baca rincian jatuh tempo invoice: %w", err)
		}
		var totalCharges int64
		for dueRows.Next() {
			var part document.TempoDuePart
			if err := dueRows.Scan(&part.DueDate, &part.Amount); err != nil {
				dueRows.Close()
				return document.Order{}, fmt.Errorf("baca rincian jatuh tempo invoice: %w", err)
			}
			out.TempoDueParts = append(out.TempoDueParts, part)
			totalCharges += part.Amount
		}
		if err := dueRows.Err(); err != nil {
			dueRows.Close()
			return document.Order{}, fmt.Errorf("baca rincian jatuh tempo invoice: %w", err)
		}
		dueRows.Close()
		if totalCharges != out.Total {
			return document.Order{}, fmt.Errorf("invariant invoice Tempo: rincian jatuh tempo %d tidak sama dengan total %d", totalCharges, out.Total)
		}
	}

	out.Lines = make([]document.Line, 0, len(lines))
	for _, l := range lines {
		out.Lines = append(out.Lines, document.Line{
			LineNo:       int(l.LineNo),
			Jenis:        l.Jenis,
			Nama:         l.NamaSnapshot,
			NamaInstansi: l.NamaInstansi,
			Keterangan:   l.Keterangan,
			Qty:          int(l.Qty),
			HargaSatuan:  l.HargaSatuan,
			HargaDasar:   l.HargaDasar,
			Produksi:     l.Produksi,
			PI:           l.Pi,
			Express:      l.Express,
			BeaSPV:       l.BeaSpv,
			Subtotal:     l.Subtotal.Int64,
			SerialNumber: pgtypes.TextOr(l.SerialNumber),
		})
	}

	out.Rekening = make([]document.Rekening, 0, len(rekening))
	for _, b := range rekening {
		out.Rekening = append(out.Rekening, document.Rekening{
			Bank:     b.Bank,
			Nomor:    b.Number,
			AtasNama: b.Owner,
		})
	}
	return out, nil
}

// ListByOrder mengembalikan seluruh dokumen satu pesanan (semua versi).
func (r *Repo) ListByOrder(ctx context.Context, orderID string) ([]document.Document, error) {
	rows, err := r.q.ListDocumentsByOrder(ctx, orderID)
	if err != nil {
		return nil, fmt.Errorf("query ListDocumentsByOrder: %w", err)
	}
	out := make([]document.Document, 0, len(rows))
	for _, d := range rows {
		doc := toDocument(d.ID, d.OrderID, d.Jenis, int(d.Versi), d.StorageKey, d.UkuranByte, d.CreatedAt)
		doc.DeliveryNumber = d.DeliveryNumber
		out = append(out, doc)
	}
	return out, nil
}

// GetByID mengembalikan satu dokumen beserta pemilik pesanannya.
func (r *Repo) GetByID(ctx context.Context, id string) (document.Document, error) {
	row, err := r.q.GetDocument(ctx, id)
	if errors.Is(err, pgx.ErrNoRows) {
		return document.Document{}, document.ErrNotFound
	}
	if err != nil {
		return document.Document{}, fmt.Errorf("query GetDocument: %w", err)
	}
	doc := toDocument(row.ID, row.OrderID, row.Jenis, int(row.Versi), row.StorageKey, row.UkuranByte, row.CreatedAt)
	doc.BranchID = row.BranchID
	doc.OrderNomor = row.OrderNomor
	doc.DeliveryNumber = row.DeliveryNumber
	return doc, nil
}

// SaveAll menyimpan seluruh dokumen satu permintaan dalam SATU transaksi.
//
// Baris yang sudah ada TIDAK ditimpa (`ON CONFLICT DO NOTHING`), jadi render
// ulang idempoten: yang dikembalikan adalah baris final — baris baru yang baru
// saja dibuat, atau baris lama yang sudah ada. Bila satu baris gagal, seluruh
// transaksi batal sehingga tidak ada dokumen separuh jadi.
func (r *Repo) SaveAll(ctx context.Context, req document.SaveRequest) ([]document.Document, error) {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return nil, fmt.Errorf("mulai transaksi dokumen: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := r.q.WithTx(tx)

	out := make([]document.Document, 0, len(req.Docs))
	for _, d := range req.Docs {
		row, err := q.InsertDocument(ctx, sqlc.InsertDocumentParams{
			OrderID:        d.OrderID,
			Jenis:          sqlc.DocKind(d.Jenis),
			Versi:          int32(d.Versi),
			StorageKey:     d.StorageKey,
			UkuranByte:     pgtype.Int8{Int64: d.UkuranByte, Valid: true},
			DeliveryNumber: pgtypes.Text(d.DeliveryNumber),
		})
		if errors.Is(err, pgx.ErrNoRows) {
			// Bentrok dengan baris yang sudah ada: pakai baris lama itu.
			lama, err := q.GetDocumentByOrderJenisVersi(ctx, sqlc.GetDocumentByOrderJenisVersiParams{
				OrderID: d.OrderID,
				Jenis:   sqlc.DocKind(d.Jenis),
				Versi:   int32(d.Versi),
			})
			if errors.Is(err, pgx.ErrNoRows) {
				return nil, fmt.Errorf("dokumen %s versi %d hilang setelah konflik", d.Jenis, d.Versi)
			}
			if err != nil {
				return nil, fmt.Errorf("query GetDocumentByOrderJenisVersi: %w", err)
			}
			final := toDocument(lama.ID, lama.OrderID, lama.Jenis, int(lama.Versi), lama.StorageKey, lama.UkuranByte, lama.CreatedAt)
			final.BranchID = d.BranchID
			final.OrderNomor = d.OrderNomor
			final.DeliveryNumber = lama.DeliveryNumber
			out = append(out, final)
			continue
		}
		if err != nil {
			return nil, fmt.Errorf("query InsertDocument: %w", err)
		}
		final := toDocument(row.ID, row.OrderID, row.Jenis, int(row.Versi), row.StorageKey, row.UkuranByte, row.CreatedAt)
		final.BranchID = d.BranchID
		final.OrderNomor = d.OrderNomor
		final.DeliveryNumber = row.DeliveryNumber
		out = append(out, final)
	}

	// PostgreSQL delivers NOTIFY only after this transaction commits, so the
	// worker cannot announce files before their metadata is visible to the API.
	notified := make(map[string]bool)
	for _, d := range out {
		if notified[d.OrderID] {
			continue
		}
		if _, err := tx.Exec(ctx, "SELECT pg_notify($1, $2)", documentevents.Channel, d.OrderID); err != nil {
			return nil, fmt.Errorf("notify documents: %w", err)
		}
		notified[d.OrderID] = true
	}

	if err := tx.Commit(ctx); err != nil {
		return nil, fmt.Errorf("commit dokumen: %w", err)
	}
	return out, nil
}

// ListInvoices membaca riwayat invoice satu cabang (kartu F1-19): satu baris
// per dokumen invoice versi berapa pun + pesanan ber-nomor yang dokumennya
// belum ada. branch_id selalu dari SESI; dari/sampai menyaring tanggal bisnis
// pesanan secara inklusif.
//
// Membaca `orders` dari paket ini mengikuti pola yang sama dengan
// OrderForDocument: querynya milik paket ini dan tidak menimbulkan
// ketergantungan paket antar-domain (SystemDesign.md §2).
func (r *Repo) ListInvoices(ctx context.Context, branchID string, dari, sampai *time.Time) ([]document.InvoiceRow, error) {
	rows, err := r.q.ListInvoicesForBranch(ctx, sqlc.ListInvoicesForBranchParams{
		BranchID: branchID,
		Dari:     dari,
		Sampai:   sampai,
	})
	if err != nil {
		return nil, fmt.Errorf("query ListInvoicesForBranch: %w", err)
	}
	out := make([]document.InvoiceRow, 0, len(rows))
	for _, row := range rows {
		invoice := document.InvoiceRow{
			OrderID:    row.OrderID,
			Nomor:      row.Nomor,
			Status:     row.Status,
			Versi:      int(row.Versi),
			IsCNC:      row.IsCnc,
			IsTempo:    row.IsTempo,
			Total:      row.Total,
			JumlahItem: row.JumlahItem,
			UkuranByte: row.UkuranByte,
		}
		invoice.Tanggal = tanggalInvoice(row.Tanggal)
		if row.DokumenID != "" && row.VersiDokumen >= 0 {
			invoice.DokumenID = row.DokumenID
			versi := int(row.VersiDokumen)
			invoice.VersiDokumen = &versi
		}
		out = append(out, invoice)
	}
	return out, nil
}

// tanggalInvoice mengubah kolom date menjadi bentuk YYYY-MM-DD; kosong bila
// kolomnya NULL (draft tidak punya tanggal, BR-04).
func tanggalInvoice(t *time.Time) string {
	if t == nil {
		return ""
	}
	return t.Format(document.TanggalLayout)
}

// toDocument menyusun nilai domain dari kolom baris `documents`.
func toDocument(id, orderID, jenis string, versi int, storageKey string, ukuran int64, createdAt time.Time) document.Document {
	return document.Document{
		ID:         id,
		OrderID:    orderID,
		Jenis:      jenis,
		Versi:      versi,
		StorageKey: storageKey,
		UkuranByte: ukuran,
		CreatedAt:  createdAt.UTC(),
	}
}

// ReserveDeliveryNumber serializes reservations for one order before incrementing
// the shared monthly counter. The recipient is frozen when the number is assigned.
func (r *Repo) ReserveDeliveryNumber(ctx context.Context, orderID, recipient string) (string, string, error) {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return "", "", err
	}
	defer tx.Rollback(ctx)

	if _, err := tx.Exec(ctx, "SELECT id FROM orders WHERE id=$1 FOR UPDATE", orderID); err != nil {
		return "", "", err
	}
	var number, name string
	err = tx.QueryRow(ctx, "SELECT number, recipient FROM delivery_note_numbers WHERE order_id=$1", orderID).Scan(&number, &name)
	if err == nil {
		return number, name, nil
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return "", "", err
	}
	err = tx.QueryRow(ctx, `
        INSERT INTO delivery_note_counters (month, last_number)
        VALUES (date_trunc('month', wib_today()::timestamp)::date, 1)
        ON CONFLICT (month) DO UPDATE SET last_number = delivery_note_counters.last_number + 1
        WHERE delivery_note_counters.last_number < 999
        RETURNING to_char(month, 'YYYY-MM') || '-' || lpad(last_number::text, 3, '0')`).Scan(&number)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", "", document.ErrDeliveryNumberLimit
	}
	if err != nil {
		return "", "", err
	}
	if _, err := tx.Exec(ctx, "INSERT INTO delivery_note_numbers (order_id, number, recipient) VALUES ($1,$2,$3)",
		orderID, number, recipient); err != nil {
		return "", "", err
	}
	if err := tx.Commit(ctx); err != nil {
		return "", "", err
	}
	return number, recipient, nil
}
