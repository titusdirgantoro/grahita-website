# Pengamanan autentikasi dan sesi, 17 Desember 2026

Pembaruan 18 Desember: opsi 4A sudah diimplementasikan pada working tree.
Lihat [reservasi login atomik](login-rate-reservation-2026-12-18.md) untuk
perubahan dan validasi lanjutan poin 4. Status penundaan pada bagian 4 di
dokumen ini mencatat keputusan sebelum tindak lanjut tersebut.

Validasi awal dilakukan pada working tree branch `fix/auth-session-hardening`,
berbasis `dd3bcdab74cef44aa564b43e9fe1a0df59164d8d`. Catatan ini disusun sebelum
commit, push, dan rilis produksi. Pembaruan `README.md` sebelumnya ikut
disertakan dalam commit source.

Dokumen ini mencatat implementasi pilihan 1A, 2B, dan 3B serta verifikasi topologi
untuk poin 4. Laporan audit sebelumnya tetap menjadi catatan pemeriksaan source
sebelum perubahan ini; dokumen ini tidak mengubah klasifikasi temuan audit itu.

**1. Token reset setelah perubahan kredensial (1A)**

Migrasi `0038_revoke_reset_on_credential_change.sql` memasang trigger pada
`admin_users` dan `branch_users`. Perubahan nilai `password_hash` atau `email`
mencabut seluruh token reset yang belum dipakai dan belum dicabut untuk pasangan
`actor_kind` dan `user_id` yang bersangkutan.

Pencabutan berada dalam transaksi perubahan kredensial yang sama. Ini mencakup
perubahan melalui pengaturan akun, master cabang, ganti password, dan aktivasi.
Penulisan ulang nilai yang sama tidak mencabut token. Implementasi memory untuk
pengujian mengikuti perilaku tersebut.

Lokasi: `api/db/migrations/0038_revoke_reset_on_credential_change.sql`,
`api/internal/auth/memory.go`.

**2. Logout yang gagal dan percobaan ulang (2B)**

Kegagalan lookup atau pencabutan sesi diteruskan ke handler; handler mengembalikan
`503 UNAVAILABLE` dan tidak menghapus cookie sebagai tanda logout berhasil.
Token yang memang sudah tidak valid tetap diperlakukan secara idempoten.

Kedua portal mempertahankan pengguna saat permintaan gagal. Pesan kegagalan
menerima fokus agar terlihat ketika halaman sedang tergulir, termasuk pada
ponsel. Tombol pada profil dinonaktifkan selama permintaan berlangsung dan
menampilkan “Mengakhiri sesi...”. Pengalihan ke `/masuk` dilakukan setelah
logout berhasil.

API client mengambil CSRF melalui `GET /meta` bila cookie belum ada. Khusus
`403 CSRF_INVALID`, client mengambil CSRF kembali lalu mengulang sekali.
Kesalahan jaringan atau kode lain tidak diulang otomatis. Perilaku ini hanya
dipakai pada login/logout, tidak pada endpoint transaksi lain.

Lokasi: `api/internal/auth/service.go`,
`api/internal/httpapi/handlers_auth.go`,
`web/packages/api-client/src/index.ts`, serta `session.tsx`, `routes.tsx`,
dan `pages/shell-pages.tsx` pada kedua portal.

**3. CSRF dan origin login (3B)**

`POST /auth/login` sudah dikeluarkan dari pengecualian CSRF. Login memerlukan
`Content-Type: application/json` (parameter seperti `charset=utf-8` diterima).
Permintaan dengan `Sec-Fetch-Site: cross-site` atau `same-site` ditolak.
Jika `Origin` dikirim, scheme dan host harus sesuai portal yang sedang dibuka.
Klien nonbrowser tanpa `Origin` tetap wajib mengirim token CSRF yang cocok.

Portal memakai metode login API client yang melakukan bootstrap CSRF. Penolakan
CSRF, media type, atau origin terjadi sebelum pembuatan sesi. Penjagaan jenis
akun per host tetap berlaku.

Lokasi: `api/internal/httpapi/router.go`,
`api/internal/httpapi/handlers_auth.go`,
`web/packages/api-client/src/index.ts`.

**4. Verifikasi sebelum perubahan pembatas login**

Pemeriksaan runtime dilakukan read-only, tanpa mengirim percobaan login ke
produksi. Pada saat pemeriksaan:

- `grahita-prod-api-1` adalah satu-satunya container API pada proyek `grahita-prod`, dengan argumen `--mode=api`.
- `grahita-prod-worker-1` memakai `--mode=worker`, sehingga tidak dihitung sebagai instance API.
- `/etc/nginx/sites-enabled/grahita-tiusapp.conf` memetakan portal cabang ke `127.0.0.1:18180` dan portal admin ke `127.0.0.1:18181`.
- Caddy yang dipasang dari `/srv/grahita/infra/caddy/Caddyfile.host` meneruskan API kedua portal ke `api:8080`.

Topologi ini mendukung opsi 4A, reservasi slot percobaan login yang atomik di
memori satu proses. Pemeriksaan dan pencatatan limiter yang terpisah belum
diubah pada patch ini, mengikuti permintaan verifikasi dahulu. Jika jumlah
instance API bertambah, reservasi perlu memakai state bersama.

**Verifikasi dan batas pemeriksaan**

Semua build dan eksekusi pengujian memakai container terisolasi, root filesystem
dan source read-only, lingkungan kosong dengan allowlist, pengguna nonroot,
batas CPU/memori/PID/ukuran berkas/waktu, serta jaringan tanpa akses eksternal.
Koneksi pengujian memakai loopback dalam network namespace terisolasi dan
database dummy PostgreSQL 18. Tidak ada dependency yang diunduh.

Pengujian backend autentikasi lulus, termasuk penolakan token reset lama serta
propagasi kegagalan lookup/pencabutan sesi dan percobaan ulang logout.
Pengujian HTTP/PostgreSQL terarah lulus untuk empat kombinasi admin/cabang
dengan perubahan password/email, rollback transaksi, delapan kasus
CSRF/JSON/origin, isolasi sesi antar-host, dan cookie sesi host-only.

Pada frontend, 12 tes API client, 18 tes admin, dan 20 tes cabang yang relevan
lulus (50 kasus unik, dengan berkas profil dijalankan kembali setelah
penambahan fokus galat). Cakupan portal adalah `App`, `public-pages`, `profil`,
dan `session`. Pemeriksaan TypeScript kedua portal dan build API/kedua portal
lulus. Vite masih melaporkan peringatan chunk lebih dari 500 kB; optimasi bundle
tidak termasuk patch autentikasi ini.

Click-through Chrome pada build terakhir, dengan API dan database dummy nyata,
berhasil untuk kedua portal:

- Masuk dari halaman login membuka dashboard. Navigasi ke profil tetap memakai sesi server.
- Gangguan jaringan logout mempertahankan profil dan sesi server, menampilkan pesan galat, serta memindahkan fokus ke alert di viewport ponsel 390 px.
- Tombol profil memiliki target sentuh minimal 44 px, menerima fokus keyboard, dan tidak menimbulkan overflow horizontal pada viewport 390 px.
- Percobaan ulang melalui Enter membuka `/masuk`; `GET /auth/me` kemudian menolak sesi dengan 401.
- Simulasi `CSRF_INVALID` menghasilkan tepat urutan `logout → meta → logout`, lalu kembali ke login. Tidak ada uncaught JavaScript exception atau `console.error` pada alur yang diperiksa.

Simulasi gangguan dilakukan di browser fixture dengan membungkus fetch untuk
request logout. Tidak ada gangguan yang diberikan kepada service produksi.
Screenshot lokal diperiksa untuk memastikan teks galat terbaca dan terlihat
pada tema admin gelap maupun tema cabang terang.

Seluruh 38 migrasi Up berhasil dijalankan pada database dummy, termasuk lewat
binary aplikasi dan Goose. Pemeriksaan SQL tambahan membuktikan pencabutan
semua token tertunda, isolasi jenis aktor walau UUID sama, no-op yang tidak
mencabut token, dan rollback yang atomik. API dummy berhasil dijalankan ulang
dengan `docker restart grahita-auth-api-fixture`; status dan log startup diperiksa.

Percobaan menjalankan seluruh paket HTTP dengan cache compiler kosong mencapai
batas waktu. Hasil itu tidak dihitung sebagai lulusnya seluruh suite HTTP.
Kesimpulan validasi patch memakai tes terarah di atas. Build awal juga
mencapai batas waktu kompilasi; build ulang setelah cache tersedia berhasil.

SMTP, pengiriman email sebenarnya, object storage, worker, dan seluruh alur
transaksi di luar autentikasi tidak diuji ulang. Produksi tidak dimodifikasi
atau di-restart selama pekerjaan ini.

**Kebutuhan saat rilis**

Rilis memerlukan migrasi 38, binary API yang baru, serta build kedua portal.
Migrasi harus diterapkan agar pencabutan token pada penyimpanan PostgreSQL
berlaku. Down migration menghapus kedua trigger dan fungsi, sehingga
perlindungan pencabutan ini ikut dilepas. Tidak ada versi package atau module
yang dinaikkan.

**Antislop: arah dan alasan**

Mode `during` berasal dari pilihan sesi pengguna. Permukaan yang diperiksa
adalah perubahan login/logout, bukan audit ulang seluruh UI Grahita.
Arah visual mengikuti komponen dan identitas portal yang sudah ada:
`ENERGY 1 / RHYTHM 1 / MOTION 1`.

Warna danger menandai tindakan logout yang gagal. Layout mempertahankan urutan
halaman; alert di atas konten menerima fokus agar segera ditemukan.
Tipografi dan jarak mengikuti Notice/Button portal agar pesan mudah dibaca.
Ikon peringatan bawaan Notice menjelaskan status gagal. Target 44 px membantu
penggunaan tombol profil pada layar sentuh. Tidak ada aset visual baru.

**Delivery Gate: Hard Gate**

R-02 PASS: teks yang ditambahkan tidak mengandung em dash.

R-03 PASS: kedua portal diperiksa pada 390 px tanpa overflow; tombol profil minimal 44 px.

R-17 PASS: tidak ada angka pemasaran; angka pengujian berasal dari hasil tes.

R-18 PASS: patch tidak menambah testimonial atau identitas pelanggan.

R-23 PASS: memakai komponen/aset portal yang sudah ada, tanpa membuat aset baru.

R-24 PASS: alur memakai rute nyata `/profil` dan `/masuk`.

R-25 PASS: warna alert yang dibaca dari browser menghasilkan rasio 7,18:1 untuk admin dan 5,99:1 untuk cabang.

R-26 PASS: login membuka dashboard; logout/retry benar-benar mencabut sesi server.

R-27 PASS: status sesi kosong, pemuatan/pending, gagal, dan sukses dicakup implementasi serta tes sesi/profil.

R-28 PASS: patch tidak menambah FAQ.

R-32 PASS: fokus alert diuji; tombol profil menerima fokus dan retry dengan Enter berhasil.

R-33 PASS: perubahan UI ditulis langsung pada source melalui patch; tidak ada script pengganti CSS/source UI.

R-34 PASS: alert diperiksa pada tema admin gelap dan cabang terang yang memang dipakai portal.

R-35 PASS: kedua build dijalankan; click-through login, profil, logout gagal, retry keyboard, dan retry CSRF berhasil pada kedua portal.

R-36 PASS: laporan membedakan hasil uji lokal dari status produksi, tanpa klaim keamanan atau performa yang dibuat-buat.

R-37 PASS: arah mempertahankan identitas kedua portal dan dials dinyatakan sebelum perubahan UI.

R-38 PASS: copy menjelaskan status request nyata, tanpa konten pelanggan atau statistik buatan.

R-39 PASS: tombol native bernama Keluar memakai state disabled/pending; Notice memakai `role="alert"` dan fokus programatik.

R-40 PASS: patch tidak menambah media atau script pihak ketiga; tidak ada skor Lighthouse/Web Vitals yang diklaim.

**Delivery Gate: Purpose-Gate**

R-01 PASS: warna danger dipakai khusus kegagalan tindakan, mengikuti token warna portal.

R-04 PASS: ikon peringatan bawaan Notice terkait langsung dengan status gagal.

R-06 PASS: font komponen portal dipertahankan untuk konsistensi pembacaan.

R-07 PASS: patch tidak menambah pola background.

R-08 PASS: tidak ada panah dekoratif baru.

R-09 PASS: tidak ada badge dekoratif baru.

R-10 PASS: patch tidak menambah blur.

R-12 PASS: patch tidak menambah shadow.

R-13 PASS: patch tidak menambah glow.

R-14 PASS: pesan kegagalan memakai Notice, tanpa penambahan kartu fitur.

R-19 PASS: fokus dipakai untuk menemukan galat; tidak ada animasi baru. Browser juga dijalankan dengan preferensi reduced motion.

R-22 PASS: patch tidak menambah ilustrasi.

**Delivery Gate: Liveliness**

Dials PASS: ENERGY 1 / RHYTHM 1 / MOTION 1 dinyatakan dan diikuti pada feedback baru.

Konsistensi PASS: alert dan tombol mengikuti komposisi serta tipografi portal yang ada.

Focal point PASS: kegagalan logout menjadi satu pesan utama dan menerima fokus.

Whitespace PASS: padding Notice memisahkan pesan dari isi profil.

Accent PASS: danger memberi penanda kegagalan yang spesifik.

Identity PASS: komponen dan tema Grahita tetap terlihat pada kedua screenshot.

Design Read PASS: feedback administratif untuk pengguna Pusat/cabang, mengikuti bahasa visual portal yang ada.

**Delivery Gate: Craftsmanship dan Quality Locks**

C-1 PASS: alasan warna, layout, font, jarak, ikon, dan target sentuh dicatat di atas.

C-2 PASS: click-through membuktikan setiap tindakan yang diubah bekerja.

C-3 PASS: satu alert ditambahkan karena request dapat gagal.

C-4 PASS: gagal/sukses, keyboard, viewport ponsel, dan kedua tema portal diperiksa.

C-5 PASS: klaim hasil tes berasal dari output pengujian dan pemeriksaan runtime read-only.

R-05 PASS: urutan halaman mengikuti alur profil yang ada; patch tidak menambah section template.

R-11 PASS: radius berasal dari komponen Notice/Button portal.

R-15 PASS: label Keluar dan Mengakhiri sesi... menyebut tindakan yang dilakukan.

R-16 PASS: copy yang ditambahkan tidak memakai buzzword pemasaran.

R-20 PASS: screenshot mempertahankan identitas Grahita dan perbedaan tema Pusat/cabang.

R-21 PASS: tema kedua portal mengikuti source saat ini; patch tidak mengubah kebijakan tema.

R-29 PASS: warna tambahan memakai token danger yang sudah tersedia.

R-30 PASS: komponen berasal dari Grahita sendiri.

R-31 PASS: alasan keputusan visual utama tercatat dalam bagian arah dan alasan.
