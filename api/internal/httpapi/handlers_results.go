package httpapi

import (
	"errors"
	"net/http"
	"strconv"
	"time"

	"github.com/go-chi/chi/v5"

	"github.com/grahita/portal/api/internal/auth"
	"github.com/grahita/portal/api/internal/platform/apierr"
	"github.com/grahita/portal/api/internal/platform/httpx"
	"github.com/grahita/portal/api/internal/results"
)

func resultError(err error) error {
	switch {
	case errors.Is(err, results.ErrForbidden):
		return apierr.Forbidden("Anda tidak memiliki akses ke hasil ini.")
	case errors.Is(err, results.ErrInvalid):
		return apierr.Validation(err.Error(), nil)
	case errors.Is(err, results.ErrNotFound):
		return apierr.NotFound("Hasil yang diminta tidak ditemukan.")
	case errors.Is(err, results.ErrConflict):
		return apierr.Conflict("RESULT_CONFLICT", err.Error())
	case errors.Is(err, results.ErrUnavailable):
		return apierr.New(http.StatusServiceUnavailable, apierr.CodeUnavailable, err.Error())
	default:
		return err
	}
}

func (a *API) resultList(w http.ResponseWriter, r *http.Request) error {
	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	if limit < 1 {
		limit = 100
	}
	offset, _ := strconv.Atoi(r.URL.Query().Get("offset"))
	out, err := a.d.Results.List(r.Context(), auth.ActorFrom(r.Context()), results.Filter{
		Available: r.URL.Query().Get("tersedia") == "true", Limit: limit, Offset: offset,
		GroupID: r.URL.Query().Get("id"),
	})
	if err != nil {
		return resultError(err)
	}
	httpx.OK(w, data(out))
	return nil
}

func (a *API) resultImport(w http.ResponseWriter, r *http.Request) error {
	r.Body = http.MaxBytesReader(w, r.Body, results.MaxWorkbookBytes+(1<<20))
	if err := r.ParseMultipartForm(1 << 20); err != nil {
		return apierr.Validation("Pilih file Excel dengan ukuran maksimal 10 MB.", nil)
	}
	defer r.MultipartForm.RemoveAll()
	file, header, err := r.FormFile("file")
	if err != nil {
		return apierr.Validation("Pilih file Excel untuk diunggah.", nil)
	}
	defer file.Close()
	days, err := strconv.Atoi(r.FormValue("hari"))
	if err != nil && r.FormValue("hari") != "" {
		return apierr.Validation("Masukkan tenggat dalam jumlah hari.", nil)
	}
	result, err := a.d.Results.Import(r.Context(), auth.ActorFrom(r.Context()), header.Filename, file, days)
	if err != nil {
		return resultError(err)
	}
	httpx.Created(w, data(result))
	return nil
}

func (a *API) resultUploadPDF(w http.ResponseWriter, r *http.Request) error {
	controller := http.NewResponseController(w)
	deadline := time.Now().Add(10 * time.Minute)
	_ = controller.SetReadDeadline(deadline)
	_ = controller.SetWriteDeadline(deadline)
	r.Body = http.MaxBytesReader(w, r.Body, results.MaxPDFBytes+(1<<20))
	if err := r.ParseMultipartForm(1 << 20); err != nil {
		return apierr.Validation("Pilih PDF dengan ukuran maksimal 100 MB.", nil)
	}
	defer r.MultipartForm.RemoveAll()
	file, header, err := r.FormFile("file")
	if err != nil {
		return apierr.Validation("Pilih PDF hasil resmi.", nil)
	}
	defer file.Close()
	result, err := a.d.Results.UploadPDF(r.Context(), auth.ActorFrom(r.Context()), chi.URLParam(r, "id"), header.Filename, header.Size, file)
	if err != nil {
		return resultError(err)
	}
	httpx.Created(w, data(result))
	return nil
}

func (a *API) resultFiles(w http.ResponseWriter, r *http.Request) error {
	files, err := a.d.Results.Files(r.Context(), auth.ActorFrom(r.Context()), chi.URLParam(r, "id"))
	if err != nil {
		return resultError(err)
	}
	httpx.OK(w, data(files))
	return nil
}

func (a *API) resultDownload(w http.ResponseWriter, r *http.Request) error {
	url, err := a.d.Results.Download(r.Context(), auth.ActorFrom(r.Context()), chi.URLParam(r, "id"))
	if err != nil {
		return resultError(err)
	}
	w.Header().Set("Cache-Control", "no-store")
	httpx.OK(w, data(map[string]string{"url": url}))
	return nil
}

func (a *API) resultSend(w http.ResponseWriter, r *http.Request) error {
	if err := a.d.Results.Send(r.Context(), auth.ActorFrom(r.Context()), chi.URLParam(r, "id")); err != nil {
		return resultError(err)
	}
	httpx.OK(w, data(map[string]string{"status": "queued"}))
	return nil
}

func (a *API) categories(w http.ResponseWriter, r *http.Request) error {
	categories, err := a.d.Results.Categories(r.Context())
	if err != nil {
		return resultError(err)
	}
	httpx.OK(w, data(categories))
	return nil
}

func (a *API) createCategory(w http.ResponseWriter, r *http.Request) error {
	var input struct {
		Name string `json:"nama"`
	}
	if err := httpx.DecodeJSON(r, &input); err != nil {
		return err
	}
	category, err := a.d.Results.CreateCategory(r.Context(), auth.ActorFrom(r.Context()), input.Name)
	if err != nil {
		return resultError(err)
	}
	httpx.Created(w, data(category))
	return nil
}

func (a *API) resultRecipients(w http.ResponseWriter, r *http.Request) error {
	out, err := a.d.Results.Recipients(r.Context(), auth.ActorFrom(r.Context()))
	if err != nil {
		return resultError(err)
	}
	httpx.OK(w, data(out))
	return nil
}

func (a *API) setResultRecipients(w http.ResponseWriter, r *http.Request) error {
	var input results.Recipients
	if err := httpx.DecodeJSON(r, &input); err != nil {
		return err
	}
	actor := auth.ActorFrom(r.Context())
	if err := a.d.Results.SetRecipients(r.Context(), actor, input); err != nil {
		return resultError(err)
	}
	return a.resultRecipients(w, r)
}
