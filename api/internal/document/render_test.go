package document

import (
	"bytes"
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/xuri/excelize/v2"
)

func TestTerbilangRupiah(t *testing.T) {
	kasus := []struct {
		n   int64
		mau string
	}{
		{0, "Nol rupiah"},
		{11, "Sebelas rupiah"},
		{1000, "Seribu rupiah"},
		{4_549_375, "Empat juta lima ratus empat puluh sembilan ribu tiga ratus tujuh puluh lima rupiah"},
		{5_003_000, "Lima juta tiga ribu rupiah"},
	}
	for _, tc := range kasus {
		if got := TerbilangRupiah(tc.n); got != tc.mau {
			t.Errorf("TerbilangRupiah(%d) = %q, mau %q", tc.n, got, tc.mau)
		}
	}
}

// TestInvoiceHTMLMemuatIdentitasDanAngka menjaga isi invoice sesuai PRD §6.1:
// identitas PT, nomor + versi, tanggal, data cabang, baris + serial, total,
// rekening, dan penanda LUNAS / Cash & Carry.
func TestInvoiceHTMLMemuatIdentitasDanAngka(t *testing.T) {
	o := fixtureOrder("o1")
	b, err := invoiceHTML(o)
	if err != nil {
		t.Fatalf("invoiceHTML: %v", err)
	}
	html := string(b)

	wajib := []string{
		"PT GRAHITA INDONESIA",
		"INVOICE",
		"2026-10-0001",
		"08 Oktober 2026",
		"Grahita Bandung",
		"Sandi",
		"bandung@example.test",
		"022-123456",
		"Bio Magnetik",
		"20261008001",
		"20261008002",
		"Rp 5.003.000",
		"2.500.000",
		"5.000.000",
		"BCA — 1234567890 a.n. PT Grahita Indonesia",
		"BRI — 0987654321 a.n. PT Grahita Indonesia",
		"LUNAS",
		"Tolong dikirim pagi",
		"A4 landscape",
		"data:image/png;base64,",
		"Terbilang",
		"Lima juta tiga ribu rupiah",
		"Nama Instansi",
		"PI",
	}
	for _, s := range wajib {
		if !strings.Contains(html, s) {
			t.Errorf("invoice HTML tidak memuat %q", s)
		}
	}
	// Versi 0 tidak menampilkan penanda revisi.
	if strings.Contains(html, "Revisi v") {
		t.Error("invoice versi 0 tidak boleh menyebut revisi")
	}
}

func TestInvoiceHTMLMenampilkanKomponenDanKeteranganBaris(t *testing.T) {
	o := fixtureOrder("o-komponen")
	o.Total = 1255000
	o.Lines = []Line{{LineNo: 1, Jenis: "product", Nama: "Produk A", NamaInstansi: "TK A", Keterangan: "Prioritas",
		Qty: 40, HargaSatuan: 31375, HargaDasar: 27500, Produksi: 1100000, PI: 55000, Express: 0, BeaSPV: 100000,
		Subtotal: 1255000, SerialNumber: "20261008001"}}
	b, err := invoiceHTML(o)
	if err != nil {
		t.Fatal(err)
	}
	html := string(b)
	for _, want := range []string{"27.500", "1.100.000", "55.000", "100.000", "1.255.000", "Prioritas", "Expres"} {
		if !strings.Contains(html, want) {
			t.Errorf("invoice tidak memuat %q", want)
		}
	}
	// Urutan visual memakai empat subkolom Tagihan di antara Harga/Pcs dan Total.
	barisUtama := `<th rowspan="2">No</th><th rowspan="2">Serial Number</th><th rowspan="2">Nama Instansi</th><th rowspan="2">Cabang</th><th rowspan="2">Jml Pcs</th><th rowspan="2">Produk</th><th rowspan="2">Harga/Pcs</th><th colspan="4">Tagihan</th><th rowspan="2">Total Tagihan</th><th rowspan="2">Ket</th>`
	barisKomponen := `<tr><th>Produksi</th><th>PI</th><th>Expres</th><th>Bea SPV</th></tr>`
	if !strings.Contains(html, barisUtama) || !strings.Contains(html, barisKomponen) {
		t.Fatal("urutan header invoice tidak sesuai urutan bisnis 13 kolom")
	}
	if !strings.Contains(html, `<td class="num">—</td>`) {
		t.Fatal("komponen Expres nol harus ditampilkan sebagai em dash")
	}
}

// TestInvoiceHTMLVersiDanPenanda menguji penanda revisi dan Cash & Carry.
func TestInvoiceHTMLVersiDanPenanda(t *testing.T) {
	o := fixtureOrder("o1")
	o.Versi = 2
	o.IsCNC = true
	b, err := invoiceHTML(o)
	if err != nil {
		t.Fatalf("invoiceHTML: %v", err)
	}
	html := string(b)
	if !strings.Contains(html, "Revisi v2") {
		t.Error("invoice revisi harus menyebut versinya")
	}
	// Invoice hanya terbit untuk pesanan yang sudah diverifikasi lunas; C&C
	// (dibayar dari deposit) tetap LUNAS dengan keterangan Cash & Carry.
	if !strings.Contains(html, "LUNAS — DEPOSIT") {
		t.Errorf("penanda C&C salah: %s", cuplikan(html, "LUNAS", 120))
	}
	if strings.Contains(html, "jatuh tempo") {
		t.Error("invoice C&C tidak lagi memuat jatuh tempo")
	}
}

func TestInvoiceTempoRevisiMenunjukkanNilaiPerJatuhTempo(t *testing.T) {
	o := fixtureOrder("o1")
	o.IsTempo = true
	o.Versi = 2
	o.Total = 300_000
	o.TempoDueDate = time.Date(2026, 10, 27, 0, 0, 0, 0, time.UTC)
	o.TempoDueParts = []TempoDuePart{
		{DueDate: o.TempoDueDate, Amount: 250_000},
		{DueDate: time.Date(2026, 11, 5, 0, 0, 0, 0, time.UTC), Amount: 50_000},
	}
	b, err := invoiceHTML(o)
	if err != nil {
		t.Fatalf("invoiceHTML: %v", err)
	}
	html := string(b)
	for _, want := range []string{
		"PEMBAYARAN TEMPO — jatuh tempo sesuai rincian",
		"Rincian jatuh tempo:",
		"27 Oktober 2026", "Rp 250.000",
		"05 November 2026", "Rp 50.000",
	} {
		if !strings.Contains(html, want) {
			t.Errorf("invoice Tempo revisi harus memuat %q", want)
		}
	}
	if strings.Contains(html, "PEMBAYARAN TEMPO — jatuh tempo 27 Oktober 2026") {
		t.Fatal("seluruh total invoice tidak boleh digambarkan jatuh tempo pada tanggal awal")
	}
}

// TestTemplateMengEscapeNilaiDariDatabase menjaga nilai dari database tidak
// bisa menyuntikkan HTML ke dokumen.
func TestTemplateMengEscapeNilaiDariDatabase(t *testing.T) {
	o := fixtureOrder("o1")
	o.Cabang.Nama = `<script>alert("xss")</script>`
	o.Catatan = `<img src=x onerror=alert(1)>`
	b, err := invoiceHTML(o)
	if err != nil {
		t.Fatalf("invoiceHTML: %v", err)
	}
	html := string(b)
	// Markup mentah tidak boleh lolos; teks "onerror=alert" sendiri tidak
	// berbahaya selama tag-nya di-escape, jadi yang diperiksa adalah tag-nya.
	if strings.Contains(html, "<script>alert") || strings.Contains(html, "<img src=x") {
		t.Error("nilai dari database harus di-escape oleh html/template")
	}
	if !strings.Contains(html, "&lt;script&gt;") {
		t.Error("nilai yang di-escape tidak terlihat di dokumen")
	}
	s, err := suratJalanHTML(o)
	if err != nil {
		t.Fatalf("suratJalanHTML: %v", err)
	}
	if strings.Contains(string(s), "<script>alert") {
		t.Error("surat jalan juga harus meng-escape nilai dari database")
	}
}

// TestSuratJalanXLSXSatuBarisPerLine menjaga SystemDesign.md §8: header kolom
// tetap dan satu baris per order line pada berkas XLSX yang benar-benar valid.
func TestSuratJalanXLSXSatuBarisPerLine(t *testing.T) {
	o := fixtureOrder("o1")
	// Tambah baris packaging supaya kolom serial kosong ikut teruji.
	o.Lines = append(o.Lines, Line{LineNo: 3, Jenis: "packaging", Nama: "Biaya packaging",
		Qty: 1, HargaSatuan: 3000, Subtotal: 3000})

	b, err := suratJalanXLSX(o)
	if err != nil {
		t.Fatalf("suratJalanXLSX: %v", err)
	}
	if !bytes.HasPrefix(b, []byte("PK")) {
		t.Fatal("berkas XLSX tidak valid: bukan arsip zip")
	}

	f, err := excelize.OpenReader(bytes.NewReader(b))
	if err != nil {
		t.Fatalf("berkas XLSX tidak dapat dibuka excelize: %v", err)
	}
	defer func() { _ = f.Close() }()

	sheet := SheetSuratJalan
	if _, err := f.GetSheetIndex(sheet); err != nil {
		t.Fatalf("sheet %q tidak ada: %v", sheet, err)
	}

	// Kop dan identitas dokumen.
	if v, _ := f.GetCellValue(sheet, "A1"); v != "PT GRAHITA INDONESIA" {
		t.Errorf("A1 = %q", v)
	}
	if v, _ := f.GetCellValue(sheet, "A2"); v != "SURAT JALAN" {
		t.Errorf("A2 = %q", v)
	}
	if v, _ := f.GetCellValue(sheet, "B3"); v != "2026-10-0001" {
		t.Errorf("B3 nomor = %q", v)
	}
	if v, _ := f.GetCellValue(sheet, "D3"); v != "08 Oktober 2026" {
		t.Errorf("D3 tanggal = %q", v)
	}
	if v, _ := f.GetCellValue(sheet, "B4"); v != "Grahita Bandung" {
		t.Errorf("B4 cabang = %q", v)
	}

	// Header kolom tetap.
	header := []struct {
		sel string
		mau string
	}{
		{"A8", "No"},
		{"B8", "Serial Number"},
		{"C8", "Nama Instansi"},
		{"D8", "Cabang"},
		{"E8", "Jml Pcs"},
		{"F8", "Produk"},
		{"G8", "Harga/Pcs"},
		{"H8", "Produksi"},
		{"I8", "PI"},
		{"J8", "Expres"},
		{"K8", "Bea SPV"},
		{"L8", "Total Tagihan"},
		{"M8", "Ket"},
	}
	for _, h := range header {
		if v, _ := f.GetCellValue(sheet, h.sel); v != h.mau {
			t.Errorf("%s = %q, mau %q", h.sel, v, h.mau)
		}
	}

	// Satu baris per order line, urut line_no.
	mauBaris := [][]string{
		{"1", "20261008001", "TK A", "Grahita Bandung", "2", "Bio Magnetik", "2500000", "5000000", "0", "0", "0", "5000000", ""},
		{"2", "20261008002", "SD B", "Grahita Bandung", "1", "Bio Listrik", "3000", "3000", "0", "0", "0", "3000", ""},
		{"3", "-", "", "Grahita Bandung", "1", "Biaya packaging", "3000", "3000", "0", "0", "0", "3000", ""},
	}
	for i, mau := range mauBaris {
		row := rowAwal + i
		for j, kolom := range []string{"A", "B", "C", "D", "E", "F", "G", "H", "I", "J", "K", "L", "M"} {
			sel := kolom + itoa(row)
			v, err := f.GetCellValue(sheet, sel, excelize.Options{RawCellValue: true})
			if err != nil {
				t.Fatalf("baca %s: %v", sel, err)
			}
			if v != mau[j] {
				t.Errorf("%s = %q, mau %q", sel, v, mau[j])
			}
		}
	}
	// Tidak ada baris data berlebih.
	if v, _ := f.GetCellValue(sheet, "A"+itoa(rowAwal+len(mauBaris))); v != "" {
		t.Errorf("ada baris data berlebih: %q", v)
	}

	// Siap cetak: A4 mendatar, muat satu halaman ke samping, header dibekukan.
	layout, err := f.GetPageLayout(sheet)
	if err != nil {
		t.Fatalf("GetPageLayout: %v", err)
	}
	if layout.Orientation == nil || *layout.Orientation != "landscape" {
		t.Errorf("orientasi halaman = %v", layout.Orientation)
	}
	if layout.Size == nil || *layout.Size != 9 {
		t.Errorf("ukuran kertas bukan A4: %v", layout.Size)
	}
	if layout.FitToWidth == nil || *layout.FitToWidth != 1 {
		t.Errorf("fitToWidth = %v", layout.FitToWidth)
	}
	panes, err := f.GetPanes(sheet)
	if err != nil {
		t.Fatalf("GetPanes: %v", err)
	}
	if !panes.Freeze || panes.YSplit != rowHeader {
		t.Errorf("header tidak dibekukan: %+v", panes)
	}

	// Area cetak berhenti di baris data TERAKHIR — bukan satu baris setelahnya,
	// supaya tidak ada baris kosong yang ikut tercetak.
	mauName := map[string]string{
		"_xlnm.Print_Area":   fmt.Sprintf("'%s'!$A$1:$M$%d", sheet, rowAwal+len(mauBaris)-1),
		"_xlnm.Print_Titles": fmt.Sprintf("'%s'!$%d:$%d", sheet, rowHeader, rowHeader),
	}
	for _, dn := range f.GetDefinedName() {
		mau, ok := mauName[dn.Name]
		if !ok {
			continue
		}
		if dn.RefersTo != mau {
			t.Errorf("%s = %q, mau %q", dn.Name, dn.RefersTo, mau)
		}
		delete(mauName, dn.Name)
	}
	if len(mauName) > 0 {
		t.Errorf("defined name cetak tidak ditemukan: %v", mauName)
	}
}

// TestSuratJalanHTMLKonsistenDenganXLSX menjaga kedua berkas surat jalan
// memuat himpunan baris dan serial yang sama.
func TestSuratJalanHTMLKonsistenDenganXLSX(t *testing.T) {
	o := fixtureOrder("o1")
	b, err := suratJalanHTML(o)
	if err != nil {
		t.Fatalf("suratJalanHTML: %v", err)
	}
	html := string(b)
	for _, s := range []string{"SURAT JALAN", "2026-10-0001", "08 Oktober 2026",
		"Grahita Bandung", "20261008001", "20261008002", "Bio Magnetik", "Bio Listrik",
		"A4 landscape", "data:image/png;base64,", "Jml Pcs", "Harga/Pcs", "Produksi",
		"Expres", "Bea SPV", "Total Tagihan", "Penerima,", "Hormat kami,"} {
		if !strings.Contains(html, s) {
			t.Errorf("surat jalan HTML tidak memuat %q", s)
		}
	}
	// Tanggal bisnis dipakai apa adanya (BR-04/BR-11): tidak ada pergeseran
	// zona waktu pada dokumen.
	if strings.Contains(html, "7 Oktober 2026") {
		t.Error("tanggal bergeser satu hari — konversi zona waktu tidak diinginkan")
	}
}

func TestPDFMengelompokkanBarisTerakhirDanTandaTangan(t *testing.T) {
	o := fixtureOrder("o1")
	o.Lines = append(o.Lines, Line{LineNo: 3, SerialNumber: "20261008003"})
	for _, html := range []func(Order) ([]byte, error){invoiceHTML, suratJalanHTML} {
		b, err := html(o)
		if err != nil {
			t.Fatal(err)
		}
		group := strings.Index(string(b), `<tbody class="last-items">`)
		end := strings.LastIndex(string(b), "</tbody>")
		if group < 0 || end < group {
			t.Fatal("kelompok penutup tidak ditemukan")
		}
		last := string(b[group:end])
		if strings.Contains(last, "20261008001") || !strings.Contains(last, "20261008002") ||
			!strings.Contains(last, "20261008003") || !strings.Contains(last, "Hormat kami,") {
			t.Fatal("bagian penutup harus memuat dua baris terakhir dan tanda tangan")
		}
	}
}

// TestVersiRevisi kosmetik kecil: label versi dokumen.
func TestVersiRevisi(t *testing.T) {
	if got := versiRevisi(0); got != "" {
		t.Errorf("versi 0 = %q", got)
	}
	if got := versiRevisi(1); got != "Revisi v1" {
		t.Errorf("versi 1 = %q", got)
	}
	if got := versiRevisi(-1); got != "" {
		t.Errorf("versi negatif = %q", got)
	}
}

func itoa(n int) string {
	if n < 10 {
		return string(rune('0' + n))
	}
	return itoa(n/10) + string(rune('0'+n%10))
}

func cuplikan(s, mulai string, n int) string {
	i := strings.Index(s, mulai)
	if i < 0 {
		return "(tidak ditemukan)"
	}
	akhir := i + n
	if akhir > len(s) {
		akhir = len(s)
	}
	return s[i:akhir]
}
