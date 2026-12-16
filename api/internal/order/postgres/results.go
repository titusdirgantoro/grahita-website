package postgres

import (
	"context"
	"fmt"

	"github.com/jackc/pgx/v5"

	"github.com/grahita/portal/api/internal/order"
)

func attachResults(ctx context.Context, tx pgx.Tx, orderID, branchID string, lines []order.Line) error {
	ids := make([]string, 0, len(lines))
	for _, line := range lines {
		if line.ResultID != "" {
			ids = append(ids, line.ResultID)
		}
	}
	rows, err := tx.Query(ctx, `SELECT id FROM result_groups
		WHERE branch_id = $1::uuid AND (order_id = $2::uuid OR id::text = ANY($3::text[]))
		ORDER BY id FOR UPDATE`, branchID, orderID, ids)
	if err != nil {
		return err
	}
	for rows.Next() {
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `UPDATE result_groups SET order_id = NULL
		WHERE order_id = $1::uuid AND branch_id = $2::uuid AND NOT (id::text = ANY($3::text[]))`, orderID, branchID, ids); err != nil {
		return err
	}
	if len(ids) == 0 {
		return nil
	}
	tag, err := tx.Exec(ctx, `UPDATE result_groups SET order_id = $1::uuid
		WHERE branch_id = $2::uuid AND id::text = ANY($3::text[])
		AND (order_id IS NULL OR order_id = $1::uuid)`, orderID, branchID, ids)
	if err != nil {
		return fmt.Errorf("tautkan baris hasil: %w", err)
	}
	if tag.RowsAffected() != int64(len(ids)) {
		return order.ErrResultUnavailable
	}
	return nil
}
