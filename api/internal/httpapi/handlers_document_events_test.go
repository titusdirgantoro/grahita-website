package httpapi

import (
	"bufio"
	"context"
	"errors"
	"io"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/grahita/portal/api/internal/document"
	"github.com/grahita/portal/api/internal/platform/documentevents"
	"github.com/jackc/pgx/v5"
)

func TestDocumentEventsAuthorizationDeliveryAndRevocation(t *testing.T) {
	hub := documentevents.New()
	repo := document.NewMemory()
	repo.SetOrder(document.Order{ID: orderSubmittedID, BranchID: "br-a", Status: "done"})
	as := newAuthServer(t, func(d *Deps) { d.DocumentEvents = hub; d.Documents = document.NewService(repo, nil, nil) })
	path := as.srv.URL + "/api/v1/admin/orders/" + orderSubmittedID + "/documents/events"
	status, _, _ := apiReq(t, http.DefaultClient, "GET", path, "", nil, "")
	if status != 401 {
		t.Fatalf("anonymous: %d", status)
	}
	branch, csrf := login(t, as.srv, "a@example.test")
	status, _, _ = apiReq(t, http.DefaultClient, "GET", path, "", branch, csrf)
	if status != 403 {
		t.Fatalf("branch: %d", status)
	}
	cookies, csrf := login(t, as.srv, "budi@example.test")
	status, _, _ = apiReq(t, http.DefaultClient, "GET", strings.Replace(path, orderSubmittedID, "11111111-1111-4111-8111-111111111111", 1), "", cookies, csrf)
	if status != 404 {
		t.Fatalf("missing order: %d", status)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	req, _ := http.NewRequestWithContext(ctx, "GET", path, nil)
	for _, c := range cookies {
		req.AddCookie(c)
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 || resp.Header.Get("Content-Type") != "text/event-stream" || resp.Header.Get("X-Accel-Buffering") != "no" {
		t.Fatalf("bad stream headers: %v", resp)
	}
	reader := bufio.NewReader(resp.Body)
	readEvent := func() string {
		t.Helper()
		var event strings.Builder
		for {
			line, err := reader.ReadString('\n')
			if err != nil {
				t.Fatal(err)
			}
			event.WriteString(line)
			if line == "\n" {
				return event.String()
			}
		}
	}
	if event := readEvent(); !strings.Contains(event, "event: documents-changed") {
		t.Fatal(event)
	}
	hub.Publish(orderSubmittedID)
	if event := readEvent(); !strings.Contains(event, "data: {}") {
		t.Fatal(event)
	}
	// Reconnection always sends a fresh invalidation; no durable event history needed.
	req2, _ := http.NewRequestWithContext(ctx, "GET", path, nil)
	for _, c := range cookies {
		req2.AddCookie(c)
	}
	resp2, err := http.DefaultClient.Do(req2)
	if err != nil {
		t.Fatal(err)
	}
	resp2.Body.Close()
	status, _, _ = apiReq(t, http.DefaultClient, "POST", as.srv.URL+"/api/v1/auth/logout", "{}", cookies, csrf)
	if status != http.StatusNoContent {
		t.Fatalf("logout: %d", status)
	}
	hub.Publish(orderSubmittedID)
	if line, err := reader.ReadString('\n'); !errors.Is(err, io.EOF) {
		t.Fatalf("revoked stream still readable: %q", line)
	}
}

// The real document repository must notify only once all three rows are
// committed and readable, including when rendering occurs in the worker.
func TestPGDocumentCommitPublishesRealtimeEvent(t *testing.T) {
	f := newPGFixture(t)
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	order := f.seedPesananDone(t, f.branchA, "2026-10-0099", false)
	listener, err := pgx.ConnectConfig(ctx, f.pool.Config().ConnConfig.Copy())
	if err != nil {
		t.Fatal(err)
	}
	defer listener.Close(context.Background())
	if _, err := listener.Exec(ctx, "LISTEN "+documentevents.Channel); err != nil {
		t.Fatal(err)
	}
	docs, err := f.documents.Ensure(ctx, order.ID)
	if err != nil {
		t.Fatal(err)
	}
	if len(docs) != 3 {
		t.Fatalf("documents: %d", len(docs))
	}
	n, err := listener.WaitForNotification(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if n.Payload != order.ID {
		t.Fatalf("wrong order event %q", n.Payload)
	}
	var count int
	if err := f.pool.QueryRow(ctx, "SELECT count(*) FROM documents WHERE order_id=$1", order.ID).Scan(&count); err != nil {
		t.Fatal(err)
	}
	if count != 3 {
		t.Fatalf("event before complete metadata: %d", count)
	}
}
