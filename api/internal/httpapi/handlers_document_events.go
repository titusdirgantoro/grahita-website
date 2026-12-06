package httpapi

import (
	"fmt"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/grahita/portal/api/internal/auth"
)

// adminDocumentEvents sends invalidations only, never document content, storage
// keys or signed URLs. The existing document endpoint authorises the initial
// subscription; every heartbeat/event revalidates the session and capability.
func (a *API) adminDocumentEvents(w http.ResponseWriter, r *http.Request) error {
	if a.d.DocumentEvents == nil || a.d.Documents == nil {
		return documentsUnavailable()
	}
	id := chi.URLParam(r, "id")
	actor := auth.ActorFrom(r.Context())
	if _, err := a.d.Documents.List(r.Context(), actor, id); err != nil {
		return mapDomainErr(err)
	}
	changes, unsubscribe := a.d.DocumentEvents.Subscribe(id)
	defer unsubscribe()
	// Subscribe before sending the initial invalidation. The browser reloads a
	// fresh snapshot so commits before/during subscription cannot be missed.
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache, no-store")
	w.Header().Set("X-Accel-Buffering", "no")
	rc := http.NewResponseController(w)
	send := func(message string) error {
		_ = rc.SetWriteDeadline(time.Now().Add(10 * time.Second))
		if _, err := fmt.Fprint(w, message); err != nil {
			return err
		}
		return rc.Flush()
	}
	if send("retry: 2000\nevent: documents-changed\ndata: {}\n\n") != nil {
		return nil
	}
	heartbeat := time.NewTicker(15 * time.Second)
	defer heartbeat.Stop()
	// Periodic connection renewal re-runs all route middleware and bounds the
	// lifetime of a connection during shutdown. It is not a document status poll.
	lifetime := time.NewTimer(5 * time.Minute)
	defer lifetime.Stop()
	for {
		changed := false
		select {
		case <-r.Context().Done():
			return nil
		case <-lifetime.C:
			return nil
		case <-heartbeat.C:
		case <-changes:
			changed = true
		}
		current, err := a.d.Auth.Authenticate(r.Context(), sessionToken(a.d.Config, r))
		if err != nil || !current.IsAdmin() || !current.Can(auth.CapAdminOrders) {
			return nil
		}
		message := ": keepalive\n\n"
		if changed {
			message = "event: documents-changed\ndata: {}\n\n"
		}
		if send(message) != nil {
			return nil
		}
	}
}
