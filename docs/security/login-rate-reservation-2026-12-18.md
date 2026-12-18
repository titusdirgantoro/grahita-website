# Reservasi percobaan login atomik, 18 Desember 2026

Opsi 4A diterapkan pada branch `fix/auth-session-hardening`.
Perubahan ini melanjutkan pengamanan 1A, 2B, dan 3B yang dicatat pada
[laporan 17 Desember](auth-session-hardening-2026-12-17.md).
Catatan validasi ini disusun sebelum commit dan push. Rilis produksi dilakukan
terpisah.

**Perilaku akhir**

Login memesan jatah akun dan IP dalam satu mutex sebelum memeriksa kredensial.
Jika salah satu penuh, seluruh reservasi ditolak dengan HTTP 429 dan kredensial
tidak diperiksa. Request yang masih berjalan ikut memakai kapasitas.
Batas tetap lima kegagalan per 15 menit per akun dan per IP.

Kegagalan menyelesaikan reservasi dan menambah penghitung kedua key. Perlakuan
error yang sudah ada dipertahankan: `ErrSessionInvalid` melepas reservasi tanpa
menambah kegagalan. Login berhasil membersihkan kegagalan akun serta melepas
jatahnya; kegagalan IP dan reservasi request lain tetap dipertahankan.
`defer Release()` memastikan jalur keluar tidak meninggalkan reservasi.
Penyelesaian berulang aman dan tidak mengurangi jatah request lain.

Pergantian jendela menghapus kegagalan lama, sementara request aktif tetap
memegang jatah sampai selesai. Kegagalan yang selesai belakangan tercatat pada
jendela yang berlaku. Operasi `Allow` untuk limiter endpoint lain tetap
tersedia; batas waktu kedaluwarsa berlaku tepat saat jendela berakhir.

Lokasi implementasi: `api/internal/platform/httpx/ratelimit.go` dan
`api/internal/httpapi/handlers_auth.go`.

**Verifikasi**

- Delapan tes limiter lulus, termasuk dua goroutine berebut slot terakhir, penolakan tanpa membebani key lain, sukses/reset dengan request lain yang aktif, kedaluwarsa, serta penyelesaian idempoten.
- Delapan tes yang sama lulus dengan Go race detector, tanpa laporan data race.
- Lima kelompok tes router login lulus: reservasi akun/IP dengan barrier, sukses yang mempertahankan kegagalan IP, batas gagal per akun, batas IP lintas akun, serta perlindungan CSRF/JSON/origin.
- Build binary API lulus. Pemeriksaan dilakukan memakai akun/input sintetis dan tidak mengirim request ke portal produksi.

Skenario HTTP utama menyiapkan empat kegagalan. Request pertama ditahan saat
lookup kredensial, lalu request kedua dikirim. Request kedua harus menghasilkan
429 sementara lookup tetap tepat satu kali. Setelah request pertama dilepas,
kredensial salah menghasilkan 401 dan kegagalan kelima tetap memenuhi batas.
Skenario dijalankan terpisah untuk akun sama dengan IP berbeda, serta IP sama
dengan akun berbeda.

Input sintetis ada pada `api/internal/httpapi/login_rate_reservation_test.go`:
`first@example.test`, `second@example.test`, password dummy `wrong-password`,
dan IP dokumentasi `198.51.100.1`/`198.51.100.2`.
Kasus limiter lainnya ada pada
`api/internal/platform/httpx/ratelimit_test.go`.

Setelah `docker restart grahita-rate-check`, status container uji diperiksa
running dan log container tidak menunjukkan error baru. Binary
`/scratch/server --mode=version` menghasilkan `dev`. Dua kelompok regresi
HTTP baru dijalankan kembali setelah restart dan lulus.

Perintah pengujian dan build dari direktori `api`:

```sh
go test -trimpath -p 2 -timeout 60s ./internal/platform/httpx -count=1 -v
go test -trimpath -race -p 2 -timeout 60s ./internal/platform/httpx -count=1 -v
go test -trimpath -p 2 -timeout 90s ./internal/httpapi -run '^Test(LoginReserves.*|LoginSuccess.*|ApiRateLimitLogin.*|LoginRequires.*)$' -count=1 -v
go build -trimpath -p 2 -o /scratch/server ./cmd/server
```

Eksekusi memakai Go 1.27.3 dalam container tanpa jaringan eksternal, source dan
toolchain read-only, UID/GID 994, tanpa capability, dan `no-new-privileges`.
Penulisan hanya ke scratch pada tmpfs 2 GiB. Batas container adalah dua CPU,
128 PID, ukuran berkas 128 MiB, serta memori 3 GiB untuk pengujian biasa dan
2 GiB untuk race detector. Batas waktu perintah adalah 240 detik untuk unit
test biasa, 360 detik untuk race detector, 600 detik untuk kelompok HTTP, dan
300 detik untuk build.

Proses dijalankan melalui `env -i` dengan allowlist:
`PATH=/usr/local/go/bin:/usr/bin:/bin`, `HOME=/scratch`, `TMPDIR=/scratch`,
`GOMODCACHE=/go/pkg/mod`, `GOPROXY=off`, `GOSUMDB=off`,
`GOTOOLCHAIN=local`, dan `CGO_ENABLED=0`.
Cache biasa memakai `GOCACHE=/scratch/build-cache`; race detector memakai
`GOCACHE=/scratch/go-build`, `CGO_ENABLED=1`, serta
`GORACE=halt_on_error=1`. Dependency dan toolchain sudah tersedia lokal.

**Operasional dan batas**

Pemeriksaan read-only Docker pada 18 Desember menemukan satu container API
produksi: `grahita-prod-api-1`, image
`grahita-local/api:portal-dd3bcda-runtime`, berstatus healthy.
Produksi tidak dimodifikasi atau di-restart.

Reservasi memakai memori satu proses API. Penghitung hilang saat proses
di-restart; beberapa instance API memerlukan penyimpanan/reservasi bersama.
Perubahan 4A tidak memerlukan migrasi database baru. Rilis gabungan perubahan
1A tetap memerlukan migrasi 38 yang sudah disiapkan sebelumnya.

Pengujian ini terarah pada limiter dan alur login. Suite HTTP penuh, frontend,
serta integrasi PostgreSQL tidak dijalankan ulang untuk patch 4A. Tidak ada
perubahan UI pada patch ini. Perubahan README yang sudah ada dipertahankan.
