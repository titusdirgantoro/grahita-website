package httpapi

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/grahita/portal/api/internal/datareset"
	dataresetpg "github.com/grahita/portal/api/internal/datareset/postgres"
	"github.com/grahita/portal/api/internal/platform/clock"
	"github.com/grahita/portal/api/internal/platform/mailer"
)

type resetTestMail struct{ message mailer.Message }

func (m *resetTestMail) Send(_ context.Context, message mailer.Message) error {
	m.message = message
	return nil
}

func (*resetTestMail) Health(context.Context) error { return nil }

func newResetTestServer(t *testing.T, f *pgFixture) (*httptest.Server, *resetTestMail, func()) {
	t.Helper()
	mail := &resetTestMail{}
	now := time.Now()
	clk := clock.Fixed(now)
	deps := f.deps
	deps.DataReset = datareset.NewService(dataresetpg.New(f.pool), mail, clk)
	srv := httptest.NewServer(NewRouter(deps))
	t.Cleanup(srv.Close)
	return srv, mail, func() { now = now.Add(time.Minute); clk.Set(now) }
}

func requestResetTestCode(t *testing.T, srv *httptest.Server, cookies []*http.Cookie, csrf, scope string, mail *resetTestMail) (string, string) {
	t.Helper()
	status, body, _ := apiReq(t, http.DefaultClient, http.MethodPost, srv.URL+"/api/v1/admin/settings/data-reset/code",
		fmt.Sprintf(`{"scope":%q}`, scope), cookies, csrf)
	if status != http.StatusCreated {
		t.Fatalf("permintaan kode: %d %v", status, body)
	}
	result := dataObj(body)
	id, _ := result["id"].(string)
	if len(id) != 36 || result["scope"] != scope || result["expires_at"] == nil || result["code"] != nil {
		t.Fatal("respons permintaan kode tidak sesuai")
	}
	if len(mail.message.To) != 1 || mail.message.To[0] != "rina@example.test" {
		t.Fatal("kode harus dikirim ke email Superadmin yang meminta")
	}
	_, tail, found := strings.Cut(mail.message.Text, "Kode verifikasi Anda ")
	code, _, _ := strings.Cut(tail, "\n")
	if !found || len(code) != 14 || strings.Contains(fmt.Sprint(body), code) {
		t.Fatal("kode harus tersedia melalui email saja")
	}
	return id, code
}

func confirmResetTestCode(t *testing.T, srv *httptest.Server, cookies []*http.Cookie, csrf, id, code string) (int, map[string]any) {
	t.Helper()
	status, body, _ := apiReq(t, http.DefaultClient, http.MethodPost, srv.URL+"/api/v1/admin/settings/data-reset/confirm",
		fmt.Sprintf(`{"id":%q,"code":%q}`, id, code), cookies, csrf)
	return status, body
}

func TestPGResetDataTransactionsAndMaster(t *testing.T) {
	f := newPGFixture(t)
	srv, mail, nextCode := newResetTestServer(t, f)
	ctx := context.Background()
	jadikanCNC(t, f, f.branchA)
	branch, branchCSRF := pgLogin(t, f.srv, "a@example.test", "rahasia123")
	kreditCabang(t, f, branch, branchCSRF, 80000, "reset-data-fixture")
	if _, err := f.pool.Exec(ctx, `INSERT INTO orders (branch_id) VALUES ($1)`, f.branchA); err != nil {
		t.Fatal(err)
	}
	if _, err := f.pool.Exec(ctx, `INSERT INTO products (nama) VALUES ('Produk Simulasi')`); err != nil {
		t.Fatal(err)
	}
	if _, err := f.pool.Exec(ctx, `INSERT INTO settings (key, value) VALUES ('biaya_packaging', '12345')
ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`); err != nil {
		t.Fatal(err)
	}
	admin, csrf := pgLogin(t, srv, "rina@example.test", "rahasia123")
	otherSession, otherCSRF := pgLogin(t, srv, "rina@example.test", "rahasia123")
	manager, managerCSRF := pgLogin(t, srv, "budi@example.test", "rahasia123")
	status, _, _ := apiReq(t, http.DefaultClient, http.MethodPost, srv.URL+"/api/v1/admin/settings/data-reset/code",
		`{"scope":"all"}`, manager, managerCSRF)
	if status != http.StatusForbidden {
		t.Fatalf("Manager harus ditolak, dapat %d", status)
	}
	id, code := requestResetTestCode(t, srv, admin, csrf, "master", mail)
	status, _, _ = apiReq(t, http.DefaultClient, http.MethodPost, srv.URL+"/api/v1/admin/settings/data-reset/code",
		`{"scope":"transactions"}`, admin, csrf)
	if status != http.StatusTooManyRequests {
		t.Fatalf("kode berulang harus dibatasi, dapat %d", status)
	}
	status, _ = confirmResetTestCode(t, srv, otherSession, otherCSRF, id, code)
	if status != http.StatusBadRequest {
		t.Fatalf("sesi lain harus ditolak, dapat %d", status)
	}
	status, body := confirmResetTestCode(t, srv, admin, csrf, id, code)
	if status != http.StatusConflict || errCode(body) != "DATA_RESET_MASTER_IN_USE" {
		t.Fatalf("master yang dipakai transaksi harus dilindungi, dapat %d %v", status, body)
	}

	nextCode()
	id, code = requestResetTestCode(t, srv, admin, csrf, "transactions", mail)
	status, _ = confirmResetTestCode(t, srv, admin, csrf, id, strings.ToLower(strings.ReplaceAll(code, "-", "")))
	if status != http.StatusOK {
		t.Fatalf("reset transaksi harus 200, dapat %d", status)
	}
	for _, query := range []string{
		`SELECT count(*) FROM orders`, `SELECT count(*) FROM payment_proofs`,
		`SELECT count(*) FROM branch_deposit_transactions`, `SELECT count(*) FROM branch_deposit_accounts`,
	} {
		if n := hitungSQL(t, f, query); n != 0 {
			t.Fatalf("transaksi tersisa untuk %s: %d", query, n)
		}
	}
	if hitungSQL(t, f, `SELECT count(*) FROM branches`) == 0 || hitungSQL(t, f, `SELECT count(*) FROM products`) == 0 {
		t.Fatal("reset transaksi menghapus master")
	}
	status, _ = confirmResetTestCode(t, srv, admin, csrf, id, code)
	if status != http.StatusOK || hitungSQL(t, f, `SELECT count(*) FROM audit_logs WHERE entity='data_reset'`) != 1 {
		t.Fatal("konfirmasi ulang harus mengembalikan hasil tanpa reset kedua")
	}

	nextCode()
	id, code = requestResetTestCode(t, srv, admin, csrf, "master", mail)
	status, body = confirmResetTestCode(t, srv, admin, csrf, id, code)
	if status != http.StatusOK {
		t.Fatalf("reset master setelah transaksi kosong harus 200, dapat %d %v", status, body)
	}
	for _, query := range []string{
		`SELECT count(*) FROM branches`, `SELECT count(*) FROM branch_users`,
		`SELECT count(*) FROM products`, `SELECT count(*) FROM bank_accounts`,
	} {
		if n := hitungSQL(t, f, query); n != 0 {
			t.Fatalf("master tersisa untuk %s: %d", query, n)
		}
	}
	status, _, _ = apiReq(t, http.DefaultClient, http.MethodGet, srv.URL+"/api/v1/auth/me", "", admin, "")
	if status != http.StatusOK || hitungSQL(t, f, `SELECT count(*) FROM settings WHERE key='biaya_packaging' AND value='12345'`) != 1 {
		t.Fatal("akun admin, sesi dan pengaturan harus tetap siap dipakai")
	}
}

func TestPGResetDataBothRejectsExhaustedCode(t *testing.T) {
	f := newPGFixture(t)
	srv, mail, nextCode := newResetTestServer(t, f)
	ctx := context.Background()
	if _, err := f.pool.Exec(ctx, `INSERT INTO orders (branch_id) VALUES ($1)`, f.branchA); err != nil {
		t.Fatal(err)
	}
	admin, csrf := pgLogin(t, srv, "rina@example.test", "rahasia123")
	id, code := requestResetTestCode(t, srv, admin, csrf, "all", mail)
	for range datareset.MaxAttempts {
		status, _ := confirmResetTestCode(t, srv, admin, csrf, id, "0000-0000-0000")
		if status != http.StatusBadRequest {
			t.Fatalf("kode salah harus 400, dapat %d", status)
		}
	}
	status, _ := confirmResetTestCode(t, srv, admin, csrf, id, code)
	if status != http.StatusBadRequest || hitungSQL(t, f, `SELECT count(*) FROM orders`) != 1 {
		t.Fatal("kode tidak boleh dipakai setelah lima percobaan salah")
	}
	nextCode()
	id, code = requestResetTestCode(t, srv, admin, csrf, "all", mail)
	status, body := confirmResetTestCode(t, srv, admin, csrf, id, code)
	if status != http.StatusOK || hitungSQL(t, f, `SELECT count(*) FROM orders`) != 0 || hitungSQL(t, f, `SELECT count(*) FROM branches`) != 0 {
		t.Fatalf("reset gabungan gagal: %d %v", status, body)
	}
}
