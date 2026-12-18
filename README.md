# Grahita Portal — Sistem Pemesanan Cabang

Grahita menghubungkan hasil pemeriksaan, pemesanan cabang, pembayaran,
pengiriman dokumen resmi, dan pelaporan. Dua portal React memakai satu API Go
dan PostgreSQL. Worker River menjalankan pekerjaan latar belakang seperti
pembuatan dokumen, pengiriman email, ekspor Excel, dan notifikasi perangkat.

Rujukan proyek mencakup [PRD](docs/PRD.md), [desain sistem](docs/SystemDesign.md),
[arsitektur](docs/Architecture.md), [model data](docs/Database.md), dan
[kontrak OpenAPI](openapi/openapi.yaml).

---

## Portal produksi

- [Portal Cabang](https://grahita-branch.tiusapp.com/) untuk hasil, pesanan,
  pembayaran, invoice, dan laporan cabang sendiri.
- [Portal Admin](https://grahita-admin.tiusapp.com/) untuk operasional Pusat,
  pembayaran, master, dan laporan lintas cabang sesuai hak akses.

Host lama `grahita-branch.tiusclaw.com` dan `grahita-admin.tiusclaw.com`
mengalihkan ke host produksi masing-masing. Halaman Admin memakai rute di
root, misalnya `/hasil`. Endpoint administrasi memakai `/api/v1/admin`. Kedua
portal memanggil API pada origin masing-masing.

## Alur dari impor hingga pelaporan

### Upload Hasil dan draft pesanan

1. Superadmin menyiapkan **Kode Cabang** di master **Cabang**, lalu memasangkan
   **Kode Produk** dengan **Kategori Produk** di katalog. Kode produk unik
   dalam satu kategori. Kode yang sama dapat dipakai di kategori lain.
   Tetapkan tarif cabang untuk produk yang akan dipesan.
2. Dari **Upload Hasil** (`/hasil`), unggah satu file `.xlsx` berisi satu sheet,
   maksimal 10 MiB. Isi sel A1 dengan `Klasikal` atau `Individual`. Baris kedua
   wajib memuat header `NAMA`, `INSTANSI`, `KODE HASIL`, dan `KODE CABANG`.
   Kolom `NO` opsional. Isi `INSTANSI` wajib untuk Klasikal dan boleh kosong
   untuk Individual. `KODE HASIL` merujuk ke kode produk dalam kategori di A1.
   Untuk workbook dengan tab `KLASIKAL` dan `IDV`, pisahkan per tab dan ubah
   A1 dari `INDIVIDU` menjadi `Individual` di file hasil pemisahan tab `IDV`.
3. Sistem mengelompokkan Klasikal per cabang, produk, dan instansi. Individual
   dikelompokkan per cabang, produk, dan nama. Setiap baris sumber dihitung
   sebagai 1 pcs. Impor memerlukan kode cabang dan produk yang aktif. File
   yang sama ditolak jika diunggah ulang.
4. Di **Pesanan**, cabang memilih kelompok hasil miliknya yang siap dipesan.
   Produk, nama atau instansi, dan jumlah berasal dari impor. Harga berasal
   dari tarif cabang yang disimpan di server. Kelompok yang sudah dipakai
   menampilkan status pesanan terkait dan terlindung dari pemakaian ganda.
5. Tenggat bawaan adalah satu bulan kalender sejak impor berhasil. Superadmin
   dapat menentukan jumlah hari saat unggah. Worker mengantre email pengingat
   H-3, H-1, dan hari H ke alamat cabang aktif yang masih memiliki hasil belum
   dipesan. Hasil yang lewat tenggat ikut masuk saat cabang membuat draft baru
   yang kompatibel.

### Pembayaran, dokumen, dan hasil resmi

1. Cabang mengirim draft dengan metode yang tersedia untuk cabangnya. Transfer
   memakai rekening efektif dan bukti. Deposit memakai saldo cabang dan
   memerlukan bukti transfer bila ada selisih. Tempo dapat memakai Deposit
   sebagai pembayaran awal dan tunduk pada plafon serta aturan penahanan
   cabang. Pengajuan top-up menambah saldo Deposit setelah disetujui
   Superadmin.
2. Superadmin memverifikasi pesanan Transfer atau Deposit. Untuk Tempo,
   Superadmin menyetujui pesanan agar Invoice dan Surat Jalan terbit. Tempo
   berstatus `approved_unpaid` selama masih ada piutang, lalu `done` setelah
   lunas. Portal Cabang menampilkan tagihan, pelunasan, dan Surat Tagihan
   Tempo PDF.
3. Pada pesanan Selesai, Manager atau Superadmin membuka **PDF hasil resmi**
   dari **Upload Hasil**. Setiap kelompok menerima 1–6 PDF, maksimal 100 MiB
   per file. **Kirim Hasil** mengantre email. Jika total PDF paling banyak
   17 MiB, email menyertakan lampiran. Untuk total yang lebih besar, email
   memakai tautan ke portal. Cabang masuk ke portal untuk membuka PDF dengan
   hak akses cabangnya. Status dan aksi kirim ulang untuk email gagal tersedia
   pada kelompok hasil.

### Reporting dan notifikasi perangkat

- **Beranda Cabang** menampilkan saldo Deposit. **Dashboard Admin** khusus
  Superadmin menampilkan produk terlaris berdasarkan pcs pada periode
  terpilih, dengan menghitung pesanan Selesai dan pesanan Tempo yang sudah
  disetujui.
- **Reporting** tersedia bagi cabang untuk datanya sendiri, serta bagi
  Manager dan Superadmin untuk cakupan lintas cabang. Filter kategori berlaku
  pada item pesanan. Neraca memakai cakupan cabang dan rentang tanggal untuk
  menghitung saldo awal, mutasi, dan saldo akhir Deposit dan Piutang Tempo.
  Ekspor Excel diproses worker dan memuat kedua lembar saldo tersebut.
- **Riwayat Transfer**, termasuk koreksi dan ekspor buktinya, khusus
  Superadmin. Ekspor piutang dari menu **Tagihan cabang** juga khusus
  Superadmin. Manager tetap bisa melihat tagihan dan memakai ekspor
  **Reporting**.
- **Web Push** tersedia dari **Profil** setelah portal dipasang sebagai
  aplikasi, pengguna masuk, dan izin notifikasi diberikan. Cabang menerima
  pembaruan hasil siap dipesan dan verifikasi pesanan, top-up, atau pelunasan
  Tempo. Admin menerima pembaruan pesanan masuk, impor hasil berhasil, dan
  email hasil resmi terkirim.
- API dan worker memakai konfigurasi `PUSH_VAPID_PUBLIC_KEY`,
  `PUSH_VAPID_PRIVATE_KEY`, dan `PUSH_VAPID_CONTACT` dari environment.
  Kedua portal menyajikan `manifest.webmanifest` dan mendaftarkan
  `/push-worker.js?v=1`. Kunci privat disimpan pada konfigurasi server.

---

## Prasyarat

- Docker Engine 24+ dan Docker Compose v2
- (untuk pengembangan tanpa container) Go 1.27+, Node 22+
- Port host yang dipakai: `8080`, `8081`, `8088`, `8025`, `9000`, `9001`, `5433`

### Toolchain Go pada runner/pengembang

Target Makefile backend **tidak mengandalkan `go` sudah ada di PATH**.
`scripts/go-env.sh` memilih biner Go >= 1.27 secara deterministik
(`GRAHITA_GO` → `$GOROOT/bin` → `$HOME/toolchain/go/bin` → PATH), dan Makefile
memakai jalur itu untuk `test`/`vet`/`test-integrasi`/`build`/`lint` sekaligus
menambahkannya ke PATH resep. Pada runner yang `go`-nya belum ada di PATH:

```bash
make toolchain-cek                 # laporkan jalur + versi toolchain yang dipakai resep
make test                          # gerbang unit backend (tanpa set PATH manual)
eval "$(./scripts/go-env.sh --export)"   # hanya bila memanggil perkakas Go langsung:
cd api && golangci-lint run ./...  # setara: make lint
```

`make lint-diri` menjalankan kendali positif+negatif pemilih toolchain
(kandidat versi salah harus ditolak, dan target Makefile harus **gagal** bila
toolchain tidak teresolusi). Bila runner benar-benar belum punya Go
1.27.x, setel `GRAHITA_GO=/jalur/ke/go` atau pasang di `$HOME/toolchain/go`.

Target Go bersifat **fail-closed**: bila `GO`/`GOLANGCI_LINT` tidak teresolusi
(mis. `GRAHITA_GO` salah, atau tidak ada kandidat), `make test`/`vet`/`build`/
`lint`/`toolchain-cek` berhenti dengan pesan `GALAT toolchain: …` dan exit != 0
— jadi pada jalur yang melewati pemilih toolchain target tidak pernah "hijau
tanpa menjalankan satu tes pun". Batasnya: override eksplisit dari command line
(`make test GO=/jalur/ke/go`, `make lint GOLANGCI_LINT=/jalur/ke/golangci-lint`)
sengaja **tidak** melewati pemilih sehingga versinya tidak divalidasi; bila
menunjuk biner lain yang selalu exit 0 (mis. `/usr/bin/true`), hasilnya memang
exit 0 tanpa menjalankan tes/lint.

## Instalasi di Ubuntu 24.04 LTS

Langkah ini membuat instalasi lokal baru dengan database kosong, penyimpanan
RustFS, dan email uji di Mailpit. Docker membangun API dan kedua portal, jadi
Go dan Node.js di host hanya diperlukan jika menjalankan perkakas pengembangan
di luar container. Untuk domain publik, lihat [Produksi](#produksi).

### 1. Pasang Docker dan Compose

Pasang perkakas dasar dengan akun yang memiliki akses `sudo`.

```bash
sudo apt update
sudo apt install -y ca-certificates curl git make
```

Jika Docker belum terpasang, tambahkan repositori Docker untuk Ubuntu 24.04
(`noble`) lalu pasang Engine dan plugin Compose. Jika Docker sudah berjalan,
lanjutkan langsung ke pemeriksaan versi di bawah. Panduan ini memakai Docker
Compose v2.24.4 atau lebih baru untuk mendukung `!override`.
[Panduan Docker untuk Ubuntu](https://docs.docker.com/engine/install/ubuntu/) · [Aturan penggabungan Compose](https://docs.docker.com/reference/compose-file/merge/)

```bash
sudo install -d -m 0755 /etc/apt/keyrings
sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
sudo chmod a+r /etc/apt/keyrings/docker.asc
sudo tee /etc/apt/sources.list.d/docker.sources >/dev/null <<EOF
Types: deb
URIs: https://download.docker.com/linux/ubuntu
Suites: noble
Components: stable
Architectures: $(dpkg --print-architecture)
Signed-By: /etc/apt/keyrings/docker.asc
EOF
sudo apt update
sudo apt install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
sudo systemctl enable --now docker
```

```bash
sudo docker compose version
sudo docker run --rm hello-world
```

### 2. Ambil repo dan atur lingkungan lokal

Gunakan akun GitHub yang punya akses ke repo. Branch berikut memuat alur
Upload Hasil yang dijelaskan di README ini.

```bash
git clone --branch feat/hasil-pesanan-grahita https://github.com/titusdirgantoro/grahita-website.git
cd grahita-website
install -m 600 .env.example .env
sed -i \
  -e 's|^CUSTOMER_HOST=.*|CUSTOMER_HOST=localhost:8080|' \
  -e 's|^ADMIN_HOST=.*|ADMIN_HOST=localhost:8081|' \
  -e 's|^PUBLIC_SCHEME=.*|PUBLIC_SCHEME=http|' \
  -e 's|^S3_ENDPOINT=.*|S3_ENDPOINT=http://grahita-storage.test:9000|' \
  .env
```

Tambahkan `127.0.0.1 grahita-storage.test` ke `/etc/hosts` pada Ubuntu yang
menjalankan browser. Nama ini dipakai oleh API dan browser agar tautan unduh
S3 yang ditandatangani tetap memakai host yang sama.

Di direktori repo, buat `docker-compose.override.yml` dengan isi berikut.
Override membatasi port ke loopback, memasang volume PostgreSQL 18 di
`/var/lib/postgresql`, dan memakai RustFS sebagai penyimpanan S3.
AWS CLI menyiapkan bucket yang namanya diambil dari `.env`.
[Volume image PostgreSQL](https://github.com/docker-library/docs/blob/master/postgres/README.md#pgdata) · [RustFS di Docker](https://docs.rustfs.com/en/installation/container/docker)

```yaml
name: grahita-lokal

services:
  postgres:
    ports: !override ["127.0.0.1:${POSTGRES_PORT:-5433}:5432"]
    volumes: !override ["pgdata:/var/lib/postgresql"]
  minio:
    image: rustfs/rustfs@sha256:1803faef57627e2d9c2e7d89d655d712ddded5389040054987163043fecb6a3c
    command: ["rustfs"]
    ports: !override ["127.0.0.1:9000:9000", "127.0.0.1:9001:9001"]
    environment: !override
      RUSTFS_ACCESS_KEY: ${S3_ACCESS_KEY:-grahita}
      RUSTFS_SECRET_KEY: ${S3_SECRET_KEY:-grahita123}
      RUSTFS_CONSOLE_ENABLE: "true"
    healthcheck:
      test: ["CMD", "curl", "-fsS", "http://127.0.0.1:9000/health"]
    networks:
      default:
        aliases: [grahita-storage.test]
  minio-init:
    image: amazon/aws-cli:2.37.12
    environment:
      AWS_ACCESS_KEY_ID: ${S3_ACCESS_KEY:-grahita}
      AWS_SECRET_ACCESS_KEY: ${S3_SECRET_KEY:-grahita123}
      AWS_DEFAULT_REGION: us-east-1
      S3_BUCKET: ${S3_BUCKET:-grahita}
    entrypoint:
      - /bin/sh
      - -ec
      - |
        aws --endpoint-url http://minio:9000 s3api head-bucket --bucket "$$S3_BUCKET" ||
          aws --endpoint-url http://minio:9000 s3api create-bucket --bucket "$$S3_BUCKET"
  mailpit:
    ports: !override ["127.0.0.1:8025:8025"]
  api:
    ports: !override ["127.0.0.1:8088:8080"]
    depends_on:
      minio-init:
        condition: service_completed_successfully
  worker:
    depends_on:
      minio-init:
        condition: service_completed_successfully
  web:
    ports: !override ["127.0.0.1:8080:80", "127.0.0.1:8081:81"]
```

### 3. Jalankan instalasi pertama dan buat data uji

```bash
sudo docker compose config --quiet
sudo docker compose up -d --build --wait --wait-timeout 180
sudo docker compose ps -a
make smoke
```

Service `migrate` dan `minio-init` selesai dengan kode `0` setelah skema
dan bucket dibuat. Jika pemeriksaan gagal, lihat
`sudo docker compose logs --tail=80 migrate minio-init api worker`.
Gunakan `sudo docker restart grahita-lokal-api-1` jika hanya perlu
me-restart container API yang sudah berjalan.

Untuk membuat akun uji, masukkan kata sandi minimal 8 karakter yang memuat
huruf dan angka. Gunakan hanya pada database lokal.

```bash
read -rsp 'Kata sandi akun uji: ' SEED_PASSWORD
printf '\n'
export SEED_PASSWORD
sudo --preserve-env=SEED_PASSWORD docker compose run --rm -e SEED_PASSWORD seed
unset SEED_PASSWORD
```

- Portal Cabang di <http://localhost:8080>. Masuk memakai
  `bandung@grahitaindonesia.com` setelah seed.
- Portal Admin di <http://localhost:8081>. Akun uji Superadmin adalah
  `rina@grahitaindonesia.com` dan akun Manager adalah
  `budi@grahitaindonesia.com`.
- Mailpit di <http://localhost:8025>. Konsol RustFS di <http://localhost:9001>
  memakai `S3_ACCESS_KEY` dan `S3_SECRET_KEY` dari `.env`.

Seed juga menyiapkan produk, cabang, tarif, dan rekening contoh. Gunakan
profil browser berbeda jika ingin masuk ke kedua portal bersamaan, karena
cookie `localhost` berlaku di kedua port.

Jika Ubuntu berjalan di VM, jalankan perintah berikut di komputer yang
membuka browser. Ganti `user@alamat-vm` dengan akses SSH ke VM dan tambahkan
entri `grahita-storage.test` ke file hosts di komputer tersebut.

```bash
ssh -N -L 8080:127.0.0.1:8080 -L 8081:127.0.0.1:8081 \
  -L 8025:127.0.0.1:8025 -L 9000:127.0.0.1:9000 user@alamat-vm
```

### Uji browser lokal

Untuk uji browser lokal tanpa mengetik kredensial ke tool browser, gunakan
fixture sesi yang tetap menempuh login normal dengan password internal proses:

```bash
make build
APP_ENV=local DATABASE_URL=<dsn-loopback-baru> ./scripts/browser-fixture-local.sh --prepare-database
APP_ENV=local DATABASE_URL=<dsn-loopback-yang-sama> ./scripts/browser-fixture-local.sh
```

Panduan URL Superadmin/Manager/cabang, guard production, sanitasi, storage, dan
cleanup ada di `docs/testing/browser-fixture-local.md`.

## Memverifikasi

```bash
curl http://localhost:8088/healthz      # liveness
curl http://localhost:8088/readyz       # readiness (db, migrasi, storage, gotenberg, smtp)
curl http://localhost:8088/api/v1/meta
curl http://localhost:8080/api/v1/meta  # membuktikan proxy Caddy + API same-origin
```

---

## Aturan lapisan backend

```
httpapi → service → repo → database
```

- `internal/httpapi` adalah satu-satunya lapisan transport; ia **tidak boleh**
  mengimpor repository (`*/postgres`) maupun query sqlc.
- Pengujian arsitektur melarang dependensi pada HTTP dan repository di paket
  domain yang dicakup, termasuk `auth`, `catalog`, `document`, dan `order`.
- `internal/platform/*` adalah fondasi dan tidak bergantung pada domain.
- Hanya `internal/*/postgres` dan `cmd/*` yang boleh mengimpor `internal/db/sqlc`.

Aturan ini **ditegakkan oleh pengujian** `internal/arch/arch_test.go` yang
membaca import graph kode sumber. Melanggarnya = CI merah.

## Struktur

```
.
├─ .github/workflows/ci.yml     # lint, test, migrasi bersih, build, kontrak, rahasia
├─ docker-compose.yml           # pengembangan
├─ docker-compose.prod.yml      # overlay produksi (domain + TLS)
├─ Makefile
├─ docs/                        # PRD, SystemDesign, Architecture, Database
├─ docs/prototype/              # customer_v2.html, admin_v2.html (acuan desain)
├─ docs/design/f1-03/           # snapshot visual + perbandingan vs prototype
├─ infra/caddy/                 # Caddyfile.dev & Caddyfile.prod
├─ openapi/openapi.yaml         # kontrak API
├─ scripts/                     # smoke.sh, check-secrets.sh, go-env.sh, pg-dev-shim.sql
├─ web/                         # monorepo SPA (npm workspaces)
│  ├─ packages/api-client/      # klien /api/v1 (amplop data/error, CSRF)
│  ├─ packages/ui/              # sistem desain: token, komponen, shell (F1-03)
│  ├─ apps/customer/            # grahita-branch.tiusapp.com
│  └─ apps/admin/               # grahita-admin.tiusapp.com
└─ api/
   ├─ Dockerfile
   ├─ sqlc.yaml
   ├─ cmd/server/               # --mode=api|worker|migrate|migrate-down|seed|healthcheck
   ├─ db/migrations/*.sql       # goose (embed ke binary)
   ├─ db/queries/*.sql          # sqlc
   └─ internal/
      ├─ httpapi                # router, middleware, handler
      ├─ auth catalog settings  # service + kontrak repository
      ├─ document fulfillment   # dokumen pesanan + pekerjaan setelah Done
      ├─ notification           # outbox email: template, retry, worker
      ├─ results                # impor Excel, kelompok hasil, dan PDF resmi
      ├─ report push            # pelaporan, ekspor Excel, dan notifikasi perangkat
      ├─ */postgres             # implementasi repository (sqlc)
      ├─ db/sqlc                # kode hasil generate
      ├─ platform/*             # config, database, httpx, apierr, clock, storage, mailer, pdf, pgtypes, jobs
      ├─ worker                 # River
      ├─ seed                   # data contoh
      └─ arch                   # pengujian batas lapisan
```

## Kontrak API

- Semua endpoint bisnis di bawah `/api/v1`, same-origin di kedua host.
- Sukses: `{ "data": ... }`. Gagal: `{ "error": { "code", "message", "fields"? } }`.
- Sesi: cookie **host-only** `HttpOnly; SameSite=Lax` (`Secure` di luar lokal),
  tanpa atribut `Domain`, nilainya disimpan sebagai hash di PostgreSQL.
- Request yang mengubah data memakai header `X-CSRF-Token` dengan nilai
  cookie `grahita_csrf`. Endpoint autentikasi dan registrasi publik yang
  dikecualikan tercatat di router.
- Otorisasi memakai role dan cakupan cabang dari sesi di API serta service.
- Spesifikasi lengkap: `openapi/openapi.yaml` (`make openapi`).

## Perintah berguna

```bash
make vet test                 # backend
make lint                     # golangci-lint (API)
make toolchain-cek            # jalur+versi toolchain Go/lint yang dipakai resep
make test-integrasi           # butuh TEST_DATABASE_URL (PostgreSQL 18 bersih)
make web-typecheck web-test   # frontend
make web-build                # build dua SPA
make sqlc                     # bangkitkan query
make openapi                  # lint kontrak
make secrets                  # pindai pola rahasia
make ci-lokal                 # jalankan seluruh gerbang CI di mesin lokal
```

## Catatan pengujian di PostgreSQL < 18

Target resmi proyek adalah PostgreSQL 18 (`uuidv7()` bawaan). Bila Anda
menjalankan uji integrasi pada PostgreSQL yang lebih lama:

```bash
psql "$TEST_DATABASE_URL" -f scripts/pg-dev-shim.sql   # menambahkan uuidv7()
make test-integrasi
```

CI selalu memakai image `postgres:18-alpine`, jadi shim ini hanya untuk mesin
pengembang dan tidak pernah dipakai di produksi.

## Basis data

Migrasi Goose di `api/db/migrations` disertakan dalam binary. Pada lingkungan
pengembangan gunakan `make migrate` atau `go run ./cmd/server --mode=migrate`
dari direktori `api` untuk jalur Go langsung.

| Versi | Isi |
|---|---|
| `0001_init.sql` | skema inti: 22 tabel + 12 enum (Database.md §3–§4) |
| `0002_functions.sql` | `next_numbers()`, trigger `updated_at`, trigger total pesanan, seed pengaturan PRD §4.9 |
| `0003_order_integrity.sql` | pengaman integritas: campur sertifikat/reguler, kewajiban packaging & serial saat submit, minimal satu superadmin aktif |
| `0004_numbering.sql` | tanggal bisnis WIB (`wib_today()`), periode `invoice_periode()`/`serial_periode()`, format nomor |
| `0035_order_results.sql` | kategori dan kode master, impor dan kelompok hasil, pengingat tenggat, serta berkas PDF |
| `0036_result_email_kinds.sql` | jenis email hasil resmi dan pengingat hasil |
| `0037_portal_push.sql` | langganan dan antrean Web Push |

Aturan penting:

- **Penomoran tanpa bolong & tanpa bentrok.** `next_numbers(scope, periode, jumlah)`
  menaikkan baris `numbering_counters` dengan `UPDATE … RETURNING` di dalam
  transaksi submit. Karena memakai tabel (bukan `SEQUENCE`), rollback tidak
  membocorkan nomor dan reset periode (bulan untuk invoice, hari untuk serial)
  berjalan alami.
- **Integritas saat submit.** Saat status berpindah `draft → submitted`,
  basis data memeriksa baris produk, packaging untuk produk sertifikat,
  serial, dan konsistensi total.
- **Revisi admin tetap sah.** Penguncian pesanan `Submitted`/`Done` untuk cabang
  ditegakkan di layer service (aktor), bukan trigger, sehingga revisi invoice
  admin (AP-REV-01) tidak terhalang.
- **Retensi bukti transfer: tanpa batas** untuk saat ini (keputusan user,
  override Database.md §9) — tidak ada job pembersih dan backup tidak menghapus.
- Query penomoran tersedia lewat sqlc di `api/db/queries/numbering.sql`.

Uji integrasi skema (`go test ./internal/platform/database/...`) mencakup
migrasi naik/turun pada database bersih, keunikan email (citext) & satu akun per
cabang, keunikan/format serial, seed pengaturan, penomoran bersamaan (24 submit
paralel tanpa nomor kembar/bolong) dan penomoran setelah rollback.

## Autentikasi, sesi & otorisasi (F1-04)

Endpoint (semua di bawah `/api/v1`):

| Method | Path | Catatan |
|---|---|---|
| POST | `/auth/login` | satu endpoint untuk kedua portal; identitas dari akun, bukan host |
| POST | `/auth/logout` | idempoten, wajib CSRF |
| GET | `/auth/me` | profil + role + `branch_id` dari sesi |
| PUT | `/auth/me` | ubah NAMA tampilan sendiri (admin); email/role read-only, akun cabang 403 |
| POST | `/auth/password/forgot` | respons selalu sama (non-enumeratif), dibatasi per IP |
| POST | `/auth/password/reset` | token sekali pakai; mencabut **semua** sesi |
| POST | `/auth/password/change` | verifikasi kata sandi lama; mencabut sesi **lain** saja |

- **Cookie sesi host-only**: tanpa atribut `Domain`, `HttpOnly`, `SameSite=Lax`,
  `Secure` di luar lokal. Token hanya disimpan sebagai SHA-256 di tabel
  `sessions`; token atur ulang pun hanya SHA-256 di `password_reset_tokens`.
- **Rate limit login** menghitung percobaan gagal: 5 per 15 menit, terpisah per
  akun dan per IP (PRD CP-AUT-05). Lupa/atur ulang kata sandi dibatasi per IP.
- **Boleh login** ditentukan SQL (`boleh_login`): akun aktif DAN cabangnya aktif,
  atau admin yang `is_active` + sudah punya `password_hash` + `activated_at`.
  Cabang nonaktif kehilangan sesinya pada permintaan berikutnya.
- Login, lupa atau atur ulang kata sandi, serta validasi dan registrasi akun
  cabang merupakan endpoint publik yang dikecualikan dari CSRF.
- `Actor.RequireBranch` dan `OwnsBranch` memakai `branch_id` dari sesi.
  `Actor.Can` menentukan kapabilitas admin. Manager menangani riwayat
  pemesanan, PDF hasil, Reporting, dan akun cabang. Revisi invoice oleh
  Manager mengikuti `manager_boleh_revisi` dan batas perubahan yang ditetapkan
  service. Superadmin mengelola rekening, pengaturan, master cabang, kategori,
  harga, dan akun admin. Impor hasil, verifikasi pesanan, persetujuan Tempo,
  keputusan pelunasan Tempo, dan kredit top-up memerlukan Superadmin.
  Manager dapat meninjau atau menolak top-up sesuai kapabilitasnya.
- Tautan email reset: `${portal}/lupa?token=...`; rutenya dapat diganti lewat
  `PASSWORD_RESET_PATH`. **Kedua portal punya rute `/lupa`**: portal cabang
  (`grahita-branch…`) dan portal admin (`grahita-admin…`) melayani form minta
  tautan maupun form "buat kata sandi baru" saat `?token=` ada — tidak ada
  cookie yang dibagi antar subdomain (F1-10).

Uji: `internal/auth/reset_test.go` (unit, jam tetap),
`internal/httpapi/router_auth_test.go` (API lewat HTTP penuh, termasuk isolasi
cookie antar-subdomain dengan cookie jar),
`internal/httpapi/openapi_contract_test.go` (router ⇄ kontrak OpenAPI), dan
`internal/httpapi/integration_pg_test.go` (PostgreSQL nyata; butuh
`TEST_DATABASE_URL`, memakai skema database tersendiri lalu menghapusnya).
Detail keputusan dan bukti: `docs/design/f1-04/HASIL.md`.

## Sistem desain & shell (F1-03)

`web/packages/ui` adalah satu paket sistem desain yang dipakai kedua SPA:

| Isi | Berkas |
|---|---|
| Token desain (brand, status, ukuran kontrol) | `src/tokens.css` |
| Reset + utilitas global (`.muted`, `.num`, `.sr`, `.hatch`, fokus) | `src/base.css` |
| Komponen | `src/components/*` (Button, Field/Form, Card, Badge/Chip, Table, Modal, Notice, Segmented, Switch, Avatar, EmptyState, Skeleton, Toast, Accordion, AuthLayout, Brand, **Logo**, **ChangePasswordForm**, **PasswordResetPage**, PageHead) |
| Shell + model menu | `src/shell/*` (`CustomerShell`, `AdminShell`, `filterNav`/`filterGroups`/`bolehLihat`) |

- **Perbedaan antar portal** (mis. `--h-control` 40px vs 36px, `--primary`
  brand-900 vs ink, radius kartu 16px vs 20px) dipilih lewat atribut
  `data-portal` pada `<html>` (di-set `main.tsx`), bukan dengan menyalin
  komponen. Jadi satu set komponen tetap meniru kedua prototype.
- **Self-host aset**: font Plus Jakarta Sans (`@fontsource-variable/…`) dan font
  ikon Phosphor (`@phosphor-icons/web`) diimpor dari `node_modules` dan ikut
  ter-bundel; `index.html` tidak memuat URL eksternal (diuji di CI). **Logo
  GRAHITA INDONESIA juga self-host** (`src/assets/logo-grahita-*.png`, turunan
  langsung dari aset resmi) dan dipakai lewat komponen `Logo`.
- Menu bertanda `superadminOnly` mencakup Dashboard, Cabang, Rekening bank,
  Riwayat Transfer, Pengaturan, dan Audit log. Manager juga dapat membuka
  Upload Hasil, Kategori Produk, dan Reporting dengan hak sesuai perannya.
  API memeriksa kapabilitas saat tindakan dijalankan.
- **Router**: TanStack Router dengan `beforeLoad`-style guard di layout shell
  (redirect ke `/masuk` bila belum ada sesi). Shell sendiri lepas dari router —
  aplikasi memasok komponen `Link`, sehingga shell mudah diuji.
- **Galeri komponen** `/gaya` di kedua app menampilkan shell + seluruh komponen
  memakai akun contoh tanpa memanggil API — dipakai perbandingan visual
  (`docs/design/f1-03/HASIL.md`).

Jalankan `npm run typecheck`, `npm run test`, dan `npm run build` dari
direktori `web/` untuk memeriksa kedua portal dan paket bersama.

## Profil & ganti kata sandi (F1-10)

- **Profil cabang** `/profil` (portal cabang): data dari `GET /api/v1/me/branch`
  — nama, kepala cabang, email, telepon tampil **read-only** (dikelola admin
  Pusat), ditambah tombol Keluar dan form ganti kata sandi. Tidak ada rute tulis
  untuk profil cabang (`PUT`/`PATCH`/`POST` → 405) dan `branch_id` tidak pernah
  dibaca dari klien, jadi profil cabang lain tidak bisa dibaca.
- **Profil admin** `/profil` (portal admin): dari `GET /auth/me`; **nama** boleh
  diubah sendiri lewat `PUT /auth/me`, sedangkan **email** dan **role**
  read-only (hanya Superadmin lewat user management yang mengubahnya).
- **Ganti kata sandi** (kedua portal, komponen `ChangePasswordForm`):
  `POST /auth/password/change` memverifikasi kata sandi lama; sesi yang dipakai
  tetap hidup dan **sesi lain dicabut** (PRD CP-AUT-06/07).
- **Lupa/atur ulang** (kedua portal, rute `/lupa`): tanpa query = minta tautan
  (respons seragam); dengan `?token=` = buat kata sandi baru lewat
  `POST /auth/password/reset` (token sekali pakai, seluruh sesi lama dicabut).
- Bukti & keputusan: `docs/design/f1-10/HASIL.md`.

## Email transaksional: outbox, retry & kirim ulang (F1-16)

Email transaksi seperti Invoice, Surat Jalan, Surat Tagihan Tempo, dan PDF
hasil masuk ke `email_outbox`. Worker (`--mode=worker`, job
`email_outbox_pindai`) mengirimnya dan memperbarui status dari `queued` ke
`sending`, lalu `sent` atau `failed`.

- Jenis outbox mencakup `reset_password`, `undangan_admin`, `invoice_cabang`,
  `invoice_admin`, `surat_jalan_admin`, `tempo_statement`, `tempo_reminder`,
  `hasil_resmi`, dan `hasil_reminder`. `reminder_cnc` adalah jenis lama.
- **Retry**: 1m, 5m, 30m, 2j, 6j — maksimum 5 percobaan **ulang** (jadi 6 kali
  kirim), setelah itu `failed` dengan `last_error` (PRD EM-01). Baris `sent`
  tidak pernah dikirim ulang worker.
- **Klaim aman paralel**: `FOR UPDATE SKIP LOCKED` + masa sewa 15 menit,
  sehingga baris tidak terkirim dua kali dan baris `sending` yang ditinggal
  proses mati pulih sendiri.
- **Semantik pengiriman at-least-once**: bila proses mati (atau penandaan
  `sent` gagal) SETELAH SMTP menerima pesan, baris diklaim ulang setelah sewa
  habis sehingga email yang sama bisa terkirim **dua kali**. Ini inheren pada
  pola outbox dan disengaja; kebutuhan tepat-sekali harus lewat idempotency key
  di sisi penerima. Yang dijamin: baris `sent` tidak pernah dikirim ulang.
- **Pemindaian berhenti di tengah batch**: bila context job dibatalkan (mis.
  `JobTimeout` River 2 menit), baris yang **belum** sempat dicoba dilepas
  kembali ke `queued` dengan `attempts` seperti sebelum klaim, sehingga jatah
  retry tidak habis oleh email yang tidak pernah dikirim.
- Superadmin memilih penerima admin untuk **Hasil**, **Invoice**,
  **Surat Jalan**, dan **Surat Tagihan Tempo** secara terpisah di
  **Pengaturan → Penerima email**. Pengiriman ke admin menggunakan akun aktif
  yang sudah diaktivasi. Email cabang memakai `branches.email`.
- **Lampiran**: email dokumen menunggu baris `documents` pada versi pesanan
  yang diminta (`409 DOCUMENT_NOT_READY` bila belum) dan melampirkan berkas
  dari object storage (invoice PDF; surat jalan PDF + XLSX).
- **Endpoint admin**:

| Method | Path | Catatan |
|---|---|---|
| GET | `/admin/orders/{id}/emails` | riwayat + status + `last_error` (EM-02); id bukan UUID → `404` |
| POST | `/admin/orders/{id}/emails/{kind}/resend` | kirim ulang dokumen, ber-audit; penjaga antrean **atomik** (klik ganda bersamaan pun maksimum satu email + satu audit, sisanya `409`) |
| POST | `/admin/users/admin/{id}/resend` | pemulihan undangan admin (Superadmin) |

- **Konfigurasi** (tanpa rahasia di repo): `SMTP_HOST/PORT/USER/PASS`,
  `MAIL_FROM` (alamat pengirim; untuk integrasi diisi alamat akun pengelola
  lewat environment, tidak di-hardcode di repo), `SMTP_TIMEOUT` (batas waktu
  total satu kirim, default 30s), `OUTBOX_INTERVAL`, `OUTBOX_MAX_ATTEMPTS`,
  `OUTBOX_BATCH`. Lokal memakai Mailpit (`http://localhost:8025`).
- **Uji**: `internal/notification` (unit + integrasi PostgreSQL: rollback tidak
  mengirim, klaim paralel, retry tersimpan, kirim ulang bersamaan tidak
  menggandakan email, at-least-once setelah SMTP menerima, sisa klaim dilepas
  saat pemindaian dibatalkan, id bukan UUID → 404), `internal/platform/mailer`
  (MIME + lampiran, deadline peer diam), dan `internal/httpapi` (integrasi PG:
  tautan reset/undangan dari outbox, penerima email dokumen, kirim ulang +
  audit, email gagal di riwayat, id bukan UUID tidak 500).

## Dokumen pesanan: Invoice PDF & Surat Jalan XLSX/PDF (F1-17)

Invoice PDF dan Surat Jalan XLSX/PDF dapat terbit saat pesanan berstatus
`done` atau Tempo sudah disetujui dan berstatus `approved_unpaid`. Worker
menyimpan berkas di object storage dan mencatat versi dokumen per pesanan.

| Jenis | Cara | Isi |
|---|---|---|
| `invoice_pdf` | template HTML A4 → Gotenberg | identitas PT, nomor dan versi revisi, tanggal, data cabang, order line dan serial, biaya packaging, total, rekening, status pembayaran, dan jatuh tempo khusus Tempo |
| `surat_jalan_xlsx` | `excelize` | header tetap `No \| Nama Barang \| Satuan \| Qty \| Serial Number`, **satu baris per order line**, A4 tegak, header diulang saat cetak |
| `surat_jalan_pdf` | template HTML (data sama) → Gotenberg | kolom & baris sama dengan XLSX-nya |

- Nomor Surat Jalan PDF dan XLSX sama untuk satu pesanan. Nomor
  `YYYY-MM-XXX` dan nama penerima disimpan saat nomor pertama diterbitkan
  dan dipakai kembali saat render ulang atau revisi.
- **Idempoten**: kunci memuat versi dan `documents` unik per
  `(order_id, jenis, versi)`, sehingga render ulang tidak menggandakan dokumen
  dan **tidak menimpa berkas versi yang sudah ada**. Revisi invoice (versi +1,
  F2-25) menghasilkan berkas baru; berkas lama tetap utuh (PRD §9 no.8).
- **Penyimpanan dokumen.** Seluruh isi dirender dan ditulis ke object storage
  sebelum metadata disimpan dalam satu transaksi. Objek yang sudah tertulis
  saat terjadi kegagalan bisa tertinggal. Worker mencatatnya untuk rekonsiliasi.
- **Akses selalu lewat presigned URL berumur pendek** (300 detik); kunci storage
  tidak pernah dikirim ke klien. Akun cabang hanya boleh melihat/mengunduh
  **invoice** pesanan cabang sesinya. Surat Jalan dikirim ke penerima admin
  yang dipilih di Pengaturan. Permintaan unduh Surat Jalan oleh cabang
  dijawab `404`.
- **Endpoint**:

| Method | Path | Peran | Catatan |
|---|---|---|---|
| GET | `/orders/{id}/documents` | cabang & staf Pusat | cabang hanya melihat invoice-nya |
| GET | `/documents/{id}/download` | cabang & staf Pusat | tautan unduh berumur pendek |
| GET | `/admin/orders/{id}/documents` | Manager & Superadmin | seluruh dokumen semua versi |
| POST | `/admin/orders/{id}/documents` | Manager & Superadmin | buat/segarkan dokumen versi berjalan (idempoten) |

- **Konfigurasi**: `GOTENBERG_URL` (tanpa itu render PDF dijawab
  `503 DOCUMENT_RENDER_UNAVAILABLE`); storage memakai `S3_*` yang sama dengan
  bukti transfer.
- **Paket**: `internal/document` (service + generator + repository in-memory),
  `internal/document/postgres`, query `db/queries/document.sql`.
- **Uji**: `internal/document` (unit: idempotensi, versi, otorisasi, isi HTML &
  XLSX, dan kegagalan tulis), `internal/httpapi` (integrasi PG + uji PDF nyata
  lewat Chromium lokal sebagai tiruan protokol Gotenberg — dilewati bila
  `google-chrome` tidak ada), dan `web/apps/admin` (tombol Unduh/Buat dokumen).

## Verifikasi pembayaran manual

Superadmin memakai `POST /api/v1/admin/orders/{id}/verify` untuk
memverifikasi pesanan Transfer atau Deposit. Endpoint memerlukan
`admin.verify`. Lihat [kontrak API](openapi/openapi.yaml) untuk payload
verifikasi, rekening tujuan per bukti, dan rincian saldo Deposit.

- Keputusan `cocok` membuat pesanan berstatus `done` dan menjadwalkan
  pekerjaan dokumen. Keputusan `perlu_review` mempertahankan status
  `submitted` dan memerlukan alasan.
- Bila OCR aktif, pembacaan bukti menjadi masukan untuk peninjauan. Keputusan
  pembayaran tetap diambil oleh Superadmin. Untuk pesanan Tempo, gunakan
  alur persetujuan Tempo dan ikuti status piutangnya.
- **Satu transaksi**: `orders` (status/`verif_status`/`done_at`),
  `verification_logs` (`total_pesanan` dari baris terkunci, `total_terbaca`
  dari admin, `selisih` kolom generated), `order_events`, `audit_logs`, dan
  **penjadwalan job River** `render_dokumen_pesanan` (SystemDesign.md §4.2/§5.1)
  — tidak ada pesanan Done tanpa pekerjaan dokumennya.
- **Tepat sekali**: baris pesanan dikunci `FOR UPDATE`; verifikasi kedua pada
  pesanan yang sudah `done` dijawab `409 ORDER_ALREADY_DONE` tanpa efek samping
  kedua. Pesanan `draft` dijawab `409 ORDER_NOT_SUBMITTED`.
- **Worker**: job `render_dokumen_pesanan` merender Invoice/Surat Jalan
  (`document.Ensure`) **lalu** mengantre email dokumen
  (`notification.EnqueueOrderEmailSekali`, idempoten per (pesanan, jenis)).
  Bila mesin PDF/storage belum siap, job gagal dan diulang — email tidak pernah
  keluar tanpa lampiran.
- **Cash & Carry** adalah istilah lama untuk pembayaran Deposit. Cabang dapat
  mengirim pesanan tanpa bukti transfer apabila saldo Deposit mencukupi
  seluruh tagihan. Pesanan selesai setelah diverifikasi.
- **Paket**: `internal/payment` (`verify.go` + `payment/postgres/verify.go`),
  `internal/fulfillment`, `internal/platform/jobs`, `internal/worker`.
- **Konfigurasi**: worker kini memakai object storage yang sama
  (`S3_*`) dan `GOTENBERG_URL`; tanpa itu pekerjaan dokumen gagal `503`/diulang.

## Produksi

Pada produksi Grahita, Nginx di host menangani TLS. Host Cabang diteruskan ke
`127.0.0.1:18180` dan host Admin ke `127.0.0.1:18181`. Kedua port menuju
`grahita-prod-web-1`. Caddy di container melayani SPA dan meneruskan
`/api/v1`, `/healthz`, dan `/readyz` ke API.

- Checkout di host ada di `/srv/grahita`. Konfigurasi Caddy yang dipasang ke
  container berasal dari `/srv/grahita/infra/caddy/Caddyfile.host`. Berkas
  SPA dilayani dari `/srv/customer` dan `/srv/admin` di dalam image web.
- API `grahita-prod-api-1` dan worker `grahita-prod-worker-1` memakai image
  backend yang sama. PostgreSQL 18, penyimpanan S3-kompatibel, Gotenberg, dan
  SMTP mendukung penyimpanan transaksi, PDF, dan email. API dan worker
  mengakses penyimpanan melalui origin lokal untuk domain berkas produksi.
- Snapshot rilis 16 Desember 2026 memakai `grahita-local/web:portal-0c2a0e4`
  dan `grahita-local/api:portal-ec8897e`. Migrasi aktif adalah `37`. Sumber
  rilis ada pada branch `feat/hasil-pesanan-grahita`.
- Konfigurasi operator ada di `/srv/grahita-ops`, termasuk overlay web dan
  API/worker. Rahasia disediakan lewat environment server. Simpan cadangan
  sebelum menjalankan migrasi produksi dan ikuti prosedur rilis host. Untuk
  restart layanan yang sudah ada, gunakan `docker restart <container>` pada
  layanan yang dituju.
- Nginx menetapkan `client_max_body_size 101m` untuk
  `/api/v1/admin/results/{id}/files` agar satu PDF 100 MiB beserta metadata
  unggah dapat diterima. Batas umum tetap `25m`.

Pemeriksaan baca-saja melalui domain publik:

```bash
for host in grahita-branch.tiusapp.com grahita-admin.tiusapp.com; do
  curl -fsS "https://$host/readyz"
  curl -fsS "https://$host/api/v1/meta"
  curl -fsSI "https://$host/push-worker.js?v=1"
done
```

`/readyz` melaporkan status database, migrasi, penyimpanan, Gotenberg, dan
SMTP. Uji lengkap setelah login menggunakan akun uji pada [fixture browser
lokal](docs/testing/browser-fixture-local.md) atau lingkungan pengujian
yang disetujui.

## Operasional: observability, rilis & staging (F1-22)

Rincian tiap bagian ada di dokumennya masing-masing; ringkasannya:

| Kebutuhan | Berkas |
|---|---|
| Metrik, alarm, dasbor, log, runbook | `infra/observability/README.md` |
| Overlay Prometheus/Alertmanager/Loki/Promtail/Grafana | `docker-compose.observability.yml` |
| Aturan alarm (12 aturan) | `infra/observability/prometheus/rules/grahita-alerts.yml` |
| Pipeline referensi staging dan produksi | [Panduan deployment](infra/deploy/README.md) dan `infra/deploy/deploy.sh` |
| CI (lint/test/migrasi/build/scan rahasia+image) | `.github/workflows/ci.yml` |
| Rilis: staging otomatis → produksi disetujui manual | `.github/workflows/release.yml` |
| Uji asap alur kritis dua host | `scripts/smoke-staging.sh` |
| Gerbang migrasi kompatibel mundur | `scripts/check-migration-kompatibel.sh` |

Endpoint metrik `api:8080/metrics` dan `worker:9091/metrics` dipakai untuk
monitoring internal. Nginx memblokir jalur metrik pada host publik, dan API
serta worker tidak menerbitkan port ke publik.

```bash
make observability-up        # Prometheus + Alertmanager + Loki + Grafana
make observability-prom-cek  # promtool check config/rules
make migrasi-cek             # gerbang migrasi kompatibel mundur
make smoke-staging           # uji asap dua host (butuh env kredensial)
```

Verifikasi replika staging tanpa DNS/VPS nyata: jalankan `caddy validate` pada
`infra/caddy/Caddyfile.staging`, adapt konfigurasi itu dengan
`caddy adapt`, lalu ganti hanya nilai bergantung-lingkungan (alamat listen,
upstream, akar SPA, TLS internal) dan jalankan `scripts/smoke-staging.sh`
dengan `SMOKE_CURL_OPTS="--resolve ... --cacert ..."`. Cara ini yang dipakai
untuk membuktikan kedua host menyajikan UI/API pada mesin tanpa DNS; lihat
`docs/design/f1-22/HASIL.md`.
