package httpapi

import (
	"fmt"
	"net/http"
	"testing"
	"time"

	"github.com/grahita/portal/api/internal/auth"
	"github.com/grahita/portal/api/internal/document"
	"github.com/grahita/portal/api/internal/order"
	"github.com/grahita/portal/api/internal/platform/clock"
)

func TestPGTempoDepositCapacityAndConversion(t *testing.T) {
	frozen := clock.Fixed(time.Date(2026, 12, 5, 2, 0, 0, 0, time.UTC))
	f := newPGFixture(t, pgFixtureClock{orders: frozen, receivables: frozen})
	ctx := t.Context()
	cookies, csrf := pgLogin(t, f.srv, "a@example.test", "rahasia123")
	admin, adminCSRF := pgLogin(t, f.srv, "rina@example.test", "rahasia123")
	actor := auth.Actor{Kind: auth.KindBranch, Role: auth.RoleBranch, UserID: f.userA, BranchID: f.branchA}
	draft := func() string {
		t.Helper()
		return buatDraftHTTP(t, f, cookies, csrf, produkKode(t, f, "P-01"), 1)["id"].(string)
	}
	first, second := draft(), draft()
	var total, version int64
	if err := f.pool.QueryRow(ctx, "SELECT total FROM orders WHERE id=$1", first).Scan(&total); err != nil || total < 1000 {
		t.Fatalf("total draft: %d / %v", total, err)
	}
	if _, err := f.pool.Exec(ctx, "UPDATE branches SET is_tempo=true,tanggal_bayar=5,tempo_monthly_limit=$2 WHERE id=$1", f.branchA, total-1000); err != nil {
		t.Fatal(err)
	}
	seedSaldoDeposit(t, f, f.branchA, 1000)
	if err := f.pool.QueryRow(ctx, "SELECT journal_version FROM branch_deposit_accounts WHERE branch_id=$1", f.branchA).Scan(&version); err != nil {
		t.Fatal(err)
	}
	if _, err := f.deps.Orders.Submit(ctx, actor, first, order.SubmitInput{PaymentMode: "tempo"}); err == nil {
		t.Fatal("pesanan melebihi plafon lolos tanpa Deposit")
	}
	if _, err := f.deps.Orders.Submit(ctx, actor, first, order.SubmitInput{
		PaymentMode: "tempo", TempoDepositAmount: 1000, ExpectedJournalVersion: &version,
	}); err != nil {
		t.Fatalf("Deposit + Tempo: %v", err)
	}
	if _, err := f.deps.Orders.Submit(ctx, actor, second, order.SubmitInput{PaymentMode: "tempo"}); err == nil {
		t.Fatal("pesanan pending belum mencadangkan plafon")
	}
	base := f.srv.URL + "/api/v1/admin/orders/"
	code, body, _ := apiReq(t, http.DefaultClient, http.MethodPost, base+first+"/approve-tempo", "{}", admin, adminCSRF)
	if code != http.StatusOK {
		t.Fatalf("persetujuan Tempo campuran: %d %v", code, body)
	}
	var paid, remaining, balance int64
	if err := f.pool.QueryRow(ctx, `SELECT o.tempo_paid_amount,c.amount-c.paid_amount,
 (SELECT balance FROM branch_deposit_accounts WHERE branch_id=o.branch_id)
 FROM orders o JOIN tempo_charges c ON c.order_id=o.id WHERE o.id=$1`, first).Scan(&paid, &remaining, &balance); err != nil ||
		paid != 1000 || remaining != total-1000 || balance != 0 {
		t.Fatalf("saldo, piutang, atau pembayaran awal salah: %d %d %d / %v", paid, remaining, balance, err)
	}

	transfer := tempoSubmitted(t, f, "2026-11-25", 100000)
	if _, err := f.pool.Exec(ctx, "UPDATE orders SET is_tempo=false,tanggal_bayar_snapshot=NULL WHERE id=$1", transfer); err != nil {
		t.Fatal(err)
	}
	var proof string
	if err := f.pool.QueryRow(ctx, `INSERT INTO payment_proofs
(order_id,branch_id,purpose,storage_key,nama_file,mime_type,ukuran_byte,sha256,uploaded_by_kind)
VALUES($1,$2,'order_payment','test/convert.jpg','convert.jpg','image/jpeg',1,digest('konversi','sha256'),'branch')
RETURNING id`, transfer, f.branchA).Scan(&proof); err != nil {
		t.Fatal(err)
	}
	payload := fmt.Sprintf(`{"reason":"Dana awal sudah cocok","payments":[{"proof_id":%q,"bank_account_id":%q,"amount":50000}]}`, proof, f.bankDefault)
	code, body, _ = apiReq(t, http.DefaultClient, http.MethodPost, base+transfer+"/convert-tempo", payload, admin, adminCSRF)
	if code != http.StatusConflict || kodeErrorVerifikasi(body) != "TEMPO_MONTHLY_LIMIT" {
		t.Fatalf("konversi harus mengikuti plafon bulan konversi: %d %v", code, body)
	}
	if _, err := f.pool.Exec(ctx, "UPDATE branches SET tempo_monthly_limit=0 WHERE id=$1", f.branchA); err != nil {
		t.Fatal(err)
	}
	code, body, _ = apiReq(t, http.DefaultClient, http.MethodPost, base+transfer+"/convert-tempo", payload, admin, adminCSRF)
	if code != http.StatusOK || dataMap(t, body)["financed_amount"] != float64(50000) {
		t.Fatalf("konversi Rp50.000: %d %v", code, body)
	}
	code, body, _ = apiReq(t, http.DefaultClient, http.MethodPost, base+transfer+"/convert-tempo", payload, admin, adminCSRF)
	if code != http.StatusConflict {
		t.Fatalf("pengulangan konversi: %d %v", code, body)
	}
	docs, err := f.documents.Ensure(ctx, transfer)
	if err != nil {
		t.Fatalf("dokumen pesanan yang dialihkan: %v", err)
	}
	var delivery string
	for _, doc := range docs {
		if doc.Jenis == document.JenisInvoicePDF {
			continue
		}
		if delivery != "" && delivery != doc.DeliveryNumber {
			t.Fatalf("nomor PDF/XLSX berbeda: %q, %q", delivery, doc.DeliveryNumber)
		}
		delivery = doc.DeliveryNumber
	}
	if len(docs) != 3 || len(delivery) != len("YYYY-MM-XXX") {
		t.Fatalf("nomor Surat Jalan terbit salah: %q, dokumen %d", delivery, len(docs))
	}
	var period string
	var audited int64
	if err := f.pool.QueryRow(ctx, `SELECT o.tempo_period_date::text,c.amount-c.paid_amount,
(SELECT count(*) FROM audit_logs WHERE entity_id=o.id AND action='tempo_convert')
FROM orders o JOIN tempo_charges c ON c.order_id=o.id WHERE o.id=$1`, transfer).Scan(&period, &remaining, &audited); err != nil ||
		period != "2026-12-05" || remaining != 50000 || audited != 1 {
		t.Fatalf("konversi belum konsisten: period=%s sisa=%d audit=%d err=%v", period, remaining, audited, err)
	}
}

func TestPGReportingCabangMembatasiDaftarDanUnduhan(t *testing.T) {
	l := newLaporanPG(t)
	for i, branch := range []string{l.branchA, l.branchB} {
		l.seedPesanan(t, pesananLaporan{
			BranchID: branch, Nomor: fmt.Sprintf("2026-12-%02d", i+1), Tanggal: "2026-12-01", Status: "submitted",
			Baris: []barisLaporan{{Jenis: "product", Nama: "Produk Contoh", Qty: 1, Harga: 100000,
				ProductID: l.produkA(t), Serial: l.serialBaru()}},
		})
	}
	a, csrf := pgLogin(t, l.srv, "a@example.test", "rahasia123")
	b, _ := pgLogin(t, l.srv, "b@example.test", "rahasia123")
	base := l.srv.URL + "/api/v1/reports"
	code, body, _ := apiReq(t, http.DefaultClient, http.MethodGet, base+"/order-lines?cabang="+l.branchB, "", a, "")
	if code != http.StatusOK {
		t.Fatalf("list: %d %v", code, body)
	}
	items := dataMap(t, body)["items"].([]any)
	if len(items) != 1 || items[0].(map[string]any)["branch_id"] != l.branchA {
		t.Fatalf("cakupan daftar salah: %v", items)
	}
	code, body, _ = apiReq(t, http.DefaultClient, http.MethodPost, base+"/export", fmt.Sprintf(`{"cabang":[%q]}`, l.branchB), a, csrf)
	if code != http.StatusAccepted {
		t.Fatalf("job export: %d %v", code, body)
	}
	id := dataMap(t, body)["id"].(string)
	job, err := l.svc.Jalankan(t.Context(), id)
	if err != nil || job.JumlahBaris != 1 || job.BranchID != l.branchA {
		t.Fatalf("hasil file tidak dipagari cabang: %+v %v", job, err)
	}
	for _, suffix := range []string{"", "/download"} {
		code, body, _ := apiReq(t, http.DefaultClient, http.MethodGet, base+"/export/"+id+suffix, "", b, "")
		if code != http.StatusNotFound {
			t.Fatalf("akses ekspor cabang lain %s: %d %v", suffix, code, body)
		}
	}
	code, body, _ = apiReq(t, http.DefaultClient, http.MethodGet, base+"/export/"+id+"/download", "", a, "")
	if code != http.StatusOK {
		t.Fatalf("akses cabang sendiri: %d %v", code, body)
	}
}
