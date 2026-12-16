package results

import (
	"bytes"
	"context"
	"crypto/sha256"
	"errors"
	"fmt"
	"io"
	"path/filepath"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	"github.com/grahita/portal/api/internal/audit"
	auditpg "github.com/grahita/portal/api/internal/audit/postgres"
	"github.com/grahita/portal/api/internal/auth"
	"github.com/grahita/portal/api/internal/platform/clock"
	"github.com/grahita/portal/api/internal/platform/database"
	"github.com/grahita/portal/api/internal/platform/storage"
)

var (
	ErrInvalid     = errors.New("data hasil tidak valid")
	ErrForbidden   = errors.New("akses hasil ditolak")
	ErrNotFound    = errors.New("hasil tidak ditemukan")
	ErrConflict    = errors.New("hasil sudah diproses atau sedang digunakan")
	ErrUnavailable = errors.New("penyimpanan atau email hasil belum tersedia")
)

type Service struct {
	pool        *database.Pool
	store       storage.Store
	portal      string
	adminPortal string
}

func New(pool *database.Pool, store storage.Store, branchPortal, adminPortal string) *Service {
	return &Service{pool: pool, store: store, portal: strings.TrimRight(branchPortal, "/"), adminPortal: strings.TrimRight(adminPortal, "/")}
}

type Category struct {
	ID   string `json:"id"`
	Name string `json:"nama"`
}

func (s *Service) Categories(ctx context.Context) ([]Category, error) {
	rows, err := s.pool.Query(ctx, `SELECT id::text, nama FROM product_categories ORDER BY nama, id`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	result := []Category{}
	for rows.Next() {
		var c Category
		if err := rows.Scan(&c.ID, &c.Name); err != nil {
			return nil, err
		}
		result = append(result, c)
	}
	return result, rows.Err()
}

func (s *Service) CreateCategory(ctx context.Context, actor auth.Actor, name string) (Category, error) {
	if !actor.Can(auth.CapAdminPricing) {
		return Category{}, ErrForbidden
	}
	c := Category{Name: strings.TrimSpace(name)}
	if c.Name == "" || len([]rune(c.Name)) > 100 {
		return Category{}, fmt.Errorf("%w: nama kategori wajib diisi, maksimal 100 karakter", ErrInvalid)
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return Category{}, err
	}
	defer tx.Rollback(ctx)
	err = tx.QueryRow(ctx, `INSERT INTO product_categories (nama) VALUES ($1) RETURNING id::text`, c.Name).Scan(&c.ID)
	if unique(err) {
		return Category{}, fmt.Errorf("%w: nama kategori sudah dipakai", ErrConflict)
	}
	if err != nil {
		return Category{}, err
	}
	if err := auditpg.Insert(ctx, tx, audit.NewEntry(ctx, actor, audit.EntityProduct, c.ID, audit.ActionCreate, nil, c)); err != nil {
		return Category{}, err
	}
	return c, tx.Commit(ctx)
}

type Import struct {
	ID       string `json:"id"`
	Category string `json:"kategori"`
	Deadline string `json:"tenggat"`
	Rows     int    `json:"baris"`
	Groups   int    `json:"kelompok"`
}

type groupKey struct {
	branch, product, label string
}

func (s *Service) Import(ctx context.Context, actor auth.Actor, name string, reader io.Reader, days int) (Import, error) {
	if !actor.Can(auth.CapAdminSettings) {
		return Import{}, ErrForbidden
	}
	ready := time.Now().In(clock.Jakarta())
	lastDate := time.Date(9999, time.December, 31, 0, 0, 0, 0, ready.Location())
	firstDate := time.Date(ready.Year(), ready.Month(), ready.Day(), 0, 0, 0, 0, ready.Location())
	maxDays := (lastDate.Unix() - firstDate.Unix()) / int64(24*time.Hour/time.Second)
	if days < 0 || int64(days) > maxDays {
		return Import{}, fmt.Errorf("%w: jumlah hari menghasilkan tenggat di luar rentang tanggal", ErrInvalid)
	}
	file, err := io.ReadAll(io.LimitReader(reader, MaxWorkbookBytes+1))
	if err != nil {
		return Import{}, err
	}
	if len(file) > MaxWorkbookBytes {
		return Import{}, fmt.Errorf("%w: file Excel maksimal 10 MB", ErrInvalid)
	}
	input, err := parseWorkbook(bytes.NewReader(file))
	if err != nil {
		return Import{}, err
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return Import{}, err
	}
	defer tx.Rollback(ctx)
	var category Category
	err = tx.QueryRow(ctx, `SELECT id::text, nama FROM product_categories WHERE lower(btrim(nama)) = $1 FOR SHARE`,
		input.category).Scan(&category.ID, &category.Name)
	if errors.Is(err, pgx.ErrNoRows) {
		return Import{}, fmt.Errorf("%w: kategori produk tidak ditemukan", ErrInvalid)
	}
	if err != nil {
		return Import{}, err
	}
	cabang, err := codes(ctx, tx, `SELECT upper(btrim(kode)), id::text FROM branches WHERE is_active AND kode IS NOT NULL FOR SHARE`)
	if err != nil {
		return Import{}, err
	}
	produk, err := codes(ctx, tx, `SELECT upper(btrim(category_code)), id::text FROM products WHERE is_active AND category_code IS NOT NULL AND category_id = $1::uuid FOR SHARE`, category.ID)
	if err != nil {
		return Import{}, err
	}
	groups := map[groupKey][]sourceRow{}
	keys := make([]groupKey, 0)
	for _, row := range input.rows {
		branchID, productID := cabang[row.branch], produk[row.product]
		if branchID == "" || productID == "" {
			return Import{}, fmt.Errorf("%w: kode cabang %q atau kode produk %q kategori %s tidak ditemukan di baris %d",
				ErrInvalid, row.branch, row.product, category.Name, row.number)
		}
		label := row.organisation
		if input.category == "individual" {
			label = row.name
		}
		key := groupKey{branch: branchID, product: productID, label: label}
		if _, exists := groups[key]; !exists {
			keys = append(keys, key)
		}
		groups[key] = append(groups[key], row)
	}
	result := Import{Category: category.Name, Deadline: deadline(ready, days).Format(time.DateOnly), Rows: len(input.rows), Groups: len(keys)}
	hash := sha256.Sum256(file)
	err = tx.QueryRow(ctx, `
		INSERT INTO result_imports (file_hash, file_name, category_id, ready_at, deadline)
		VALUES ($1, $2, $3::uuid, $4, $5::text::date)
		RETURNING id::text`, hash[:], filepath.Base(name), category.ID, ready, result.Deadline).Scan(&result.ID)
	if unique(err) {
		return Import{}, fmt.Errorf("%w: file yang sama sudah pernah diunggah", ErrConflict)
	}
	if err != nil {
		return Import{}, err
	}
	originals := make([][]any, 0, result.Rows)
	for _, key := range keys {
		var id string
		err := tx.QueryRow(ctx, `INSERT INTO result_groups (import_id, branch_id, product_id, label, qty)
			VALUES ($1::uuid, $2::uuid, $3::uuid, $4, $5) RETURNING id::text`,
			result.ID, key.branch, key.product, key.label, len(groups[key])).Scan(&id)
		if err != nil {
			return Import{}, err
		}
		for _, raw := range groups[key] {
			originals = append(originals, []any{result.ID, raw.number, id, raw.name, raw.organisation, raw.product, raw.branch, raw.no})
		}
	}
	_, err = tx.CopyFrom(ctx, pgx.Identifier{"result_rows"},
		[]string{"import_id", "row_number", "group_id", "nama", "instansi", "kode_hasil", "kode_cabang", "source_no"},
		pgx.CopyFromRows(originals))
	if err != nil {
		return Import{}, err
	}
	if _, err := tx.Exec(ctx, `
		SELECT grahita_enqueue_push(NULL, 'result:import:' || $1::text,
			'Upload hasil berhasil', 'File Excel sudah diproses di Upload Hasil.', '/hasil')
		UNION ALL
		SELECT grahita_enqueue_push(b.branch_id, 'result:ready:' || $1::text,
			'Hasil siap dipesan', 'Pilih hasil yang tersedia dari menu Pesanan.', '/pesanan')
		FROM (
			SELECT DISTINCT g.branch_id FROM result_groups g
			JOIN branch_prices p ON p.branch_id=g.branch_id AND p.product_id=g.product_id
			WHERE g.import_id=$1::uuid
		) b`, result.ID); err != nil {
		return Import{}, err
	}
	if err := auditpg.Insert(ctx, tx, audit.NewEntry(ctx, actor, audit.EntityProduct, result.ID, audit.ActionCreate, nil, result)); err != nil {
		return Import{}, err
	}
	return result, tx.Commit(ctx)
}

func codes(ctx context.Context, tx pgx.Tx, query string, args ...any) (map[string]string, error) {
	rows, err := tx.Query(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	values := map[string]string{}
	for rows.Next() {
		var code, id string
		if err := rows.Scan(&code, &id); err != nil {
			return nil, err
		}
		values[code] = id
	}
	return values, rows.Err()
}

func unique(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == "23505"
}
