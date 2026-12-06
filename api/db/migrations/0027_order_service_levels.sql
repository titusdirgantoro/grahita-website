-- +goose Up
ALTER TABLE order_lines
    ADD COLUMN service_level text NOT NULL DEFAULT '',
    ADD COLUMN service_fee bigint NOT NULL DEFAULT 0,
    ADD CONSTRAINT order_lines_service_fee_check CHECK (
        (service_level = '' AND service_fee = 0)
        OR (jenis = 'product' AND express_per_pcs = 0 AND NOT use_express AND (
            (service_level = 'regular' AND service_fee = 0)
            OR (service_level IN ('express', 'super_express') AND service_fee > 0)
        ))
    );

ALTER TABLE order_lines ALTER COLUMN subtotal
    SET EXPRESSION AS (qty * harga_satuan + service_fee);

-- +goose Down
-- +goose StatementBegin
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM order_lines WHERE service_fee > 0) THEN
        RAISE EXCEPTION 'Tidak dapat membatalkan migrasi setelah biaya layanan dipakai pada pesanan';
    END IF;
END $$;
-- +goose StatementEnd

ALTER TABLE order_lines ALTER COLUMN subtotal
    SET EXPRESSION AS (qty * harga_satuan);

ALTER TABLE order_lines
    DROP CONSTRAINT order_lines_service_fee_check,
    DROP COLUMN service_level,
    DROP COLUMN service_fee;
