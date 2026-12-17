package httpapi

import (
	"bytes"
	"errors"
	"strings"
	"testing"

	"github.com/xuri/excelize/v2"

	"github.com/grahita/portal/api/internal/auth"
	"github.com/grahita/portal/api/internal/catalog"
	catalogpg "github.com/grahita/portal/api/internal/catalog/postgres"
	"github.com/grahita/portal/api/internal/order"
	orderpg "github.com/grahita/portal/api/internal/order/postgres"
	"github.com/grahita/portal/api/internal/platform/storage"
	"github.com/grahita/portal/api/internal/report"
	reportpg "github.com/grahita/portal/api/internal/report/postgres"
	"github.com/grahita/portal/api/internal/results"
	"github.com/grahita/portal/api/internal/settings"
	settingspg "github.com/grahita/portal/api/internal/settings/postgres"
)

func resultExcel(t *testing.T, title string, rows [][]any) *bytes.Buffer {
	t.Helper()
	f := excelize.NewFile()
	t.Cleanup(func() { _ = f.Close() })
	if err := f.SetCellValue("Sheet1", "A1", title); err != nil {
		t.Fatal(err)
	}
	for i, row := range append([][]any{{"no", "NAMA", "INSTANSI", "KODE HASIL", "KODE CABANG"}}, rows...) {
		cell, err := excelize.CoordinatesToCellName(1, i+2)
		if err != nil {
			t.Fatal(err)
		}
		if err := f.SetSheetRow("Sheet1", cell, &row); err != nil {
			t.Fatal(err)
		}
	}
	buffer, err := f.WriteToBuffer()
	if err != nil {
		t.Fatal(err)
	}
	return buffer
}

func TestPGResultsImportAndDraft(t *testing.T) {
	f := newPGFixture(t)
	ctx := t.Context()
	admin := auth.Actor{UserID: f.adminSA, Kind: auth.KindAdmin, Role: auth.RoleSuperadmin}
	manager := auth.Actor{UserID: f.adminMgr, Kind: auth.KindAdmin, Role: auth.RoleManager}
	a := auth.Actor{UserID: f.userA, BranchID: f.branchA, Kind: auth.KindBranch, Role: auth.RoleBranch}
	b := auth.Actor{UserID: f.userB, BranchID: f.branchB, Kind: auth.KindBranch, Role: auth.RoleBranch}

	store := storage.NewMemory("https://files.example.test")
	svc := results.New(f.pool, store, "https://branch.example.test", "https://admin.example.test")
	if _, err := f.pool.Exec(ctx, `UPDATE branches SET kode=CASE WHEN id=$1 THEN 'BDG' ELSE 'JKT' END
		WHERE id IN ($1,$2)`, f.branchA, f.branchB); err != nil {
		t.Fatal(err)
	}
	insertProduct(t, ctx, f.pool, "P-02", "Produk Individual", 200000)
	if _, err := f.pool.Exec(ctx, `UPDATE products p SET category_id=c.id, category_code='PG'
		FROM product_categories c
		WHERE (p.kode='P-01' AND c.nama='Klasikal') OR (p.kode='P-02' AND c.nama='Individual')`); err != nil {
		t.Fatal(err)
	}
	excel := resultExcel(t, "KLASIKAL", [][]any{
		{1, "Peserta A", "Sekolah A", "PG", "BDG"},
		{3, "Peserta B", "Sekolah A", "PG", "BDG"},
		{1, "Peserta C", "Sekolah A", "PG", "JKT"},
	})
	if _, err := svc.Import(ctx, manager, "uji.xlsx", bytes.NewReader(excel.Bytes()), 0); !errors.Is(err, results.ErrForbidden) {
		t.Fatalf("impor oleh Manager harus ditolak: %v", err)
	}
	imported, err := svc.Import(ctx, admin, "uji.xlsx", bytes.NewReader(excel.Bytes()), 0)
	if err != nil || imported.Rows != 3 || imported.Groups != 2 {
		t.Fatalf("hasil impor: %+v %v", imported, err)
	}
	if _, err := svc.Import(ctx, admin, "ulangan.xlsx", bytes.NewReader(excel.Bytes()), 0); !errors.Is(err, results.ErrConflict) {
		t.Fatalf("unggahan file sama tidak ditolak: %v", err)
	}
	if _, err := f.pool.Exec(ctx, `UPDATE result_imports SET deadline=(now() AT TIME ZONE 'Asia/Jakarta')::date-1
		WHERE id=$1`, imported.ID); err != nil {
		t.Fatal(err)
	}
	selected, err := svc.SelectedResults(ctx, a.BranchID, "", []string{"00000000-0000-4000-8000-000000000001"})
	if err != nil || len(selected) != 0 {
		t.Fatalf("hasil cabang tidak dikenal: %v %v", selected, err)
	}
	groups, err := svc.List(ctx, a, results.Filter{Limit: 100})
	if err != nil || len(groups) != 1 || groups[0].Qty != 2 || !groups[0].Overdue {
		t.Fatalf("hasil cabang tidak terisolasi: %+v %v", groups, err)
	}
	catalogService := catalog.NewService(catalogpg.New(f.pool))
	if err := catalogService.DeleteProduct(ctx, admin, groups[0].ProductID); !errors.Is(err, catalog.ErrProductUsed) {
		t.Fatalf("produk yang sudah ada di Upload Hasil harus dilindungi sebelum ada pesanan: %v", err)
	}
	orders := order.NewService(orderpg.New(f.pool), catalogService, settings.NewService(settingspg.New(f.pool)), order.WithResults(svc))
	if _, err := orders.CreateDraft(ctx, b, order.DraftInput{Lines: []order.LineInput{{ResultID: groups[0].ID}}}); !errors.Is(err, order.ErrResultUnavailable) {
		t.Fatalf("hasil cabang lain harus ditolak: %v", err)
	}
	draft, err := orders.CreateDraft(ctx, a, order.DraftInput{})
	if err != nil || len(draft.Lines) != 1 || draft.Lines[0].Qty != 2 || draft.Lines[0].ResultID != groups[0].ID {
		t.Fatalf("draft tidak membawa hasil lewat tenggat: %+v %v", draft, err)
	}
	if _, err := orders.CreateDraft(ctx, a, order.DraftInput{Lines: []order.LineInput{{ResultID: groups[0].ID}}}); !errors.Is(err, order.ErrResultUnavailable) {
		t.Fatalf("hasil tidak boleh dipakai dua kali: %v", err)
	}
	if _, err := svc.UploadPDF(ctx, manager, groups[0].ID, "resmi.pdf", 9, strings.NewReader("%PDF-1.7 ")); !errors.Is(err, results.ErrNotFound) {
		t.Fatalf("unggah PDF untuk draft harus ditolak: %v", err)
	}
	if err := orders.DeleteDraft(ctx, a, draft.ID); err != nil {
		t.Fatal(err)
	}
	if again, err := svc.List(ctx, a, results.Filter{Available: true, Limit: 100}); err != nil || len(again) != 1 || again[0].OrderStatus != "unordered" {
		t.Fatalf("hasil tidak tersedia kembali setelah hapus draft: %+v %v", again, err)
	}
	if _, err := f.pool.Exec(ctx, `UPDATE result_imports SET deadline=(now() AT TIME ZONE 'Asia/Jakarta')::date
		WHERE id=$1`, imported.ID); err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 2; i++ {
		if err := svc.Remind(ctx); err != nil {
			t.Fatal(err)
		}
	}
	var reminders int
	if err := f.pool.QueryRow(ctx, `SELECT count(*) FROM email_outbox WHERE jenis='hasil_reminder'`).Scan(&reminders); err != nil || reminders != 2 {
		t.Fatalf("pengingat per cabang harus idempoten: %d %v", reminders, err)
	}

	individual := resultExcel(t, "Individual", [][]any{
		{1, "Peserta A", "A", "PG", "BDG"},
		{2, "Peserta A", "B", "PG", "BDG"},
		{3, "Peserta B", "A", "PG", "BDG"},
	})
	second, err := svc.Import(ctx, admin, "individual.xlsx", individual, 5)
	if err != nil || second.Groups != 2 {
		t.Fatalf("hasil Individual harus dikelompokkan berdasarkan nama: %+v %v", second, err)
	}
}

func TestPGFinancialLedgerHasOpeningBalance(t *testing.T) {
	f := newPGFixture(t)
	ctx := t.Context()
	actor := auth.Actor{UserID: f.adminMgr, Kind: auth.KindAdmin, Role: auth.RoleManager}
	store := storage.NewMemory("")
	reporter := report.NewService(reportpg.New(f.pool, reportpg.WithJobQueue(f.jobs)), store)
	if _, err := f.pool.Exec(ctx, `INSERT INTO orders (branch_id, status, nomor, tanggal, is_tempo,
		tanggal_bayar_snapshot, tempo_due_date, tempo_approved_at, tempo_initial_paid, tempo_paid_amount, total)
		VALUES ($1,'approved_unpaid','TEST-HASIL-1','2026-11-25',true,1,'2026-12-01',
		        '2026-11-25 01:00:00+00',0,0,100000)`, f.branchA); err != nil {
		t.Fatal(err)
	}
	if _, err := f.pool.Exec(ctx, `INSERT INTO tempo_charges (branch_id, order_id, amount, due_date)
		SELECT branch_id, id, 100000, tempo_due_date FROM orders WHERE nomor='TEST-HASIL-1'`); err != nil {
		t.Fatal(err)
	}
	page, err := reporter.Ledger(ctx, actor, report.Filter{Dari: "2026-12-01", Sampai: "2026-12-31", Cabang: []string{f.branchA}})
	if err != nil || page.Tempo.Opening != 100000 || page.Tempo.Closing != 100000 || page.Total != 0 {
		t.Fatalf("saldo awal/akhir Tempo tidak sesuai: %+v %v", page, err)
	}
	job, err := reporter.Request(ctx, actor, report.Filter{Dari: "2026-12-01", Sampai: "2026-12-31", Cabang: []string{f.branchA}})
	if err != nil {
		t.Fatal(err)
	}
	saved, err := reporter.Jalankan(ctx, job.ID)
	if err != nil {
		t.Fatal(err)
	}
	object, err := store.Get(ctx, saved.StorageKey)
	if err != nil {
		t.Fatal(err)
	}
	defer object.Close()
	book, err := excelize.OpenReader(object)
	if err != nil {
		t.Fatal(err)
	}
	defer book.Close()
	for _, name := range []string{"Saldo Deposit", "Piutang Tempo"} {
		rows, err := book.GetRows(name)
		if err != nil || len(rows) != 3 || rows[1][2] != "Saldo awal" || rows[2][2] != "Saldo akhir" {
			t.Fatalf("lembar %s: %+v %v", name, rows, err)
		}
		if name == "Piutang Tempo" && rows[1][4] != "100000" {
			t.Fatalf("saldo awal di Excel: %v", rows[1])
		}
	}

}

func TestPGResultsDeliveryAndPush(t *testing.T) {
	f := newPGFixture(t)
	ctx := t.Context()
	admin := auth.Actor{UserID: f.adminSA, Kind: auth.KindAdmin, Role: auth.RoleSuperadmin}
	manager := auth.Actor{UserID: f.adminMgr, Kind: auth.KindAdmin, Role: auth.RoleManager}
	a := auth.Actor{UserID: f.userA, BranchID: f.branchA, Kind: auth.KindBranch, Role: auth.RoleBranch}
	b := auth.Actor{UserID: f.userB, BranchID: f.branchB, Kind: auth.KindBranch, Role: auth.RoleBranch}
	svc := results.New(f.pool, storage.NewMemory("https://files.example.test"), "https://branch.example.test", "https://admin.example.test")
	pgLogin(t, f.srv, "a@example.test", "rahasia123")
	pgLogin(t, f.srv, "budi@example.test", "rahasia123")
	if _, err := f.pool.Exec(ctx, `INSERT INTO push_subscriptions (session_id, endpoint, auth_key, public_key)
		SELECT id, 'https://fcm.googleapis.com/' || id::text, 'test-key', 'test-key' FROM sessions`); err != nil {
		t.Fatal(err)
	}
	if _, err := f.pool.Exec(ctx, `UPDATE branches SET kode='BDG' WHERE id=$1`, f.branchA); err != nil {
		t.Fatal(err)
	}
	if _, err := f.pool.Exec(ctx, `UPDATE products p SET category_id=c.id, category_code='PG'
		FROM product_categories c WHERE p.kode='P-01' AND c.nama='Klasikal'`); err != nil {
		t.Fatal(err)
	}
	excel := resultExcel(t, "Klasikal", [][]any{{1, "Peserta A", "Sekolah A", "PG", "BDG"}})
	uploaded, err := svc.Import(ctx, admin, "uji.xlsx", excel, 0)
	if err != nil {
		t.Fatal(err)
	}
	var groupID string
	if err := f.pool.QueryRow(ctx, `SELECT id::text FROM result_groups WHERE import_id=$1`, uploaded.ID).Scan(&groupID); err != nil {
		t.Fatal(err)
	}
	orderID := tempoSubmitted(t, f, "2026-11-25", 100000)
	if _, err := f.pool.Exec(ctx, `UPDATE orders SET status='done', verif_status='cocok',
		done_at=now(), tempo_approved_at=now(), tempo_paid_amount=total,
		tempo_due_date=(now() AT TIME ZONE 'Asia/Jakarta')::date+1 WHERE id=$1`, orderID); err != nil {
		t.Fatal(err)
	}
	if _, err := f.pool.Exec(ctx, `UPDATE result_groups SET order_id=$1 WHERE id=$2`, orderID, groupID); err != nil {
		t.Fatal(err)
	}
	pdf := "%PDF-1.7\n"
	file, err := svc.UploadPDF(ctx, manager, groupID, "resmi.pdf", int64(len(pdf)), strings.NewReader(pdf))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.Download(ctx, a, file.ID); !errors.Is(err, results.ErrNotFound) {
		t.Fatalf("PDF belum dikirim tetapi terlihat di cabang: %v", err)
	}
	if err := svc.SetRecipients(ctx, admin, results.Recipients{Results: []string{f.adminMgr}, Tempo: []string{f.adminSA}}); err != nil {
		t.Fatal(err)
	}
	recipients, err := svc.Recipients(ctx, admin)
	if err != nil || len(recipients.Results) != 1 || recipients.Results[0] != f.adminMgr || len(recipients.Tempo) != 1 {
		t.Fatalf("penerima email tidak tersimpan: %+v %v", recipients, err)
	}
	if err := svc.Send(ctx, manager, groupID); err != nil {
		t.Fatal(err)
	}
	var emails, attachments int
	if err := f.pool.QueryRow(ctx, `SELECT count(*), count(*) FILTER(WHERE jsonb_array_length(payload->'lampiran')=1)
		FROM email_outbox WHERE jenis='hasil_resmi'`).Scan(&emails, &attachments); err != nil || emails != 2 || attachments != 2 {
		t.Fatalf("PDF kecil harus dilampirkan terpisah untuk cabang dan admin: %d %d %v", emails, attachments, err)
	}
	if _, err := svc.Download(ctx, b, file.ID); !errors.Is(err, results.ErrNotFound) {
		t.Fatalf("akses ke PDF cabang lain terbuka: %v", err)
	}
	if url, err := svc.Download(ctx, a, file.ID); err != nil || !strings.HasPrefix(url, "https://files.example.test/") {
		t.Fatalf("cabang tidak dapat membuka PDF: %q %v", url, err)
	}
	if err := svc.Send(ctx, manager, groupID); !errors.Is(err, results.ErrConflict) {
		t.Fatalf("email yang masih antre boleh diduplikasi: %v", err)
	}
	if _, err := f.pool.Exec(ctx, `UPDATE email_outbox SET status='failed' WHERE id=(SELECT latest_email_id FROM result_groups WHERE id=$1)`, groupID); err != nil {
		t.Fatal(err)
	}
	if err := svc.Send(ctx, manager, groupID); err != nil {
		t.Fatalf("email gagal perlu dapat dikirim ulang: %v", err)
	}
	if _, err := f.pool.Exec(ctx, `UPDATE email_outbox SET status='sent', sent_at=now()
		WHERE id=(SELECT latest_email_id FROM result_groups WHERE id=$1)`, groupID); err != nil {
		t.Fatal(err)
	}
	var ready, sent int
	if err := f.pool.QueryRow(ctx, `SELECT count(*) FILTER (WHERE event_key LIKE 'result:ready:%'),
		count(*) FILTER (WHERE event_key LIKE 'result:sent:%') FROM push_queue`).Scan(&ready, &sent); err != nil || ready != 1 || sent != 1 {
		t.Fatalf("antrean push hasil: siap=%d terkirim=%d err=%v", ready, sent, err)
	}
}
