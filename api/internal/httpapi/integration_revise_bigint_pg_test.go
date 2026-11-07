package httpapi

import (
	"testing"

	"github.com/jackc/pgx/v5/pgtype"

	"github.com/grahita/portal/api/internal/db/sqlc"
)

// Exercise the generated production query against PostgreSQL, where a reused
// placeholder in a bigint column and an untyped comparison used to infer two
// incompatible types. Values above int32 ensure the fix keeps Rupiah as int64.
func TestPGRevisionLineExpressUsesBigint(t *testing.T) {
	f := newPGFixture(t)
	id := insertOrder(t, f, f.branchA, "draft", "")
	var product pgtype.UUID
	if err := product.Scan(produkKode(t, f, "P-01")); err != nil {
		t.Fatal(err)
	}
	q := sqlc.New(f.pool)
	if err := q.DeleteOrderLines(t.Context(), id); err != nil {
		t.Fatal(err)
	}
	for i, express := range []int64{0, 3_000_000_000} {
		err := q.InsertOrderLineProductWithSerial(t.Context(), sqlc.InsertOrderLineProductWithSerialParams{
			OrderID: id, LineNo: int32(i + 1), ProductID: product, NamaSnapshot: "Regression express bigint", NamaInstansi: "Instansi Uji", Qty: 1,
			HargaSatuan: 10000 + express, HargaDasar: 10000, PiRatio: "0", ExpressPerPcs: express,
		})
		if err != nil {
			t.Fatalf("insert revision line express %d: %v", express, err)
		}
		var got, subtotal int64
		var enabled bool
		if err := f.pool.QueryRow(t.Context(), `SELECT express_per_pcs,use_express,subtotal FROM order_lines WHERE order_id=$1 AND line_no=$2`, id, i+1).Scan(&got, &enabled, &subtotal); err != nil {
			t.Fatal(err)
		}
		if got != express || enabled != (express > 0) || subtotal != 10000+express {
			t.Fatalf("express=%d enabled=%t subtotal=%d", got, enabled, subtotal)
		}
	}
}
