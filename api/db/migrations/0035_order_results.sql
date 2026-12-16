-- +goose Up
CREATE TABLE product_categories (
    id uuid PRIMARY KEY DEFAULT uuidv7(),
    nama text NOT NULL CHECK (char_length(btrim(nama)) BETWEEN 1 AND 100)
);
CREATE UNIQUE INDEX product_categories_nama_unique ON product_categories (lower(btrim(nama)));
INSERT INTO product_categories (nama) VALUES ('Klasikal'), ('Individual');

ALTER TABLE branches ADD COLUMN kode text CHECK (char_length(btrim(kode)) BETWEEN 1 AND 40);
CREATE UNIQUE INDEX branches_kode_unique ON branches (upper(btrim(kode))) WHERE kode IS NOT NULL;

ALTER TABLE products ADD COLUMN category_id uuid REFERENCES product_categories(id) ON DELETE RESTRICT;
ALTER TABLE products ADD COLUMN category_code text;
CREATE UNIQUE INDEX products_category_kode_unique ON products (category_id, upper(btrim(category_code)))
    WHERE category_id IS NOT NULL AND category_code IS NOT NULL;

ALTER TABLE admin_users ADD COLUMN notif_hasil boolean NOT NULL DEFAULT false;
ALTER TABLE admin_users ADD COLUMN notif_tagihan_tempo boolean NOT NULL DEFAULT false;
UPDATE admin_users SET notif_tagihan_tempo = notif_invoice WHERE notif_invoice;

CREATE TABLE result_imports (
    id uuid PRIMARY KEY DEFAULT uuidv7(),
    file_hash bytea NOT NULL UNIQUE,
    file_name text NOT NULL,
    category_id uuid NOT NULL REFERENCES product_categories(id),
    ready_at timestamptz NOT NULL DEFAULT now(),
    deadline date NOT NULL
);

CREATE TABLE result_groups (
    id uuid PRIMARY KEY DEFAULT uuidv7(),
    import_id uuid NOT NULL REFERENCES result_imports(id) ON DELETE CASCADE,
    branch_id uuid NOT NULL REFERENCES branches(id) ON DELETE RESTRICT,
    product_id uuid NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
    label text NOT NULL,
    qty int NOT NULL CHECK (qty > 0),
    order_id uuid REFERENCES orders(id) ON DELETE SET NULL,
    latest_email_id uuid REFERENCES email_outbox(id) ON DELETE SET NULL
);
CREATE INDEX result_groups_branch ON result_groups (branch_id, id);
CREATE INDEX result_groups_order ON result_groups (order_id);
CREATE INDEX result_groups_import ON result_groups (import_id);
ALTER TABLE order_lines ADD COLUMN result_group_id uuid REFERENCES result_groups(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX order_lines_result_group_unique ON order_lines (result_group_id) WHERE result_group_id IS NOT NULL;


CREATE TABLE result_rows (
    import_id uuid NOT NULL REFERENCES result_imports(id) ON DELETE CASCADE,
    row_number int NOT NULL,
    group_id uuid NOT NULL REFERENCES result_groups(id) ON DELETE CASCADE,
    nama text NOT NULL,
    instansi text NOT NULL,
    kode_hasil text NOT NULL,
    kode_cabang text NOT NULL,
    source_no text NOT NULL,
    PRIMARY KEY (import_id, row_number)
);

CREATE TABLE result_reminders (
    import_id uuid NOT NULL REFERENCES result_imports(id) ON DELETE CASCADE,
    branch_id uuid NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
    days_before smallint NOT NULL CHECK (days_before IN (0, 1, 3)),
    PRIMARY KEY (import_id, branch_id, days_before)
);

CREATE TABLE result_files (
    id uuid PRIMARY KEY DEFAULT uuidv7(),
    group_id uuid NOT NULL REFERENCES result_groups(id) ON DELETE CASCADE,
    nama text NOT NULL,
    storage_key text NOT NULL UNIQUE,
    size_bytes bigint NOT NULL CHECK (size_bytes BETWEEN 1 AND 104857600),
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX result_files_group ON result_files (group_id, id);

-- +goose Down
ALTER TABLE order_lines DROP COLUMN result_group_id;
DROP TABLE result_files, result_reminders, result_rows, result_groups, result_imports;
ALTER TABLE admin_users DROP COLUMN notif_tagihan_tempo, DROP COLUMN notif_hasil;
ALTER TABLE products DROP COLUMN category_code, DROP COLUMN category_id;
ALTER TABLE branches DROP COLUMN kode;
DROP TABLE product_categories;
