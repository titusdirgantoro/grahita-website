package documentevents

import (
	"context"
	"github.com/jackc/pgx/v5"
	"os"
	"testing"
	"time"
)

func TestIsolationCoalescingAndUnsubscribe(t *testing.T) {
	h := New()
	a, off := h.Subscribe("a")
	b, stop := h.Subscribe("b")
	defer stop()
	h.Publish("a")
	h.Publish("a")
	select {
	case <-a:
	default:
		t.Fatal("missing event")
	}
	select {
	case <-a:
		t.Fatal("duplicate hint should coalesce")
	default:
	}
	select {
	case <-b:
		t.Fatal("other order received event")
	default:
	}
	off()
	off()
	h.Publish("a")
	select {
	case <-a:
		t.Fatal("unsubscribed listener received event")
	default:
	}
	h.Publish("")
	select {
	case <-b:
	default:
		t.Fatal("missing reconnect resync")
	}
}

func TestPGCommitRollbackAndReconnect(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("requires isolated PostgreSQL")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	cfg, err := pgx.ParseConfig(dsn)
	if err != nil {
		t.Fatal(err)
	}
	cfg.RuntimeParams["application_name"] = "documentevents-test-listener"
	h := New()
	ch, off := h.Subscribe("order-a")
	defer off()
	done := make(chan struct{})
	go func() { defer close(done); h.Run(ctx, cfg) }()
	receive := func() {
		t.Helper()
		select {
		case <-ch:
		case <-ctx.Done():
			t.Fatal("event timeout")
		}
	}
	receive() // LISTEN established, resync sent.
	conn, err := pgx.Connect(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close(context.Background())
	tx, err := conn.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec(ctx, "SELECT pg_notify($1,$2)", Channel, "order-a"); err != nil {
		t.Fatal(err)
	}
	select {
	case <-ch:
		t.Fatal("event before commit")
	case <-time.After(50 * time.Millisecond):
	}
	if err := tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	receive()
	tx, err = conn.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec(ctx, "SELECT pg_notify($1,$2)", Channel, "order-a"); err != nil {
		t.Fatal(err)
	}
	if err := tx.Rollback(ctx); err != nil {
		t.Fatal(err)
	}
	select {
	case <-ch:
		t.Fatal("rolled back transaction emitted event")
	case <-time.After(50 * time.Millisecond):
	}
	if _, err := conn.Exec(ctx, "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE application_name='documentevents-test-listener'"); err != nil {
		t.Fatal(err)
	}
	receive() // New LISTEN connection resynchronises even if a signal was missed.
	cancel()
	select {
	case <-done:
	case <-time.After(3 * time.Second):
		t.Fatal("listener did not stop")
	}
}
