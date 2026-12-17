package httpapi

// Uji integrasi katalog, master produk, dan matriks harga pada PostgreSQL
// nyata (F1-08).
//
// Berbeda dari router_catalog_test.go yang memakai penyimpanan in-memory,
// berkas ini menjalankan migrasi sungguhan lalu menggerakkan router lengkap
// dengan repository asli (catalog/postgres, branch/postgres) sehingga perilaku
// SQL — INNER JOIN harga cabang, ON DELETE RESTRICT produk, transaksi audit,
// dan snapshot harga order line — benar-benar dieksekusi.
//
// Uji dilewati bila TEST_DATABASE_URL tidak diisi.

import (
	"context"
	"fmt"
	"net/http"
	"testing"

	"github.com/grahita/portal/api/internal/platform/database"
)

// insertProdukFull menyisipkan produk dengan jenis dan harga default bebas.
func insertProdukFull(t *testing.T, ctx context.Context, pool *database.Pool, kode, nama, jenis string, hargaDefault int64, urutan int) string {
	t.Helper()
	var id string
	err := pool.QueryRow(ctx,
		`INSERT INTO products (kode, nama, jenis, harga_default, urutan)
		 VALUES ($1,$2,$3::product_kind,$4,$5) RETURNING id`,
		kode, nama, jenis, hargaDefault, urutan).Scan(&id)
	if err != nil {
		t.Fatalf("seed produk %s: %v", kode, err)
	}
	return id
}

// TestPGKatalogHargaBerbedaDanProdukTanpaHarga memverifikasi kriteria kartu:
// dua cabang melihat harga berbeda dan produk tanpa baris harga tidak muncul
// di portal cabang walau harga_default-nya terisi (PRD CP-KAT-01/02, AP-KAT-03).
func TestPGKatalogHargaBerbedaDanProdukTanpaHarga(t *testing.T) {
	f := newPGFixture(t)
	ctx := context.Background()

	// Produk dengan harga default besar tetapi TANPA baris harga cabang:
	// tidak boleh muncul di katalog cabang mana pun.
	tanpaHarga := insertProdukFull(t, ctx, f.pool, "P-02", "Tanpa Harga", "reguler", 999000, 2)

	cookiesA, _ := pgLogin(t, f.srv, "a@example.test", "rahasia123")
	status, body, _ := apiReq(t, http.DefaultClient, http.MethodGet, f.srv.URL+"/api/v1/catalog", "", cookiesA, "")
	if status != http.StatusOK {
		t.Fatalf("katalog cabang A harus 200, dapat %d", status)
	}
	listA := dataList(t, body)
	if len(listA) != 1 {
		t.Fatalf("cabang A hanya punya harga untuk satu produk, dapat %d baris", len(listA))
	}
	if item := listA[0].(map[string]any); item["harga"] != float64(100000) {
		t.Fatalf("cabang A harus melihat harganya sendiri, dapat %v", item["harga"])
	}
	for _, it := range listA {
		if it.(map[string]any)["id"] == tanpaHarga {
			t.Fatal("produk tanpa baris harga cabang tidak boleh tampil di katalog cabang")
		}
	}

	cookiesB, _ := pgLogin(t, f.srv, "b@example.test", "rahasia123")
	_, bodyB, _ := apiReq(t, http.DefaultClient, http.MethodGet, f.srv.URL+"/api/v1/catalog", "", cookiesB, "")
	if got := dataList(t, bodyB)[0].(map[string]any)["harga"]; got != float64(200000) {
		t.Fatalf("cabang B harus melihat harga berbeda, dapat %v", got)
	}

	// Admin melihat seluruh produk (termasuk yang belum punya harga).
	cookiesSA, csrfSA := pgLogin(t, f.srv, "rina@example.test", "rahasia123")
	status, body, _ = apiReq(t, http.DefaultClient, http.MethodGet, f.srv.URL+"/api/v1/admin/products", "", cookiesSA, "")
	if status != http.StatusOK || len(dataList(t, body)) != 2 {
		t.Fatalf("admin harus melihat 2 produk, dapat %d (%v)", status, body)
	}

	// Matriks harga: 2 baris produk × 3 kolom cabang, hanya 3 sel berisi.
	status, body, _ = apiReq(t, http.DefaultClient, http.MethodGet, f.srv.URL+"/api/v1/admin/prices", "", cookiesSA, "")
	if status != http.StatusOK {
		t.Fatalf("matriks harga harus 200, dapat %d", status)
	}
	matriks := dataMap(t, body)
	if len(matriks["produk"].([]any)) != 2 || len(matriks["cabang"].([]any)) != 3 || len(matriks["sel"].([]any)) != 3 {
		t.Fatalf("bentuk matriks tidak sesuai: %d baris, %d kolom, %d sel",
			len(matriks["produk"].([]any)), len(matriks["cabang"].([]any)), len(matriks["sel"].([]any)))
	}

	// Isi sel lewat batch edit → katalog cabang A bertambah.
	status, body, _ = apiReq(t, http.DefaultClient, http.MethodPut, f.srv.URL+"/api/v1/admin/prices",
		fmt.Sprintf(`{"items":[{"branch_id":%q,"product_id":%q,"hjm":50000}]}`, f.branchA, tanpaHarga), cookiesSA, csrfSA)
	if status != http.StatusOK {
		t.Fatalf("isi sel harus 200, dapat %d (%v)", status, body)
	}
	_, bodyA2, _ := apiReq(t, http.DefaultClient, http.MethodGet, f.srv.URL+"/api/v1/catalog", "", cookiesA, "")
	if got := len(dataList(t, bodyA2)); got != 2 {
		t.Fatalf("setelah sel diisi, katalog cabang A harus 2 produk, dapat %d", got)
	}

	// Kosongkan sel → produk hilang lagi dari katalog cabang A.
	status, _, _ = apiReq(t, http.DefaultClient, http.MethodPut, f.srv.URL+"/api/v1/admin/prices",
		fmt.Sprintf(`{"items":[{"branch_id":%q,"product_id":%q,"hjm":null}]}`, f.branchA, tanpaHarga), cookiesSA, csrfSA)
	if status != http.StatusOK {
		t.Fatalf("kosongkan sel harus 200, dapat %d", status)
	}
	_, bodyA3, _ := apiReq(t, http.DefaultClient, http.MethodGet, f.srv.URL+"/api/v1/catalog", "", cookiesA, "")
	if got := len(dataList(t, bodyA3)); got != 1 {
		t.Fatalf("sel yang dikosongkan harus menghilangkan produk dari katalog, dapat %d", got)
	}
	var baris int
	if err := f.pool.QueryRow(ctx,
		`SELECT count(*) FROM branch_prices WHERE branch_id = $1 AND product_id = $2`, f.branchA, tanpaHarga).Scan(&baris); err != nil {
		t.Fatalf("hitung baris harga: %v", err)
	}
	if baris != 0 {
		t.Fatalf("baris branch_prices harus terhapus, sisa %d", baris)
	}
}

// TestPGEditKomponenTarifBerversi memverifikasi edit matriks berkomponen pada
// PostgreSQL: harga sel selalu tarif HJM + HJM×P1 + Expres + SPV hitungan server yang
// tersimpan sebagai versi tarif manual append-only, komponen yang sama tidak
// membuat versi baru, mengosongkan sel menutup versi dengan tombstone, dan
// produk yang punya riwayat tarif tidak bisa dihapus.
func TestPGEditKomponenTarifBerversi(t *testing.T) {
	f := newPGFixture(t)
	ctx := context.Background()
	cookiesSA, csrfSA := pgLogin(t, f.srv, "rina@example.test", "rahasia123")
	produk := insertProdukFull(t, ctx, f.pool, "P-KMP", "Produk Berkomponen", "reguler", 0, 7)
	put := func(body string) {
		t.Helper()
		status, resp, _ := apiReq(t, http.DefaultClient, http.MethodPut, f.srv.URL+"/api/v1/admin/prices", body, cookiesSA, csrfSA)
		if status != http.StatusOK {
			t.Fatalf("PUT harga harus 200, dapat %d (%v)", status, resp)
		}
	}
	type versi struct {
		aktif, tersedia          bool
		hjm, express, spv, final *int64
		p1                       *string
		sumber                   string
	}
	bacaVersi := func() []versi {
		t.Helper()
		rows, err := f.pool.Query(ctx, `
			SELECT tv.superseded_at IS NULL, tv.is_available, tv.hjm_rupiah, tv.p1_ratio::text,
			       tv.express_rupiah, tv.spv_rupiah,
			       tv.final_item_rupiah, tv.source_kind
			  FROM branch_tariff_versions tv JOIN product_variants v ON v.id = tv.variant_id
			 WHERE v.product_id = $1 AND tv.branch_id = $2 AND tv.created_by IS NOT NULL
			 ORDER BY tv.valid_from, tv.id`, produk, f.branchA)
		if err != nil {
			t.Fatalf("baca versi tarif: %v", err)
		}
		defer rows.Close()
		var out []versi
		for rows.Next() {
			var v versi
			if err := rows.Scan(&v.aktif, &v.tersedia, &v.hjm, &v.p1, &v.express, &v.spv, &v.final, &v.sumber); err != nil {
				t.Fatalf("scan versi: %v", err)
			}
			out = append(out, v)
		}
		return out
	}
	hargaSel := func() (int64, bool) {
		t.Helper()
		var harga int64
		err := f.pool.QueryRow(ctx, `SELECT harga FROM branch_prices WHERE branch_id = $1 AND product_id = $2`, f.branchA, produk).Scan(&harga)
		return harga, err == nil
	}

	put(fmt.Sprintf(`{"items":[{"branch_id":%q,"product_id":%q,"hjm":34100,"p1":"0.1","express":1500,"spv":2500}]}`, f.branchA, produk))
	vs := bacaVersi()
	if len(vs) != 1 || !vs[0].aktif || !vs[0].tersedia || vs[0].sumber != "manual" ||
		*vs[0].hjm != 34100 || *vs[0].p1 != "0.1" || *vs[0].express != 1500 || *vs[0].spv != 2500 || *vs[0].final != 41510 {
		t.Fatalf("harus ada satu versi manual aktif 34.100 + 10%% + 1.500 + 2.500 = 41.510, dapat %+v", vs)
	}
	if harga, ok := hargaSel(); !ok || harga != 41510 {
		t.Fatalf("branch_prices harus memproyeksikan tarif master 41.510, dapat %d %v", harga, ok)
	}
	// Matriks admin mengembalikan komponennya.
	_, body, _ := apiReq(t, http.DefaultClient, http.MethodGet, f.srv.URL+"/api/v1/admin/prices?branch_id="+f.branchA, "", cookiesSA, "")
	var sel map[string]any
	for _, c := range dataMap(t, body)["sel"].([]any) {
		if c.(map[string]any)["product_id"] == produk {
			sel = c.(map[string]any)
		}
	}
	if sel == nil || sel["harga"] != float64(41510) || sel["hjm"] != float64(34100) || sel["p1"] != "0.1" || sel["express"] != float64(1500) || sel["spv"] != float64(2500) || sel["sumber"] != "manual" {
		t.Fatalf("sel matriks harus memuat komponen, dapat %v", sel)
	}

	// Flag PI cabang menentukan apakah komponen P1 masuk harga efektif katalog.
	cookiesA, _ := pgLogin(t, f.srv, "a@example.test", "rahasia123")
	_, bodyTanpaPI, _ := apiReq(t, http.DefaultClient, http.MethodGet, f.srv.URL+"/api/v1/catalog", "", cookiesA, "")
	var efektif map[string]any
	for _, item := range dataList(t, bodyTanpaPI) {
		if item.(map[string]any)["id"] == produk {
			efektif = item.(map[string]any)
		}
	}
	if efektif == nil || efektif["harga"] != float64(38100) || efektif["pi_per_pcs"] != float64(0) || efektif["express_per_pcs"] != float64(1500) {
		t.Fatalf("tanpa flag PI, katalog harus HJM+Expres+SPV = 38.100, dapat %v", efektif)
	}
	if _, err := f.pool.Exec(ctx, `UPDATE branches SET pajak_in = true WHERE id = $1`, f.branchA); err != nil {
		t.Fatalf("aktifkan PI cabang: %v", err)
	}
	_, bodyDenganPI, _ := apiReq(t, http.DefaultClient, http.MethodGet, f.srv.URL+"/api/v1/catalog", "", cookiesA, "")
	for _, item := range dataList(t, bodyDenganPI) {
		if item.(map[string]any)["id"] == produk {
			efektif = item.(map[string]any)
		}
	}
	if efektif["harga"] != float64(41510) || efektif["pi_per_pcs"] != float64(3410) {
		t.Fatalf("dengan flag PI, katalog harus memuat PI 3.410 dan total 41.510, dapat %v", efektif)
	}

	// Komponen yang sama (P1 ditulis "0.10") tidak membuat versi baru.
	put(fmt.Sprintf(`{"items":[{"branch_id":%q,"product_id":%q,"hjm":34100,"p1":"0.10","express":1500,"spv":2500}]}`, f.branchA, produk))
	if got := len(bacaVersi()); got != 1 {
		t.Fatalf("komponen sama tidak boleh menambah versi, dapat %d versi", got)
	}

	// Komponen berubah: versi lama ditutup, versi baru aktif.
	put(fmt.Sprintf(`{"items":[{"branch_id":%q,"product_id":%q,"hjm":39500,"p1":"0.05","spv":0}]}`, f.branchA, produk))
	vs = bacaVersi()
	if len(vs) != 2 || vs[0].aktif || !vs[1].aktif || *vs[1].final != 41475 {
		t.Fatalf("perubahan harus menutup versi lama dan mengaktifkan 41.475, dapat %+v", vs)
	}
	if harga, _ := hargaSel(); harga != 41475 {
		t.Fatalf("proyeksi harga harus ikut versi aktif, dapat %d", harga)
	}

	// Mengosongkan sel: tombstone aktif, baris harga hilang, riwayat tetap ada.
	put(fmt.Sprintf(`{"items":[{"branch_id":%q,"product_id":%q,"hjm":null}]}`, f.branchA, produk))
	vs = bacaVersi()
	if len(vs) != 3 || vs[1].aktif || !vs[2].aktif || vs[2].tersedia {
		t.Fatalf("sel kosong harus menutup versi dengan tombstone, dapat %+v", vs)
	}
	if _, ok := hargaSel(); ok {
		t.Fatal("sel yang dikosongkan tidak boleh punya baris branch_prices")
	}

	// Riwayat tarif membuat produk tidak bisa dihapus (bukan 500 dari FK).
	status, body, _ := apiReq(t, http.DefaultClient, http.MethodDelete, f.srv.URL+"/api/v1/admin/products/"+produk, "", cookiesSA, csrfSA)
	if status != http.StatusConflict {
		t.Fatalf("hapus produk bertarif berversi harus 409, dapat %d (%v)", status, body)
	}
	assertErrorShape(t, body, "PRODUCT_IN_USE")
}

// TestPGPerubahanHargaTidakMengubahPesananLama memverifikasi PRD AP-KAT-05 /
// BR-05: harga order line adalah snapshot, jadi mengubah master harga tidak
// menyentuh pesanan yang sudah ada.
func TestPGPerubahanHargaTidakMengubahPesananLama(t *testing.T) {
	f := newPGFixture(t)
	ctx := context.Background()

	// Pesanan draft cabang A memakai harga cabang saat itu (100000).
	var orderID string
	if err := f.pool.QueryRow(ctx,
		`INSERT INTO orders (branch_id, status, total) VALUES ($1,'draft',300000) RETURNING id`,
		f.branchA).Scan(&orderID); err != nil {
		t.Fatalf("seed pesanan: %v", err)
	}
	var produkID string
	if err := f.pool.QueryRow(ctx, `SELECT id FROM products LIMIT 1`).Scan(&produkID); err != nil {
		t.Fatalf("baca produk: %v", err)
	}
	if _, err := f.pool.Exec(ctx,
		`INSERT INTO order_lines (order_id, line_no, product_id, nama_snapshot, qty, harga_satuan)
		 VALUES ($1, 1, $2, 'Bio Magnetik', 3, 100000)`, orderID, produkID); err != nil {
		t.Fatalf("seed order line: %v", err)
	}

	// Ubah harga master cabang A.
	cookiesSA, csrfSA := pgLogin(t, f.srv, "rina@example.test", "rahasia123")
	status, body, _ := apiReq(t, http.DefaultClient, http.MethodPut, f.srv.URL+"/api/v1/admin/prices",
		fmt.Sprintf(`{"items":[{"branch_id":%q,"product_id":%q,"hjm":222000}]}`, f.branchA, produkID), cookiesSA, csrfSA)
	if status != http.StatusOK {
		t.Fatalf("ubah harga harus 200, dapat %d (%v)", status, body)
	}

	// Pesanan lama tidak boleh berubah sedikit pun.
	var hargaSatuan, subtotal, total int64
	if err := f.pool.QueryRow(ctx,
		`SELECT harga_satuan, subtotal FROM order_lines WHERE order_id = $1`, orderID).Scan(&hargaSatuan, &subtotal); err != nil {
		t.Fatalf("baca order line: %v", err)
	}
	if err := f.pool.QueryRow(ctx, `SELECT total FROM orders WHERE id = $1`, orderID).Scan(&total); err != nil {
		t.Fatalf("baca pesanan: %v", err)
	}
	if hargaSatuan != 100000 || subtotal != 300000 || total != 300000 {
		t.Fatalf("snapshot pesanan berubah: harga=%d subtotal=%d total=%d", hargaSatuan, subtotal, total)
	}

	// Harga master yang baru tetap terpakai untuk pesanan berikutnya.
	var hargaMaster int64
	if err := f.pool.QueryRow(ctx,
		`SELECT harga FROM branch_prices WHERE branch_id = $1 AND product_id = $2`, f.branchA, produkID).Scan(&hargaMaster); err != nil {
		t.Fatalf("baca harga cabang: %v", err)
	}
	if hargaMaster != 222000 {
		t.Fatalf("harga master harus terbaru, dapat %d", hargaMaster)
	}

	// Produk yang sudah dipakai pesanan tidak boleh dihapus (ON DELETE RESTRICT).
	status, body, _ = apiReq(t, http.DefaultClient, http.MethodDelete, f.srv.URL+"/api/v1/admin/products/"+produkID, "", cookiesSA, csrfSA)
	if status != http.StatusConflict {
		t.Fatalf("hapus produk terpakai harus 409, dapat %d (%v)", status, body)
	}
	assertErrorShape(t, body, "PRODUCT_IN_USE")
}

// TestPGPenyalinanHargaMenggantikanCabangTujuan memverifikasi PRD AP-KAT-04
// beserta auditnya.
func TestPGPenyalinanHargaMenggantikanCabangTujuan(t *testing.T) {
	f := newPGFixture(t)
	ctx := context.Background()

	// Produk kedua hanya dijual ke cabang B; produk itu harus hilang dari
	// cabang B setelah cabang B disalin dari cabang A.
	ekstra := insertProdukFull(t, ctx, f.pool, "P-05", "Hanya Cabang B", "reguler", 7000, 5)
	if _, err := f.pool.Exec(ctx,
		`INSERT INTO branch_prices (branch_id, product_id, harga) VALUES ($1,$2,7000)`, f.branchB, ekstra); err != nil {
		t.Fatalf("seed harga cabang B: %v", err)
	}

	cookiesSA, csrfSA := pgLogin(t, f.srv, "rina@example.test", "rahasia123")
	status, body, _ := apiReq(t, http.DefaultClient, http.MethodPost, f.srv.URL+"/api/v1/admin/prices/copy",
		fmt.Sprintf(`{"from_branch_id":%q,"semua":true}`, f.branchA), cookiesSA, csrfSA)
	if status != http.StatusOK {
		t.Fatalf("salin harga harus 200, dapat %d (%v)", status, body)
	}
	hasil := dataMap(t, body)
	if len(hasil["salinan"].([]any)) != 2 {
		t.Fatalf("harus menyalin ke 2 cabang lain, dapat %v", hasil["salinan"])
	}

	// Cabang B harus identik dengan cabang A (dibandingkan dua arah lewat
	// EXCEPT, jadi sel yang hanya ada di salah satu sisi pun terhitung).
	var beda int
	if err := f.pool.QueryRow(ctx, `
		SELECT count(*) FROM (
			(SELECT product_id, harga FROM branch_prices WHERE branch_id = $1
			 EXCEPT
			 SELECT product_id, harga FROM branch_prices WHERE branch_id = $2)
			UNION ALL
			(SELECT product_id, harga FROM branch_prices WHERE branch_id = $2
			 EXCEPT
			 SELECT product_id, harga FROM branch_prices WHERE branch_id = $1)
		) t`, f.branchA, f.branchB).Scan(&beda); err != nil {
		t.Fatalf("bandingkan matriks: %v", err)
	}
	if beda != 0 {
		t.Fatalf("cabang B harus identik dengan cabang A, %d sel berbeda", beda)
	}
	var ekstraDiB int
	if err := f.pool.QueryRow(ctx,
		`SELECT count(*) FROM branch_prices WHERE branch_id = $1 AND product_id = $2`, f.branchB, ekstra).Scan(&ekstraDiB); err != nil {
		t.Fatalf("hitung baris ekstra: %v", err)
	}
	if ekstraDiB != 0 {
		t.Fatal("harga yang tidak ada di cabang sumber harus terhapus di cabang tujuan")
	}

	// Satu entri audit per cabang tujuan, lengkap dengan aktor & IP.
	var audit int
	if err := f.pool.QueryRow(ctx,
		`SELECT count(*) FROM audit_logs WHERE entity = 'branch_price' AND action = 'copy'
		   AND actor_nama = 'Rina' AND ip IS NOT NULL AND after IS NOT NULL`).Scan(&audit); err != nil {
		t.Fatalf("hitung audit salin: %v", err)
	}
	if audit != 2 {
		t.Fatalf("harus 2 entri audit copy, dapat %d", audit)
	}
}

func TestPGKodeProdukPerKategoriDanHapusVarian(t *testing.T) {
	f := newPGFixture(t)
	ctx := context.Background()
	cookies, csrf := pgLogin(t, f.srv, "rina@example.test", "rahasia123")
	var klasikal, individual string
	if err := f.pool.QueryRow(ctx, `SELECT k.id, i.id FROM product_categories k
		CROSS JOIN product_categories i WHERE k.nama='Klasikal' AND i.nama='Individual'`).Scan(&klasikal, &individual); err != nil {
		t.Fatal(err)
	}

	endpoint := f.srv.URL + "/api/v1/admin/products"
	muatan := func(category, kode string) string {
		return fmt.Sprintf(`{"category_id":%q,"kode":%q,"nama":"Produk hasil uji"}`, category, kode)
	}
	status, body, _ := apiReq(t, http.DefaultClient, http.MethodPost, endpoint, muatan(klasikal, "P-DUP"), cookies, csrf)
	if status != http.StatusCreated {
		t.Fatalf("buat produk harus 201, dapat %d (%v)", status, body)
	}
	produkID := dataMap(t, body)["id"].(string)
	status, body, _ = apiReq(t, http.DefaultClient, http.MethodPost, endpoint, muatan(klasikal, " p-dup "), cookies, csrf)
	if status != http.StatusConflict {
		t.Fatalf("kode yang sama dalam satu kategori harus 409, dapat %d (%v)", status, body)
	}
	assertErrorShape(t, body, "KODE_TAKEN")
	status, body, _ = apiReq(t, http.DefaultClient, http.MethodPost, endpoint, muatan(individual, "P-DUP"), cookies, csrf)
	if status != http.StatusCreated {
		t.Fatalf("kode yang sama di kategori lain harus membuat produk baru, dapat %d (%v)", status, body)
	}
	produkLainID := dataMap(t, body)["id"].(string)
	if produkLainID == produkID {
		t.Fatal("produk di kategori lain harus mendapat ID baru")
	}

	if _, err := f.pool.Exec(ctx, `INSERT INTO product_variants (product_id, code, nama)
		VALUES ($1, 'p-dup-varian', 'Varian tanpa tarif')`, produkID); err != nil {
		t.Fatal(err)
	}
	if _, err := f.pool.Exec(ctx, `INSERT INTO product_variants (product_id, code, nama, tariff_parent_variant_id)
		SELECT $1, 'p-dup-turunan', 'Varian produk lain', id
		FROM product_variants WHERE code = 'p-dup-varian'`, produkLainID); err != nil {
		t.Fatal(err)
	}
	if _, err := f.pool.Exec(ctx, `INSERT INTO product_variants (product_id, code, nama, tariff_parent_variant_id)
		SELECT product_id, 'p-dup-internal', 'Varian produk yang sama', id
		FROM product_variants WHERE code = 'p-dup-varian'`); err != nil {
		t.Fatal(err)
	}
	status, body, _ = apiReq(t, http.DefaultClient, http.MethodDelete, endpoint+"/"+produkID, "", cookies, csrf)
	if status != http.StatusConflict {
		t.Fatalf("varian yang dirujuk produk lain harus mencegah penghapusan, dapat %d (%v)", status, body)
	}
	assertErrorShape(t, body, "PRODUCT_IN_USE")

	for _, id := range []string{produkLainID, produkID} {
		status, body, _ = apiReq(t, http.DefaultClient, http.MethodDelete, endpoint+"/"+id, "", cookies, csrf)
		if status != http.StatusNoContent {
			t.Fatalf("hapus produk dan varian yang tidak dirujuk harus 204, dapat %d (%v)", status, body)
		}
	}
	var produk, varian, auditHapus int
	if err := f.pool.QueryRow(ctx, `
		SELECT (SELECT count(*) FROM products WHERE id IN ($1, $2)),
		       (SELECT count(*) FROM product_variants WHERE product_id IN ($1, $2)),
		       (SELECT count(*) FROM audit_logs WHERE entity = 'product' AND action = 'delete'
		        AND entity_id IN ($1, $2) AND before IS NOT NULL)`, produkID, produkLainID).Scan(&produk, &varian, &auditHapus); err != nil {
		t.Fatal(err)
	}
	if produk != 0 || varian != 0 || auditHapus != 2 {
		t.Fatalf("dua produk dan variannya harus hilang dengan dua audit, dapat produk=%d varian=%d audit=%d", produk, varian, auditHapus)
	}
}

// TestPGMasterProdukValidasiDanAudit memverifikasi CRUD produk, aturan
// Sertifikat, kode unik, dan catatan auditnya.
func TestPGMasterProdukValidasiDanAudit(t *testing.T) {
	f := newPGFixture(t)
	ctx := context.Background()
	cookiesSA, csrfSA := pgLogin(t, f.srv, "rina@example.test", "rahasia123")
	var produkA string
	if err := f.pool.QueryRow(ctx, `SELECT id FROM products WHERE kode = 'P-01'`).Scan(&produkA); err != nil {
		t.Fatalf("baca produk unggulan: %v", err)
	}

	// Buat produk reguler.
	status, body, _ := apiReq(t, http.DefaultClient, http.MethodPost, f.srv.URL+"/api/v1/admin/products",
		`{"kode":"P-QA","nama":"Produk QA","jenis":"reguler","harga_default":12345,"urutan":9}`, cookiesSA, csrfSA)
	if status != http.StatusCreated {
		t.Fatalf("buat produk harus 201, dapat %d (%v)", status, body)
	}
	baru := dataMap(t, body)
	id, _ := baru["id"].(string)

	// Kode duplikat ditolak.
	status, body, _ = apiReq(t, http.DefaultClient, http.MethodPost, f.srv.URL+"/api/v1/admin/products",
		`{"kode":"P-QA","nama":"Duplikat"}`, cookiesSA, csrfSA)
	if status != http.StatusConflict {
		t.Fatalf("kode duplikat harus 409, dapat %d (%v)", status, body)
	}
	assertErrorShape(t, body, "KODE_TAKEN")

	// Sertifikat berbayar ditolak; sertifikat 0 diterima.
	status, _, _ = apiReq(t, http.DefaultClient, http.MethodPost, f.srv.URL+"/api/v1/admin/products",
		`{"nama":"Sertifikat Mahal","jenis":"sertifikat","harga_default":1000}`, cookiesSA, csrfSA)
	if status != http.StatusBadRequest {
		t.Fatalf("sertifikat berbayar harus 400, dapat %d", status)
	}
	status, body, _ = apiReq(t, http.DefaultClient, http.MethodPost, f.srv.URL+"/api/v1/admin/products",
		`{"nama":"Sertifikat","jenis":"sertifikat","harga_default":0}`, cookiesSA, csrfSA)
	if status != http.StatusCreated {
		t.Fatalf("sertifikat harga 0 harus 201, dapat %d (%v)", status, body)
	}
	serID, _ := dataMap(t, body)["id"].(string)

	// Sertifikat tidak boleh diberi harga cabang selain 0.
	status, body, _ = apiReq(t, http.DefaultClient, http.MethodPut, f.srv.URL+"/api/v1/admin/prices",
		fmt.Sprintf(`{"items":[{"branch_id":%q,"product_id":%q,"hjm":5000}]}`, f.branchA, serID), cookiesSA, csrfSA)
	if status != http.StatusBadRequest {
		t.Fatalf("harga cabang sertifikat harus 400, dapat %d (%v)", status, body)
	}
	status, _, _ = apiReq(t, http.DefaultClient, http.MethodPut, f.srv.URL+"/api/v1/admin/prices",
		fmt.Sprintf(`{"items":[{"branch_id":%q,"product_id":%q,"hjm":0}]}`, f.branchA, serID), cookiesSA, csrfSA)
	if status != http.StatusOK {
		t.Fatalf("harga cabang sertifikat 0 harus 200, dapat %d", status)
	}

	// Ubah produk, lalu nonaktifkan; hapus hanya boleh saat belum dipakai.
	status, body, _ = apiReq(t, http.DefaultClient, http.MethodPut, f.srv.URL+"/api/v1/admin/products/"+id,
		`{"nama":"Produk QA v2","harga_default":15000}`, cookiesSA, csrfSA)
	if status != http.StatusOK {
		t.Fatalf("ubah produk harus 200, dapat %d (%v)", status, body)
	}
	status, _, _ = apiReq(t, http.DefaultClient, http.MethodDelete, f.srv.URL+"/api/v1/admin/products/"+id, "", cookiesSA, csrfSA)
	if status != http.StatusNoContent {
		t.Fatalf("hapus produk harus 204, dapat %d", status)
	}

	// Ubah harga sel yang sudah ada → entri audit update dengan before/after.
	status, _, _ = apiReq(t, http.DefaultClient, http.MethodPut, f.srv.URL+"/api/v1/admin/prices",
		fmt.Sprintf(`{"items":[{"branch_id":%q,"product_id":%q,"hjm":111000}]}`, f.branchA, produkA), cookiesSA, csrfSA)
	if status != http.StatusOK {
		t.Fatalf("ubah harga sel lama harus 200, dapat %d", status)
	}

	// Audit: create, update, delete produk + perubahan harga, dengan aktor & IP.
	var audit int
	if err := f.pool.QueryRow(ctx, `
		SELECT count(*) FROM audit_logs
		 WHERE entity = 'product' AND actor_nama = 'Rina' AND ip IS NOT NULL
		   AND action IN ('create','update','delete')`).Scan(&audit); err != nil {
		t.Fatalf("hitung audit produk: %v", err)
	}
	if audit != 4 {
		t.Fatalf("harus 4 entri audit produk (P-QA create/update/delete + sertifikat create), dapat %d", audit)
	}
	var before, after string
	if err := f.pool.QueryRow(ctx, `
		SELECT before->>'harga', after->>'harga' FROM audit_logs
		 WHERE entity = 'branch_price' AND action = 'update' AND actor_nama = 'Rina'
		   AND before IS NOT NULL AND after IS NOT NULL
		 ORDER BY at DESC LIMIT 1`).Scan(&before, &after); err != nil {
		t.Fatalf("baca audit harga: %v", err)
	}
	if before != "100000" || after != "111000" {
		t.Fatalf("snapshot audit harga tidak sesuai: before=%s after=%s", before, after)
	}

	// Constraint database untuk harga default sertifikat tetap berlaku walau
	// jalur service dilewati.
	if _, err := f.pool.Exec(ctx,
		`INSERT INTO products (nama, jenis, harga_default) VALUES ('Curang','sertifikat',5000)`); err == nil {
		t.Fatal("constraint sertifikat_gratis harus menolak harga default sertifikat != 0")
	}
}
