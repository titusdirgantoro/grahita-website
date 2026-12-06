package httpapi

import (
	"fmt"
	"net/http"
	"os"
	"strconv"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/grahita/portal/api/internal/auth"
	"github.com/grahita/portal/api/internal/platform/apierr"
	"github.com/grahita/portal/api/internal/platform/httpx"
	"github.com/grahita/portal/api/internal/report"
)

func transferFilter(r *http.Request) (report.TransferFilter, error) {
	q := r.URL.Query()
	page := 1
	if raw := q.Get("halaman"); raw != "" {
		n, err := strconv.Atoi(raw)
		if err != nil {
			return report.TransferFilter{}, report.ErrFilterInvalid
		}
		page = n
	}
	return report.ParseTransferFilter(q.Get("dari"), q.Get("sampai"), q.Get("cabang"), page)
}

func (a *API) adminTransferHistory(w http.ResponseWriter, r *http.Request) error {
	if a.d.Transfers == nil {
		return reportsUnavailable()
	}
	filter, err := transferFilter(r)
	if err != nil {
		return mapDomainErr(err)
	}
	out, err := a.d.Transfers.List(r.Context(), auth.ActorFrom(r.Context()), filter)
	if err != nil {
		return mapDomainErr(err)
	}
	w.Header().Set("Cache-Control", "private, no-store")
	httpx.OK(w, data(out))
	return nil
}

func (a *API) adminTransferExport(w http.ResponseWriter, r *http.Request) error {
	if a.d.Transfers == nil {
		return reportsUnavailable()
	}
	filter, err := transferFilter(r)
	if err != nil {
		return mapDomainErr(err)
	}
	tmp, err := os.CreateTemp("", "grahita-transfer-*.xlsx")
	if err != nil {
		return fmt.Errorf("siapkan ekspor transfer: %w", err)
	}
	defer os.Remove(tmp.Name())
	defer tmp.Close()
	if err := a.d.Transfers.Export(r.Context(), auth.ActorFrom(r.Context()), filter, tmp); err != nil {
		return mapDomainErr(err)
	}
	w.Header().Set("Content-Type", report.MimeXLSX)
	w.Header().Set("Cache-Control", "private, no-store")
	w.Header().Set("Content-Disposition", `attachment; filename="riwayat-transfer.xlsx"`)
	http.ServeContent(w, r, "riwayat-transfer.xlsx", time.Time{}, tmp)
	return nil
}

func (a *API) adminTransferProof(w http.ResponseWriter, r *http.Request) error {
	if a.d.Transfers == nil {
		return reportsUnavailable()
	}
	key, mime, err := a.d.Transfers.Proof(r.Context(), auth.ActorFrom(r.Context()), chi.URLParam(r, "id"))
	if err != nil {
		if err == report.ErrNotFound {
			return apierr.NotFound("Bukti transfer tidak ditemukan.")
		}
		return mapDomainErr(err)
	}
	return a.serveProofPreview(w, r, key, mime)
}

func (a *API) adminTransferCorrect(w http.ResponseWriter, r *http.Request) error {
	if a.d.Transfers == nil {
		return reportsUnavailable()
	}
	var correction report.TransferCorrection
	if err := httpx.DecodeJSON(r, &correction); err != nil {
		return err
	}
	err := a.d.Transfers.Correct(r.Context(), auth.ActorFrom(r.Context()), chi.URLParam(r, "id"), correction)
	switch err {
	case nil:
		w.WriteHeader(http.StatusNoContent)
		return nil
	case report.ErrTransferCorrectionInvalid:
		return apierr.Validation("Masukkan tanggal yang valid atau nominal dalam rupiah bulat (1–15 digit).", nil)
	case report.ErrTransferCorrectionConflict:
		return apierr.Conflict("TRANSFER_CORRECTION_CONFLICT", "Bukti ini sudah dikoreksi. Muat ulang daftar sebelum mengedit kembali.")
	default:
		return mapDomainErr(err)
	}
}

func (a *API) adminTransferChanges(w http.ResponseWriter, r *http.Request) error {
	if a.d.Transfers == nil {
		return reportsUnavailable()
	}
	var before int64
	if raw := r.URL.Query().Get("before"); raw != "" {
		value, err := strconv.ParseInt(raw, 10, 32)
		if err != nil || value < 1 {
			return mapDomainErr(report.ErrFilterInvalid)
		}
		before = value
	}
	out, err := a.d.Transfers.Changes(r.Context(), auth.ActorFrom(r.Context()), chi.URLParam(r, "id"), int(before))
	if err != nil {
		return mapDomainErr(err)
	}
	w.Header().Set("Cache-Control", "private, no-store")
	httpx.OK(w, data(out))
	return nil
}
