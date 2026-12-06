package httpapi

import (
	"bytes"
	"context"
	"io"
	"net/http"
	"testing"

	"github.com/grahita/portal/api/internal/deposit"
	"github.com/grahita/portal/api/internal/platform/storage"
)

type topupPreviewRepo struct {
	deposit.QueryRepository
	topup deposit.Topup
}

func (r topupPreviewRepo) Topup(_ context.Context, id string) (deposit.Topup, error) {
	if id != r.topup.ID {
		return deposit.Topup{}, deposit.ErrTopupNotFound
	}
	return r.topup, nil
}

func TestAdminDepositTopupPreviewInline(t *testing.T) {
	const topupID = "aeaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
	proof := []byte("%PDF-1.7\n")
	files := storage.NewMemory("")
	if err := files.Put(context.Background(), "proof.pdf", bytes.NewReader(proof), int64(len(proof)), "application/pdf"); err != nil {
		t.Fatal(err)
	}
	srv := newBranchesServer(t, func(d *Deps) {
		d.Storage = files
		d.Deposits = deposit.NewService(topupPreviewRepo{topup: deposit.Topup{ID: topupID, ProofKey: "proof.pdf", ProofMimeType: "application/pdf"}}, nil, nil)
	}).srv
	cabang, _ := login(t, srv, "a@example.test")
	manager, _ := login(t, srv, "budi@example.test")
	path := srv.URL + "/api/v1/admin/deposit-topups/" + topupID + "/preview"

	status, _, _ := apiReq(t, http.DefaultClient, http.MethodGet, path, "", cabang, "")
	if status != http.StatusForbidden {
		t.Fatalf("akses langsung dari cabang harus 403, dapat %d", status)
	}

	req, err := http.NewRequest(http.MethodGet, path, nil)
	if err != nil {
		t.Fatal(err)
	}
	for _, cookie := range manager {
		req.AddCookie(cookie)
	}
	response, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer response.Body.Close()
	body, err := io.ReadAll(response.Body)
	if err != nil {
		t.Fatal(err)
	}
	if response.StatusCode != http.StatusOK || !bytes.Equal(body, proof) {
		t.Fatalf("bukti tidak dikirim: status %d, isi %q", response.StatusCode, body)
	}
	if response.Header.Get("Content-Type") != "application/pdf" ||
		response.Header.Get("Content-Disposition") != "inline" ||
		response.Header.Get("Cache-Control") != "private, no-store" {
		t.Fatalf("header pratinjau salah: %v", response.Header)
	}
}
