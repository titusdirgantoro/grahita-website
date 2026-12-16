package results

import (
	"context"
	"fmt"

	"github.com/grahita/portal/api/internal/audit"
	auditpg "github.com/grahita/portal/api/internal/audit/postgres"
	"github.com/grahita/portal/api/internal/auth"
)

type Recipients struct {
	Results  []string `json:"hasil"`
	Invoice  []string `json:"invoice"`
	Delivery []string `json:"surat_jalan"`
	Tempo    []string `json:"tagihan_tempo"`
}

func (s *Service) Recipients(ctx context.Context, actor auth.Actor) (Recipients, error) {
	out := Recipients{Results: []string{}, Invoice: []string{}, Delivery: []string{}, Tempo: []string{}}
	if !actor.Can(auth.CapAdminSettings) {
		return out, ErrForbidden
	}
	err := s.pool.QueryRow(ctx, `
		SELECT COALESCE(array_agg(id::text ORDER BY email) FILTER (WHERE notif_hasil), '{}'),
		       COALESCE(array_agg(id::text ORDER BY email) FILTER (WHERE notif_invoice), '{}'),
		       COALESCE(array_agg(id::text ORDER BY email) FILTER (WHERE notif_surat_jalan), '{}'),
		       COALESCE(array_agg(id::text ORDER BY email) FILTER (WHERE notif_tagihan_tempo), '{}')
		FROM admin_users WHERE is_active`).Scan(&out.Results, &out.Invoice, &out.Delivery, &out.Tempo)
	return out, err
}

func (s *Service) SetRecipients(ctx context.Context, actor auth.Actor, in Recipients) error {
	if !actor.Can(auth.CapAdminSettings) {
		return ErrForbidden
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	ids := map[string]bool{}
	groups := [][]string{in.Results, in.Invoice, in.Delivery, in.Tempo}
	for i, group := range groups {
		if group == nil {
			groups[i] = []string{}
		}
		for _, id := range group {
			ids[id] = true
		}
	}
	rows, err := tx.Query(ctx, `SELECT id::text, is_active FROM admin_users ORDER BY id FOR UPDATE`)
	if err != nil {
		return err
	}
	var matched int
	for rows.Next() {
		var id string
		var active bool
		if err := rows.Scan(&id, &active); err != nil {
			rows.Close()
			return err
		}
		if active && ids[id] {
			matched++
		}
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	if len(ids) != matched {
		return fmt.Errorf("%w: pilih akun admin yang masih aktif", ErrInvalid)
	}
	_, err = tx.Exec(ctx, `UPDATE admin_users SET
		notif_hasil=id::text=ANY($1::text[]), notif_invoice=id::text=ANY($2::text[]),
		notif_surat_jalan=id::text=ANY($3::text[]), notif_tagihan_tempo=id::text=ANY($4::text[])
		WHERE is_active`, groups[0], groups[1], groups[2], groups[3])
	if err != nil {
		return err
	}
	if err := auditpg.Insert(ctx, tx, audit.NewEntry(ctx, actor, audit.EntitySetting, "", audit.ActionUpdate, nil, in)); err != nil {
		return err
	}
	return tx.Commit(ctx)
}
