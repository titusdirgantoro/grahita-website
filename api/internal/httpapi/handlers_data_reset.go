package httpapi

import (
	"errors"
	"net/http"

	"github.com/grahita/portal/api/internal/auth"
	"github.com/grahita/portal/api/internal/datareset"
	"github.com/grahita/portal/api/internal/platform/apierr"
	"github.com/grahita/portal/api/internal/platform/httpx"
)

func (a *API) adminDataResetCode(w http.ResponseWriter, r *http.Request) error {
	if a.d.DataReset == nil {
		return dataResetError(datareset.ErrUnavailable)
	}
	var req struct {
		Scope datareset.Scope `json:"scope"`
	}
	if err := httpx.DecodeJSON(r, &req); err != nil {
		return err
	}
	result, err := a.d.DataReset.RequestCode(r.Context(), auth.ActorFrom(r.Context()), req.Scope)
	if err != nil {
		return dataResetError(err)
	}
	httpx.Created(w, data(result))
	return nil
}

func (a *API) adminDataResetConfirm(w http.ResponseWriter, r *http.Request) error {
	if a.d.DataReset == nil {
		return dataResetError(datareset.ErrUnavailable)
	}
	var req struct {
		ID   string `json:"id"`
		Code string `json:"code"`
	}
	if err := httpx.DecodeJSON(r, &req); err != nil {
		return err
	}
	result, err := a.d.DataReset.Confirm(r.Context(), auth.ActorFrom(r.Context()), req.ID, req.Code)
	if err != nil {
		return dataResetError(err)
	}
	httpx.OK(w, data(result))
	return nil
}

func dataResetError(err error) error {
	switch {
	case errors.Is(err, datareset.ErrForbidden):
		return apierr.Forbidden("Reset data hanya tersedia untuk Superadmin.")
	case errors.Is(err, datareset.ErrScope):
		return apierr.Validation("Pilih data yang akan dihapus.", nil)
	case errors.Is(err, datareset.ErrInvalidCode):
		return apierr.New(http.StatusBadRequest, "DATA_RESET_CODE_INVALID", "Kode salah, kedaluwarsa, atau batas percobaan sudah tercapai.")
	case errors.Is(err, datareset.ErrCooldown):
		return apierr.RateLimited("Tunggu satu menit sebelum meminta kode baru.")
	case errors.Is(err, datareset.ErrBusy):
		return apierr.Conflict("DATA_RESET_BUSY", "Data sedang digunakan. Coba lagi setelah pekerjaan yang berjalan selesai.")
	case errors.Is(err, datareset.ErrMasterInUse):
		return apierr.Conflict("DATA_RESET_MASTER_IN_USE", "Masih ada transaksi. Hapus transaksi terlebih dahulu atau pilih Master data dan transaksi, lalu minta kode baru.")
	case errors.Is(err, datareset.ErrUnavailable):
		return apierr.New(http.StatusServiceUnavailable, apierr.CodeUnavailable, "Kode verifikasi belum bisa dikirim. Coba lagi atau periksa konfigurasi email.")
	default:
		return apierr.Internal(err)
	}
}
