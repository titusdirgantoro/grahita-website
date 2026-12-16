package results

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/grahita/portal/api/internal/auth"
	"github.com/grahita/portal/api/internal/order"
)

type Group struct {
	ID          string `json:"id"`
	ProductID   string `json:"product_id"`
	Product     string `json:"produk"`
	Category    string `json:"kategori"`
	Label       string `json:"nama"`
	Branch      string `json:"cabang,omitempty"`
	OrderID     string `json:"order_id,omitempty"`
	OrderStatus string `json:"status_pesanan"`
	EmailStatus string `json:"status_email,omitempty"`
	Deadline    string `json:"tenggat"`
	Overdue     bool   `json:"lewat_tenggat"`
	Qty         int    `json:"qty"`
	FileCount   int    `json:"jumlah_pdf"`
}

type Filter struct {
	Available     bool
	Limit, Offset int
	GroupID       string
}

func (s *Service) List(ctx context.Context, actor auth.Actor, filter Filter) ([]Group, error) {
	var branchID string
	switch {
	case actor.IsBranch() && actor.BranchID != "":
		branchID = actor.BranchID
	case actor.IsAdmin() && actor.Can(auth.CapAdminOrders):
	default:
		return nil, ErrForbidden
	}
	rows, err := s.pool.Query(ctx, `
		SELECT g.id::text, g.product_id::text, p.nama, c.nama, g.label, b.nama, g.qty,
		       COALESCE(o.id::text, ''), COALESCE(o.status::text, 'unordered'), COALESCE(e.status::text, ''),
		       i.deadline::text, i.deadline < (now() AT TIME ZONE 'Asia/Jakarta')::date,
		       (SELECT count(*)::int FROM result_files f WHERE f.group_id=g.id)
		FROM result_groups g
		JOIN result_imports i ON i.id=g.import_id
		JOIN product_categories c ON c.id=i.category_id
		JOIN products p ON p.id=g.product_id
		JOIN branches b ON b.id=g.branch_id
		LEFT JOIN orders o ON o.id=g.order_id
		LEFT JOIN email_outbox e ON e.id=g.latest_email_id
		WHERE (NULLIF($1, '')::uuid IS NULL OR g.branch_id=NULLIF($1, '')::uuid)
		  AND (NOT $2::boolean OR (g.order_id IS NULL AND p.is_active AND EXISTS (
		        SELECT 1 FROM branch_prices bp WHERE bp.branch_id=g.branch_id AND bp.product_id=g.product_id)))
		  AND ($5::text = '' OR g.id::text = $5)
		ORDER BY CASE WHEN $2::boolean THEN i.deadline END, i.ready_at DESC, g.id
		LIMIT $3 OFFSET $4`, branchID, filter.Available, min(max(filter.Limit, 1), 200), max(filter.Offset, 0), filter.GroupID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Group{}
	for rows.Next() {
		var g Group
		if err := rows.Scan(&g.ID, &g.ProductID, &g.Product, &g.Category, &g.Label, &g.Branch, &g.Qty,
			&g.OrderID, &g.OrderStatus, &g.EmailStatus, &g.Deadline, &g.Overdue, &g.FileCount); err != nil {
			return nil, err
		}
		out = append(out, g)
	}
	return out, rows.Err()
}

func (s *Service) SelectedResults(ctx context.Context, branchID, draftID string, ids []string) ([]order.ResultLine, error) {
	if len(ids) == 0 {
		return nil, nil
	}
	rows, err := s.pool.Query(ctx, `
		SELECT g.id::text, g.product_id::text, g.label, p.jenis::text, g.qty
		FROM result_groups g JOIN products p ON p.id=g.product_id
		WHERE g.branch_id=$1::uuid AND g.id::text=ANY($2::text[])
		  AND (g.order_id IS NULL OR g.order_id=NULLIF($3, '')::uuid)`, branchID, ids, draftID)
	if err != nil {
		return nil, err
	}
	return scanResultLines(rows)
}

func (s *Service) OverdueResults(ctx context.Context, branchID, kind string, excluding []string, limit int) ([]order.ResultLine, error) {
	rows, err := s.pool.Query(ctx, `
		WITH eligible AS (
		  SELECT g.id, g.product_id, g.label, p.jenis, g.qty, i.deadline
		  FROM result_groups g
		  JOIN result_imports i ON i.id=g.import_id
		  JOIN products p ON p.id=g.product_id AND p.is_active
		  JOIN branch_prices bp ON bp.product_id=g.product_id AND bp.branch_id=g.branch_id
		  WHERE g.branch_id=$1::uuid AND g.order_id IS NULL
		    AND i.deadline < (now() AT TIME ZONE 'Asia/Jakarta')::date AND NOT (g.id::text=ANY($3::text[]))
		)
		SELECT id::text, product_id::text, label, jenis::text, qty FROM eligible
		WHERE jenis::text=COALESCE(NULLIF($2, ''), (SELECT jenis::text FROM eligible ORDER BY deadline, id LIMIT 1))
		ORDER BY deadline, id LIMIT $4`, branchID, kind, excluding, limit)
	if err != nil {
		return nil, err
	}
	return scanResultLines(rows)
}

func scanResultLines(rows pgx.Rows) ([]order.ResultLine, error) {
	defer rows.Close()
	var out []order.ResultLine
	for rows.Next() {
		var v order.ResultLine
		if err := rows.Scan(&v.ID, &v.ProductID, &v.Label, &v.ProductKind, &v.Qty); err != nil {
			return nil, err
		}
		out = append(out, v)
	}
	return out, rows.Err()
}
