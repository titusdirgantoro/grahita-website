package httpapi

import (
	"net/http"
	"strings"
	"testing"
)

// Reading pending Tempo documents must not require a charge that is created
// only by approval. Generation remains forbidden, and approved invoices still
// fail closed when their charge total is inconsistent.
func TestPGPendingTempoDocumentsBeforeAndAfterApproval(t *testing.T) {
	f := newPGFixture(t)
	ctx := t.Context()
	if _, err := f.pool.Exec(ctx, `UPDATE branches SET is_tempo=true,tanggal_bayar=5 WHERE id=$1`, f.branchA); err != nil {
		t.Fatal(err)
	}
	own, ownCSRF := pgLogin(t, f.srv, "a@example.test", "rahasia123")
	other, _ := pgLogin(t, f.srv, "b@example.test", "rahasia123")
	admin, csrf := pgLogin(t, f.srv, "rina@example.test", "rahasia123")
	id := buatDraftHTTP(t, f, own, ownCSRF, produkKode(t, f, "P-01"), 1)["id"].(string)
	resp, submitted := multipartSubmit(t, f.srv.URL+"/api/v1/orders/"+id+"/submit", own, ownCSRF, nil, "", "tempo")
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("submit Tempo: %d %+v", resp.StatusCode, submitted)
	}
	branchURL := f.srv.URL + "/api/v1/orders/" + id + "/documents"
	adminURL := f.srv.URL + "/api/v1/admin/orders/" + id + "/documents"
	for _, tc := range []struct {
		name, url string
		cookies   []*http.Cookie
		want      int
	}{
		{"owner", branchURL, own, http.StatusOK}, {"admin", adminURL, admin, http.StatusOK}, {"other branch", branchURL, other, http.StatusNotFound},
	} {
		status, body, _ := apiReq(t, http.DefaultClient, http.MethodGet, tc.url, "", tc.cookies, "")
		if status != tc.want {
			t.Fatalf("pending %s: %d %+v", tc.name, status, body)
		}
		if tc.want == http.StatusOK {
			rows, ok := body["data"].([]any)
			if !ok || len(rows) != 0 {
				t.Fatalf("pending list must be empty array: %+v", body)
			}
		}
	}
	status, body, _ := apiReq(t, http.DefaultClient, http.MethodPost, adminURL, `{}`, admin, csrf)
	if status != http.StatusConflict {
		t.Fatalf("pending generation must be 409, got %d %+v", status, body)
	}
	var charges, docs, jobs int
	if err := f.pool.QueryRow(ctx, `SELECT
 (SELECT count(*) FROM tempo_charges WHERE order_id=$1::uuid),
 (SELECT count(*) FROM documents WHERE order_id=$1::uuid),
 (SELECT count(*) FROM river_job WHERE kind='render_dokumen_pesanan' AND args->>'order_id'=$1::text)`, id).Scan(&charges, &docs, &jobs); err != nil {
		t.Fatal(err)
	}
	if charges != 0 || docs != 0 || jobs != 0 {
		t.Fatalf("pending reads/generation wrote financial data: charges %d docs %d jobs %d", charges, docs, jobs)
	}
	status, body, _ = apiReq(t, http.DefaultClient, http.MethodPost, f.srv.URL+"/api/v1/admin/orders/"+id+"/approve-tempo", `{}`, admin, csrf)
	if status != http.StatusOK {
		t.Fatalf("approve: %d %+v", status, body)
	}
	if err := jalankanPekerjaanDone(t, f, id); err != nil {
		t.Fatalf("render approved Tempo: %v", err)
	}
	if len(f.barisDokumen(t, id)) != 3 {
		t.Fatal("approval must generate three documents")
	}
	status, body, _ = apiReq(t, http.DefaultClient, http.MethodGet, branchURL, "", own, "")
	if status != http.StatusOK || len(body["data"].([]any)) != 1 {
		t.Fatalf("owner invoice after approval: %d %+v", status, body)
	}
	// Corrupt only this isolated test fixture. The fix must not weaken the
	// financial invariant for approved orders, including already-rendered ones.
	if _, err := f.pool.Exec(ctx, `UPDATE tempo_charges SET amount=amount+1 WHERE order_id=$1`, id); err != nil {
		t.Fatal(err)
	}
	if _, err := f.docRepo.OrderForDocument(ctx, id); err == nil || !strings.Contains(err.Error(), "invariant invoice Tempo") {
		t.Fatalf("approved mismatch must remain rejected: %v", err)
	}
}
