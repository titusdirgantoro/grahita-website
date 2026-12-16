package httpapi

import (
	"errors"
	"net/http"

	webpush "github.com/SherClockHolmes/webpush-go"

	"github.com/grahita/portal/api/internal/auth"
	"github.com/grahita/portal/api/internal/platform/apierr"
	"github.com/grahita/portal/api/internal/platform/httpx"
	"github.com/grahita/portal/api/internal/push"
)

func (a *API) pushPublicKey(w http.ResponseWriter, _ *http.Request) error {
	httpx.OK(w, data(map[string]string{"public_key": a.d.Push.PublicKey()}))
	return nil
}

func (a *API) pushSubscribe(w http.ResponseWriter, r *http.Request) error {
	var input webpush.Subscription
	if err := httpx.DecodeJSON(r, &input); err != nil {
		return err
	}
	err := a.d.Push.Subscribe(r.Context(), auth.ActorFrom(r.Context()), input)
	switch {
	case errors.Is(err, push.ErrDisabled):
		return apierr.New(http.StatusServiceUnavailable, apierr.CodeUnavailable, err.Error())
	case errors.Is(err, push.ErrInvalid):
		return apierr.Validation(err.Error(), nil)
	case err != nil:
		return err
	}
	w.WriteHeader(http.StatusNoContent)
	return nil
}

func (a *API) pushUnsubscribe(w http.ResponseWriter, r *http.Request) error {
	var input struct {
		Endpoint string `json:"endpoint"`
	}
	if err := httpx.DecodeJSON(r, &input); err != nil {
		return err
	}
	if err := a.d.Push.Unsubscribe(r.Context(), auth.ActorFrom(r.Context()), input.Endpoint); err != nil {
		return err
	}
	w.WriteHeader(http.StatusNoContent)
	return nil
}
