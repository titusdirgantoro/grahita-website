package httpapi

import (
	"fmt"
	"net/http"
	"strings"
	"testing"

	"github.com/xuri/excelize/v2"
)

func TestPGHistoryTransferThreeSources(t *testing.T) {
	f := newPGFixture(t)
	ctx := t.Context()
	admin, adminCSRF := pgLogin(t, f.srv, "rina@example.test", "rahasia123")
	manager, managerCSRF := pgLogin(t, f.srv, "budi@example.test", "rahasia123")
	cabang, csrf := pgLogin(t, f.srv, "a@example.test", "rahasia123")
	orderID := buatDraftHTTP(t, f, cabang, csrf, produkKode(t, f, "P-01"), 1)["id"].(string)
	var bankID, accountNumber, adminID string
	if err := f.pool.QueryRow(ctx, "SELECT id, nomor FROM bank_accounts ORDER BY id LIMIT 1").Scan(&bankID, &accountNumber); err != nil {
		t.Fatal(err)
	}
	if err := f.pool.QueryRow(ctx, "SELECT id FROM admin_users WHERE role='superadmin' LIMIT 1").Scan(&adminID); err != nil {
		t.Fatal(err)
	}
	addProof := func(purpose, name string, owner *string, date *string, amount *int64) string {
		t.Helper()
		var id string
		if err := f.pool.QueryRow(ctx, `INSERT INTO payment_proofs
(order_id,branch_id,purpose,storage_key,nama_file,mime_type,ukuran_byte,sha256,uploaded_by_kind,ocr_tanggal,ocr_nominal)
VALUES ($1,$2,$3,$4,$4,'image/png',100,digest($4,'sha256'),'branch',$5::text::date,$6)
RETURNING id`, owner, f.branchA, purpose, name, date, amount).Scan(&id); err != nil {
			t.Fatal(err)
		}
		return id
	}

	date := "2026-12-01"
	amount := int64(120000)
	orderProof := addProof("order_payment", "order.png", &orderID, &date, &amount)
	second := addProof("order_payment", "order-2.png", &orderID, nil, nil)
	topup := addProof("deposit_topup", "topup.png", nil, nil, nil)
	tempo := addProof("tempo_repayment", "tempo.png", nil, &date, nil)
	if _, err := f.pool.Exec(ctx, `INSERT INTO verification_logs
(order_id,metode,total_pesanan,total_terbaca,hasil,admin_id,destination_results)
VALUES ($1,'manual',120000,500000,'cocok',$2,jsonb_build_array(
jsonb_build_object('payment_proof_id',$3::text,'bank_account_id',$5::text,'status','allowed'),
jsonb_build_object('payment_proof_id',$4::text,'bank_account_id',$5::text,'status','allowed')))`,
		orderID, adminID, orderProof, second, bankID); err != nil {
		t.Fatal(err)
	}
	if _, err := f.pool.Exec(ctx, `INSERT INTO deposit_topups
(branch_id,bank_account_id,status,declared_amount,verified_amount,payment_proof_id,verified_by,verified_at,created_by_kind)
VALUES ($1,$2,'verified',201000,200000,$3,$4,now(),'branch')`, f.branchA, bankID, topup, adminID); err != nil {
		t.Fatal(err)
	}
	if _, err := f.pool.Exec(ctx, `INSERT INTO tempo_receipts
(branch_id,payment_proof_id,bank_account_id,declared_amount,verified_amount,status,verified_by,verified_at)
VALUES ($1,$2,$3,301000,300000,'verified',$4,now())`, f.branchA, tempo, bankID, adminID); err != nil {
		t.Fatal(err)
	}
	path := f.srv.URL + "/api/v1/admin/transfer-history"
	for _, suffix := range []string{"", "/export", "/" + orderProof + "/preview"} {
		code, _, _ := apiReq(t, http.DefaultClient, http.MethodGet, path+suffix, "", manager, "")
		if code != http.StatusForbidden {
			t.Fatalf("Manager tidak boleh mengakses %s: %d", suffix, code)
		}
	}
	code, body, _ := apiReq(t, http.DefaultClient, http.MethodGet, path, "", admin, "")
	if code != http.StatusOK {
		t.Fatalf("riwayat transfer: %d %v", code, body)
	}
	seen := map[string]map[string]any{}
	for _, raw := range dataMap(t, body)["items"].([]any) {
		row := raw.(map[string]any)
		seen[row["id"].(string)] = row
	}
	if len(seen) != 4 || seen[orderProof]["amount"] != float64(amount) ||
		seen[orderProof]["account_number"] != accountNumber || seen[second]["amount"] != nil ||
		seen[topup]["amount"] != float64(200000) || seen[tempo]["amount"] != float64(300000) {
		t.Fatalf("bukti atau nominal ganda/tidak lengkap: %v", seen)
	}
	code, body, _ = apiReq(t, http.DefaultClient, http.MethodGet, path+"?dari="+date+"&sampai="+date+"&cabang="+f.branchA, "", admin, "")
	if code != http.StatusOK || len(dataMap(t, body)["items"].([]any)) != 2 {
		t.Fatalf("filter tanggal transfer: %d %v", code, body)
	}
	request, err := http.NewRequest(http.MethodGet, path+"/export?dari="+date+"&sampai="+date, nil)
	if err != nil {
		t.Fatal(err)
	}
	for _, cookie := range admin {
		request.AddCookie(cookie)
	}
	response, err := http.DefaultClient.Do(request)
	if err != nil {
		t.Fatal(err)
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		t.Fatalf("ekspor gagal: %d", response.StatusCode)
	}
	workbook, err := excelize.OpenReader(response.Body)
	if err != nil {
		t.Fatal(err)
	}
	defer workbook.Close()
	rows, err := workbook.GetRows("TRANSFERAN")
	if err != nil || len(rows) != 3 || !strings.Contains(strings.Join(rows[0], "|"), accountNumber) {
		t.Fatalf("ekspor tidak memuat header rekening dan dua transaksi: %v / %v", rows, err)
	}
	if got := strings.Join(append(rows[1], rows[2]...), "|"); !strings.Contains(got, "300000") || !strings.Contains(got, "120000") {
		t.Fatalf("nominal ekspor tidak lengkap: %v", rows)
	}

	edit := func(id, payload string, want int) {
		t.Helper()
		code, body, _ := apiReq(t, http.DefaultClient, http.MethodPatch, path+"/"+id, payload, admin, adminCSRF)
		if code != want {
			t.Fatalf("koreksi transfer ingin %d, dapat %d: %v", want, code, body)
		}
	}
	editPayload := `{"revision":0,"transfer_date":"2026-12-03","amount":123456}`
	for _, check := range []struct {
		method, suffix, payload, csrf string
	}{
		{http.MethodPatch, "/" + orderProof, editPayload, managerCSRF},
		{http.MethodGet, "/" + orderProof + "/changes", "", ""},
	} {
		code, body, _ := apiReq(t, http.DefaultClient, check.method, path+check.suffix, check.payload, manager, check.csrf)
		if code != http.StatusForbidden {
			t.Fatalf("Manager tidak boleh koreksi atau baca audit: %d %v", code, body)
		}
	}
	edit(orderProof, `{"revision":0,"amount":0}`, http.StatusBadRequest)
	edit(orderProof, `{"revision":0,"transfer_date":"2026-02-31"}`, http.StatusBadRequest)
	edit(orderProof, `{"revision":0,"account_number":"123","amount":1}`, http.StatusBadRequest)
	edit(orderProof, `{"amount":1}`, http.StatusBadRequest)
	edit(orderProof, editPayload, http.StatusNoContent)
	edit(orderProof, `{"revision":0,"amount":123457}`, http.StatusConflict)
	edit(orderProof, `{"revision":1,"amount":123456}`, http.StatusNoContent)
	edit(orderProof, `{"revision":1,"amount":123457}`, http.StatusNoContent)
	edit(topup, `{"revision":0,"transfer_date":"2026-12-03"}`, http.StatusNoContent)
	edit(tempo, `{"revision":0,"amount":310000}`, http.StatusNoContent)
	edit(second, `{"revision":0,"amount":10000}`, http.StatusNoContent)
	code, body, _ = apiReq(t, http.DefaultClient, http.MethodGet,
		path+"?dari=2026-12-03&sampai=2026-12-03&cabang="+f.branchA, "", admin, "")
	if code != http.StatusOK {
		t.Fatalf("filter tanggal koreksi: %d %v", code, body)
	}
	items := dataMap(t, body)["items"].([]any)
	seen = make(map[string]map[string]any)
	for _, item := range items {
		row := item.(map[string]any)
		seen[row["id"].(string)] = row
	}
	if len(items) != 2 || seen[orderProof]["amount"] != float64(123457) ||
		seen[orderProof]["amount_source"] != "corrected" || seen[orderProof]["date_corrected"] != true ||
		seen[topup]["amount"] != float64(200000) || seen[topup]["amount_source"] != "verified" {
		t.Fatalf("filter atau nominal koreksi salah: %v", items)
	}
	code, body, _ = apiReq(t, http.DefaultClient, http.MethodGet, path+"/"+orderProof+"/changes", "", admin, "")
	if code != http.StatusOK {
		t.Fatalf("baca audit: %d %v", code, body)
	}
	changes := dataMap(t, body)["items"].([]any)
	if len(changes) != 2 {
		t.Fatalf("perubahan tanpa efek tidak semestinya masuk log: %v", changes)
	}
	newest := changes[0].(map[string]any)
	first := changes[1].(map[string]any)
	if newest["before"].(map[string]any)["amount"] != float64(123456) ||
		newest["after"].(map[string]any)["amount"] != float64(123457) ||
		first["before"].(map[string]any)["transfer_date"] != date ||
		first["after"].(map[string]any)["transfer_date"] != "2026-12-03" ||
		first["actor_nama"] == "" || first["at"] == nil {
		t.Fatalf("snapshot audit tidak lengkap: %v", changes)
	}
	code, body, _ = apiReq(t, http.DefaultClient, http.MethodGet, path+"/"+orderProof+"/changes?before=2", "", admin, "")
	if code != http.StatusOK || len(dataMap(t, body)["items"].([]any)) != 1 {
		t.Fatalf("cursor riwayat koreksi: %d %v", code, body)
	}
	request.URL.RawQuery = "dari=2026-12-03&sampai=2026-12-03"
	correctedExport, err := http.DefaultClient.Do(request)
	if err != nil {
		t.Fatal(err)
	}
	defer correctedExport.Body.Close()
	if correctedExport.StatusCode != http.StatusOK {
		t.Fatalf("ekspor koreksi: %d", correctedExport.StatusCode)
	}
	correctedBook, err := excelize.OpenReader(correctedExport.Body)
	if err != nil {
		t.Fatal(err)
	}
	defer correctedBook.Close()
	correctedRows, err := correctedBook.GetRows("TRANSFERAN")
	if err != nil || len(correctedRows) != 3 ||
		!strings.Contains(strings.Join(append(correctedRows[1], correctedRows[2]...), "|"), "123457") {
		t.Fatalf("ekspor tidak memuat nilai koreksi: %v / %v", correctedRows, err)
	}
	var ocrDate string
	var ocrAmount, tempoVerified, topupVerified int64
	err = f.pool.QueryRow(ctx, `SELECT p.ocr_tanggal::text, p.ocr_nominal, tr.verified_amount, dt.verified_amount
FROM payment_proofs p CROSS JOIN tempo_receipts tr CROSS JOIN deposit_topups dt
WHERE p.id=$1 AND tr.payment_proof_id=$2 AND dt.payment_proof_id=$3`, orderProof, tempo, topup).
		Scan(&ocrDate, &ocrAmount, &tempoVerified, &topupVerified)
	if err != nil || ocrDate != date || ocrAmount != amount || tempoVerified != 300000 || topupVerified != 200000 {
		t.Fatalf("koreksi mengubah data sumber: %q %d %d %d / %v", ocrDate, ocrAmount, tempoVerified, topupVerified, err)
	}
}

func TestPGFixedServiceFeesOnDraftAndTempoSubmit(t *testing.T) {
	f := newPGFixture(t)
	if _, err := f.pool.Exec(t.Context(), `UPDATE branches SET is_tempo=true, tanggal_bayar=5 WHERE id=$1`, f.branchA); err != nil {
		t.Fatal(err)
	}
	cookies, csrf := pgLogin(t, f.srv, "a@example.test", "rahasia123")
	product := produkKode(t, f, "P-01")
	var regular int64
	if err := f.pool.QueryRow(t.Context(), `SELECT harga FROM branch_prices WHERE branch_id=$1 AND product_id=$2`, f.branchA, product).Scan(&regular); err != nil {
		t.Fatal(err)
	}
	status, draft, _ := apiReq(t, http.DefaultClient, http.MethodPost, f.srv.URL+"/api/v1/orders", fmt.Sprintf(`{"lines":[
{"product_id":%q,"nama_instansi":"Instansi Express","qty":3,"service_level":"express"},
{"product_id":%q,"nama_instansi":"Instansi Super Express","qty":2,"service_level":"super_express"}]}`, product, product), cookies, csrf)
	expected := float64(5*regular + 250000)
	if status != http.StatusCreated || dataMap(t, draft)["total"] != expected {
		t.Fatalf("draft tarif tetap: status %d, ingin total %v, dapat %v", status, expected, draft)
	}
	id := dataMap(t, draft)["id"].(string)
	response, submitted := multipartSubmit(t, f.srv.URL+"/api/v1/orders/"+id+"/submit", cookies, csrf, nil, "", "tempo")
	if response.StatusCode != http.StatusOK || dataMap(t, submitted)["total"] != expected {
		t.Fatalf("submit tarif tetap: %d %v", response.StatusCode, submitted)
	}
	var fee, subtotal int64
	if err := f.pool.QueryRow(t.Context(), `SELECT service_fee,subtotal FROM order_lines WHERE order_id=$1 AND line_no=1`, id).Scan(&fee, &subtotal); err != nil {
		t.Fatal(err)
	}
	if fee != 100000 || subtotal != 3*regular+100000 {
		t.Fatalf("qty mengalikan biaya layanan: fee=%d subtotal=%d", fee, subtotal)
	}

	admin, adminCSRF := pgLogin(t, f.srv, "rina@example.test", "rahasia123")
	status, approved, _ := apiReq(t, http.DefaultClient, http.MethodPost, f.srv.URL+"/api/v1/admin/orders/"+id+"/approve-tempo", "{}", admin, adminCSRF)
	if status != http.StatusOK {
		t.Fatalf("approve Tempo: %d %v", status, approved)
	}
	if _, err := f.selesai.PesananSelesai(t.Context(), id); err != nil {
		t.Fatal(err)
	}
	payload := reviseBody("Tambah pcs pada layanan tetap", fmt.Sprintf(`{"line_no":1,"qty":4,"harga_satuan":%d},{"line_no":2,"qty":2,"harga_satuan":%d}`, regular, regular))
	status, revised := reviseHTTP(t, f, admin, adminCSRF, id, payload)
	if status != http.StatusOK || dataMap(t, revised)["total"] != float64(6*regular+250000) {
		t.Fatalf("revisi mengubah biaya tetap: %d %v", status, revised)
	}
	var certificate string
	if err := f.pool.QueryRow(t.Context(), `INSERT INTO products(kode,nama,jenis,harga_default,urutan)
VALUES('P-SER-FEE','Sertifikat Uji Biaya Layanan','sertifikat',0,99) RETURNING id::text`).Scan(&certificate); err != nil {
		t.Fatal(err)
	}
	if _, err := f.pool.Exec(t.Context(), `INSERT INTO branch_prices(branch_id,product_id,harga) VALUES($1,$2,0)`, f.branchA, certificate); err != nil {
		t.Fatal(err)
	}
	setSetting(t, f, "biaya_packaging", "3000")
	status, draft, _ = apiReq(t, http.DefaultClient, http.MethodPost, f.srv.URL+"/api/v1/orders",
		fmt.Sprintf(`{"lines":[{"product_id":%q,"nama_instansi":"Instansi Sertifikat","qty":5,"service_level":"super_express"}]}`, certificate), cookies, csrf)
	if status != http.StatusCreated || dataMap(t, draft)["total"] != float64(153000) {
		t.Fatalf("Sertifikat harus mengenakan layanan sekali dan packaging: %d %v", status, draft)
	}

}
