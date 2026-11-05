// Package documentevents bridges committed document writes across API/worker
// processes using PostgreSQL LISTEN/NOTIFY. Notifications are hints; clients
// always reload the authorised HTTP snapshot, including after reconnection.
package documentevents

import (
	"context"
	"log/slog"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"
)

const Channel = "grahita_documents"

type Hub struct {
	mu        sync.Mutex
	listeners map[string]map[chan struct{}]struct{}
}

func New() *Hub { return &Hub{listeners: make(map[string]map[chan struct{}]struct{})} }

func (h *Hub) Subscribe(orderID string) (<-chan struct{}, func()) {
	h.mu.Lock()
	defer h.mu.Unlock()
	ch := make(chan struct{}, 1)
	if h.listeners[orderID] == nil {
		h.listeners[orderID] = make(map[chan struct{}]struct{})
	}
	h.listeners[orderID][ch] = struct{}{}
	return ch, func() {
		h.mu.Lock()
		defer h.mu.Unlock()
		delete(h.listeners[orderID], ch)
		if len(h.listeners[orderID]) == 0 {
			delete(h.listeners, orderID)
		}
	}
}

// Empty orderID resynchronises every subscriber after LISTEN reconnects.
func (h *Hub) Publish(orderID string) {
	h.mu.Lock()
	defer h.mu.Unlock()
	for id, listeners := range h.listeners {
		if orderID != "" && id != orderID {
			continue
		}
		for ch := range listeners {
			select {
			case ch <- struct{}{}:
			default:
			}
		}
	}
}

// Run uses one dedicated connection per API instance, never one per browser.
// Lost notifications are recovered by reloading snapshots after reconnect.
func (h *Hub) Run(ctx context.Context, cfg *pgx.ConnConfig) {
	for ctx.Err() == nil {
		err := h.listen(ctx, cfg)
		if ctx.Err() != nil {
			return
		}
		// Do not log connection errors: driver errors may contain DSN details.
		if err != nil {
			slog.WarnContext(ctx, "document event listener disconnected; reconnecting")
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(time.Second):
		}
	}
}

func (h *Hub) listen(ctx context.Context, cfg *pgx.ConnConfig) error {
	connectCtx, cancel := context.WithTimeout(ctx, 10*time.Second)
	conn, err := pgx.ConnectConfig(connectCtx, cfg.Copy())
	cancel()
	if err != nil {
		return err
	}
	defer func() {
		closeCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = conn.Close(closeCtx)
	}()
	if _, err = conn.Exec(ctx, "LISTEN "+Channel); err != nil {
		return err
	}
	h.Publish("")
	for {
		n, err := conn.WaitForNotification(ctx)
		if err != nil {
			return err
		}
		h.Publish(n.Payload)
	}
}
