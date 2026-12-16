# PRD Sistem Pemesanan Cabang Grahita Indonesia

| | |
|---|---|
| **Produk** | Portal Pemesanan Cabang (Customer Portal + Admin Portal) |
| **Portal Cabang** | `grahita-branch.tiusclaw.com` |
| **Portal Admin** | `grahita-admin.tiusclaw.com` |
| **Rilis acuan** | `grahita-20261206-172033` (migrasi 0034) |
| **Tanggal** | 6 Desember 2026 |
| **Status** | Final |
| **Dokumen terkait** | `SystemDesign.md`, `Architecture.md`, `Database.md` |

---

## 1. Ringkasan

Cabang membuat pesanan di Customer Portal. Pusat memverifikasi pembayaran, menyetujui pesanan Tempo, dan mengelola data master di Admin Portal. Sistem menerbitkan Invoice PDF, Surat Jalan PDF dan XLSX, serta Surat Tagihan Tempo PDF sesuai tahap transaksi dan mengirimkannya ke penerima yang berhak.

PRD ini mendokumentasikan perilaku rilis acuan. Kedua portal menggunakan API Go `/api/v1` pada host masing-masing. Halaman Admin Portal dibuka dari root host admin. Awalan `/api/v1/admin` digunakan untuk API administrasi.

### 1.1 Target operasional

| Tujuan | Indikator |
|---|---|
| Mempercepat penanganan pesanan | Target median waktu dari pengiriman sampai keputusan verifikasi atau persetujuan < 4 jam kerja |
| Menghilangkan penomoran manual | 100% invoice & serial number ter-generate sistem, tanpa duplikat |
| Mempercepat rekap | Laporan order line per cabang/periode tersedia < 1 menit (ekspor Excel) |
| Mengurangi kesalahan harga | Setiap pesanan memakai tarif efektif cabang saat dikirim. Koreksi harga mengikuti alur revisi invoice. |
| Keamanan dokumen | Backup harian ke Google Drive berhasil ≥ 99% |

### 1.2 Di luar cakupan rilis final

Aplikasi mobile native, verifikasi dua langkah untuk login, sinkronisasi transaksi dengan ERP, manajemen stok dan gudang, multi-currency, pembayaran kartu kredit, dan Virtual Account. Impor data master Impact tercakup sebagai proses administrasi terpisah.

---

## 2. Pengguna & peran

| Peran | Portal | Deskripsi |
|---|---|---|
| **User Cabang** (`branch`) | Customer Portal | Satu akun per cabang. Mengelola pesanan, pembayaran, dan dokumen cabang sendiri. |
| **Manager** (`manager`) | Admin Portal | Menangani pesanan lintas cabang, mengirim hasil resmi, melihat tagihan Tempo dan katalog, mengakses Reporting dan ekspor, serta mengelola akun cabang. |
| **Superadmin** (`superadmin`) | Admin Portal | Memiliki akses operasional Manager serta akses ke dashboard, master cabang, rekening, laporan lintas cabang, akun admin, pengaturan, dan audit. |

### 2.1 Matriks hak akses

| Kapabilitas | User Cabang | Manager | Superadmin |
|---|:--:|:--:|:--:|
| Katalog dengan harga cabang dan pengelolaan draft | Milik cabang sendiri | — | — |
| Pesanan, bukti transfer, dan invoice | Milik cabang sendiri | Semua cabang melalui Admin Portal | Semua cabang melalui Admin Portal |
| Saldo dan mutasi Deposit | Milik cabang sendiri² | — | Semua cabang |
| Pengajuan dan antrean top-up | Mengajukan jika Deposit Cash & Carry aktif | Meninjau antrean dan bukti | Meninjau antrean dan bukti |
| Reporting order line, Neraca Saldo, dan ekspor Excel | Milik cabang sendiri | Semua cabang | Semua cabang |
| Tagihan Tempo, dokumen, pelunasan | Milik cabang sendiri² | Melihat seluruh cabang | Semua cabang, termasuk verifikasi dan ekspor piutang |
| Riwayat pesanan, catatan internal, dokumen, dan kirim ulang email | — | ✓ | ✓ |
| Unggah bukti transfer atas nama cabang | — | ✓ | ✓ |
| Verifikasi pembayaran pesanan, persetujuan Tempo, dan keputusan pelunasan Tempo | — | — | ✓ |
| Tandai top-up perlu review atau tolak top-up | — | ✓ | ✓ |
| Kredit top-up atau kelebihan pembayaran ke Deposit | — | — | ✓ |
| Revisi invoice | — | Sesuai pengaturan¹ | ✓ |
| Katalog produk, matriks harga, dan akun cabang | — | Kelola atribut produk dan akun cabang, lihat harga | ✓ |
| Ubah harga produk, harga per cabang, dan harga invoice | — | — | ✓ |
| Upload Hasil, PDF, dan email resmi | Pilih hasil dan buka PDF cabang sendiri | Unggah PDF dan kirim hasil | Impor Excel, unggah PDF, dan kirim hasil |
| Dashboard admin dan metrik keuangan | — | — | ✓ |
| Master cabang, penerbitan token registrasi, dan konversi sisa pesanan ke Tempo | — | — | ✓ |
| Pengelolaan rekening bank dan penugasan per cabang | — | — | ✓ |
| Riwayat Transfer, koreksi, dan ekspor | — | — | ✓ |
| Akun admin, pengaturan, pengelolaan tutorial, audit, status cadangan, impor master, dan reset data | — | — | ✓ |

¹ `manager_boleh_revisi` menentukan izin revisi Manager dan aktif secara bawaan. Revisi yang menghasilkan kredit Deposit membutuhkan Superadmin.

² Opsi pembayaran dan riwayat cabang menentukan ketersediaan Deposit dan Tagihan. Rinciannya ada di §3.7 dan §11.

API menentukan identitas dan cabang dari sesi portal. Cakupan cabang berlaku untuk data, dokumen, dan pekerjaan ekspor, termasuk unduhannya. Catatan internal tersedia di Admin Portal. API menegakkan hak akses untuk setiap tindakan, termasuk ketika halaman atau menu menyembunyikan tindakan tersebut.

---

## 3. Customer Portal

Portal Cabang menyediakan Beranda, Katalog, Pesanan, Reporting, Tutorial, Profil, dan halaman Riwayat Invoice. Deposit dan Tagihan tampil sesuai opsi pembayaran dan riwayat Tempo cabang.

### 3.1 Registrasi (token)

| ID | Kebutuhan | Prioritas |
|---|---|---|
| CP-REG-01 | Superadmin menerbitkan token registrasi per cabang. Masa berlaku mengikuti `token_hari` (default 14 hari). | Must |
| CP-REG-02 | Halaman daftar langkah 1: input token → validasi (format, ada, belum dipakai, belum kedaluwarsa, cabang aktif). | Must |
| CP-REG-03 | Langkah 2: Nama Cabang, Nama Kepala Cabang, Email Cabang tampil terisi dan **read-only**. | Must |
| CP-REG-04 | Field yang diisi user: Nomor telepon, Password, Konfirmasi Password. | Must |
| CP-REG-05 | Kekuatan password minimal 8 karakter dengan indikator kekuatan; konfirmasi harus sama. | Must |
| CP-REG-06 | Setelah sukses, token ditandai terpakai dan tidak bisa dipakai lagi. 1 cabang = 1 akun. | Must |
| CP-REG-07 | Token salah/kedaluwarsa menampilkan pesan spesifik dan arahan menghubungi admin. | Should |

### 3.2 Login, lupa password, ganti password

| ID | Kebutuhan | Prioritas |
|---|---|---|
| CP-AUT-01 | Login dengan email cabang + password. Tanpa 2FA. | Must |
| CP-AUT-02 | Kredensial salah → pesan generik + tautan "Lupa password". | Must |
| CP-AUT-03 | Lupa password: input email cabang → email berisi link reset. Respons selalu sukses (tidak membocorkan keberadaan email). | Must |
| CP-AUT-04 | Link reset berlaku `reset_menit` (default 60) dan sekali pakai. | Must |
| CP-AUT-05 | Rate limit: maks 5 percobaan login gagal / 15 menit per akun + per IP. | Should |
| CP-AUT-06 | Ganti kata sandi dari Profil memerlukan kata sandi lama. Pengguna yang lupa kata sandi meminta tautan atur ulang lewat email. | Must |
| CP-AUT-07 | Ganti kata sandi mencabut semua sesi lain. Atur ulang lewat email mencabut semua sesi akun. | Must |

### 3.3 Beranda

Beranda menampilkan Saldo Deposit di kiri atas, jumlah dan nilai pesanan bulan berjalan, pesanan selesai atau menunggu verifikasi, draft, dan lima pesanan terakhir. Cabang dapat membuka mutasi Deposit, membuat pesanan dari pintasan Beranda, dan melihat ringkasan Tempo bila tersedia.

### 3.4 Katalog (read-only)

| ID | Kebutuhan | Prioritas |
|---|---|---|
| CP-KAT-01 | Menampilkan hanya produk **aktif** yang punya harga untuk cabang tersebut. | Must |
| CP-KAT-02 | Harga yang tampil = harga khusus cabang. Produk tanpa harga cabang **tidak ditampilkan** dan tidak bisa dipesan. | Must |
| CP-KAT-03 | Tiap produk menampilkan nama, harga, deskripsi singkat. Produk tidak memiliki field satuan; `qty` tetap menyatakan jumlah item. | Must |
| CP-KAT-04 | Produk Sertifikat ditandai khusus beserta catatan biaya packaging. | Must |

### 3.5 Pesanan

Semua pesanan dimulai sebagai `draft`. Setelah dikirim, pesanan menjadi `submitted` dan isi pesanan terkunci bagi cabang. Transfer dan Deposit selesai setelah verifikasi. Persetujuan Tempo membuka piutang bila masih ada sisa pembayaran (§11).

| ID | Kebutuhan | Prioritas |
|---|---|---|
| CP-ORD-01 | List pesanan menampilkan nomor, tanggal, jumlah item, total, status, penanda C&C; dapat difilter per status. | Must |
| CP-ORD-02 | Rincian transaksi memakai kolom bisnis **No → Serial Number → Nama Instansi → Cabang → Jml Pcs → Produk → Harga/Pcs → Produksi → PI → Expres → Bea SPV → Total Tagihan → Ket**. Nama instansi wajib. Ket opsional hingga 250 karakter per baris. Produk yang sama boleh muncul pada beberapa baris. Pilihan layanan per baris adalah Regular (Rp0, bawaan), Express (Rp100.000), dan Super Express (Rp150.000). Sistem menambahkan biaya layanan satu kali per baris dan menghitung ulang total saat draft berubah. | Must |
| CP-ORD-03 | **Save** → status Draft; draft bisa diubah dan dihapus. | Must |
| CP-ORD-04 | Saat mengirim draft, cabang memilih satu cara bayar yang diizinkan. Transfer di muka membutuhkan minimal satu bukti. Deposit membutuhkan bukti jika ada selisih yang dibayar lewat transfer. Tempo dikirim tanpa bukti transfer dan dapat memakai Deposit sebagai pembayaran awal. Bukti menerima JPG, PNG, atau PDF sesuai batas `max_file` dan `max_mb`. | Must |
| CP-ORD-05 | Saat submit: nomor invoice dan serial number per order line ter-generate, status → Submitted, pesanan terkunci. | Must |
| CP-ORD-06 | Tanggal pesanan = tanggal submit (zona waktu Asia/Jakarta). | Must |
| CP-ORD-07 | Bukti transfer boleh lebih dari satu (pembayaran dicicil/terpisah); nominal dijumlahkan saat verifikasi. | Must |
| CP-ORD-08 | Detail pesanan menampilkan timeline (dikirim, bukti diunggah, diverifikasi, dokumen dikirim). | Should |
| CP-ORD-09 | Cabang hanya dapat mengubah dan menghapus draft. Pada pesanan terkirim yang memenuhi syarat, cabang dapat melengkapi pembayaran tanpa mengubah isi pesanan. | Must |
| CP-ORD-10 | Cabang dapat mengunduh Invoice PDF yang sudah terbit. Transfer dan Deposit menerbitkannya setelah verifikasi, sedangkan Tempo menerbitkannya setelah persetujuan. | Must |

### 3.6 Aturan produk Sertifikat

| ID | Kebutuhan | Prioritas |
|---|---|---|
| CP-SER-01 | Harga satuan Sertifikat = 0 berapa pun qty-nya. | Must |
| CP-SER-02 | Sistem otomatis menambahkan satu baris **"Biaya packaging"** sebesar `biaya_packaging` (default Rp3.000) per pesanan sertifikat. Baris ini tidak bisa dihapus/diubah user. | Must |
| CP-SER-03 | Pesanan sertifikat tidak boleh dicampur produk reguler: memilih Sertifikat mengosongkan/menolak baris lain dengan penjelasan. | Must |
| CP-SER-04 | Satu pesanan sertifikat = satu invoice tersendiri. | Must |
| CP-SER-05 | Besaran biaya packaging dapat diubah Superadmin di Pengaturan; perubahan tidak mengubah pesanan lama. | Must |

### 3.7 Cash & Carry

Cash & Carry adalah opsi pembayaran pesanan dengan saldo Deposit. Saldo yang sama juga mendukung pembayaran awal dan pelunasan Tempo. Sistem menyimpan top-up, kredit, pemakaian, dan pengembalian saldo dalam jurnal cabang.

| ID | Kebutuhan | Prioritas |
|---|---|---|
| CP-CNC-01 | Master cabang menentukan apakah opsi Deposit Cash & Carry tersedia saat mengirim pesanan. Menu Deposit juga tersedia bagi cabang dengan izin atau riwayat Tempo. | Must |
| CP-CNC-02 | Saat submit, saldo deposit cabang C&C langsung dipotong sebesar `min(saldo, total)` di dalam transaksi submit. Bila saldo cukup, bukti transfer tidak diperlukan; bila kurang, sisanya wajib ditransfer dengan minimal satu bukti. Saldo yang berubah sejak ditampilkan membatalkan submit (tidak ada potongan diam-diam). | Must |
| CP-CNC-03 | Pesanan C&C diberi penanda jelas di portal cabang dan admin. | Must |
| CP-CNC-04 | Cabang dengan izin Deposit Cash & Carry mengajukan top-up dengan memilih rekening efektif, mengisi nominal, dan mengunggah bukti. Saldo bertambah setelah Superadmin menyetujui top-up. Manager dapat meninjau bukti dan menandai perlu review atau menolak. | Must |
| CP-CNC-05 | Pesanan C&C tetap Submitted sampai admin memverifikasi rincian pembayarannya (deposit + transfer = total); tidak ada Done otomatis. | Must |

Cabang dapat menambah alokasi Deposit untuk pesanan Deposit miliknya yang masih memenuhi syarat. Superadmin dapat menambah atau membalikkan alokasi dari Admin Portal sesuai status pembayaran. Perubahan saldo dicatat di jurnal dan menggunakan pemeriksaan versi saldo.

### 3.8 Riwayat invoice, Profil, Tutorial, Reporting, dan Tagihan

- **Riwayat invoice** — daftar invoice cabang, filter periode, unduh PDF, menampilkan versi revisi bila ada.
- **Profil** — data cabang read-only (nama, kepala cabang, email, telepon) + tombol ganti password.
- **Tutorial** memandu cabang melalui pemesanan, pembayaran, dan dokumen. Superadmin dapat memperbarui konten tutorial yang disimpan di database tanpa deploy ulang.
- **Reporting** menampilkan rincian order line dan menyediakan ekspor Excel asinkron. Daftar dan unduhan terbatas pada cabang dari sesi pengguna.
- **Tagihan** menampilkan piutang, riwayat pelunasan, dan Surat Tagihan versi per periode. Riwayat tetap dapat diakses setelah izin membuat pesanan Tempo dicabut.

---

## 4. Admin Portal

Manager menggunakan Riwayat pemesanan, Upload Hasil, Deposit cabang, Tagihan cabang, Katalog product, Kategori produk, Reporting, User management, Dokumentasi, dan Profil sesuai haknya. Superadmin juga mempunyai Dashboard, Cabang, Rekening bank, Riwayat Transfer, Pengaturan, dan Audit log.

### 4.1 Dashboard

| ID | Kebutuhan | Prioritas |
|---|---|---|
| AP-DSH-01 | Filter global: pilihan cabang (semua / satu cabang) dan periode (hari, minggu, bulan, tahun ini). | Must |
| AP-DSH-02 | Dashboard hanya tersedia untuk Superadmin dan menampilkan metrik jumlah pesanan serta nilai rupiah. Manager diarahkan ke Riwayat pemesanan. | Must |
| AP-DSH-03 | Penanda perlu tindakan mencakup menunggu verifikasi, perlu review, email gagal, dan tunggakan Tempo bila ada. Penanda membuka daftar terkait dan dapat disembunyikan. | Must |
| AP-DSH-04 | Grafik menampilkan tren bulanan pada tahun berjalan dan tren harian pada bulan berjalan. | Should |
| AP-DSH-05 | Ringkasan status pembayaran periode terpilih (terverifikasi / menunggu / perlu review). | Should |
| AP-DSH-06 | Peringkat cabang berdasarkan nilai atau jumlah pesanan. | Could |
| AP-DSH-07 | Dashboard menampilkan pembanding periode, rata-rata pesanan, dan ringkasan produk. Filter cabang dan periode berlaku pada metrik yang ditampilkan. | Should |

### 4.2 Riwayat pemesanan

| ID | Kebutuhan | Prioritas |
|---|---|---|
| AP-ORD-01 | Daftar pesanan seluruh cabang dengan pencarian (nomor, cabang, serial number) dan filter: status, status verifikasi, C&C, email gagal, rentang tanggal. | Must |
| AP-ORD-02 | Grouping: tanpa grup, per cabang, per hari, per bulan, per tahun. | Must |
| AP-ORD-03 | Paginasi server-side. | Must |
| AP-ORD-04 | Detail pesanan: header, order line + serial number, bukti transfer (dengan zoom), timeline, catatan, dokumen, log verifikasi, riwayat email. | Must |
| AP-ORD-05 | Admin dapat menambah catatan internal pada pesanan. | Must |
| AP-ORD-06 | Admin dapat mengunggah bukti transfer baru; sistem menandai pengunggah (admin + nama) dan mencatatnya di timeline. | Must |
| AP-ORD-07 | Admin memeriksa total pesanan, nominal bukti, dan alokasi Deposit. Admin berwenang dapat menyetujui pembayaran atau menandai perlu review dengan alasan. Pesanan Tempo memakai tindakan persetujuan Tempo tersendiri. | Must |
| AP-ORD-08 | Admin dapat mengirim ulang email (invoice / surat jalan) yang gagal. | Must |
| AP-ORD-09 | Admin dapat mengunduh / mencetak Invoice dan Surat Jalan dari detail. | Must |

### 4.3 Revisi invoice

| ID | Kebutuhan | Prioritas |
|---|---|---|
| AP-REV-01 | Admin berwenang dapat merevisi invoice yang sudah terbit pada pesanan selesai atau Tempo yang telah disetujui. Perubahan baris, jumlah, atau harga memerlukan alasan dan mengikuti aturan penyelesaian pembayaran. | Must |
| AP-REV-02 | Nomor invoice tetap; versi bertambah (`-R1`, `-R2`) dan tercetak pada PDF. | Must |
| AP-REV-03 | Versi invoice sebelumnya disimpan (tidak ditimpa) dan dapat diunduh untuk audit. | Must |
| AP-REV-04 | Revisi menghasilkan Invoice PDF dan Surat Jalan PDF/XLSX versi baru dengan nama instansi per baris. Sistem mengirim Invoice versi baru ke cabang dan admin penerima Invoice. Nomor Surat Jalan tetap. | Must |
| AP-REV-05 | Seluruh revisi tercatat di timeline dan audit log (siapa, kapan, alasan, delta nilai). | Must |

### 4.4 Cabang (Superadmin)

Master cabang memuat identitas, kepala cabang, kontak, status aktif, flag Pajak In (PI), rekening yang ditugaskan, dan token registrasi. Superadmin mengizinkan satu atau lebih opsi dari Transfer di muka, Deposit Cash & Carry, dan Tempo. Pengaturan Tempo meliputi tanggal bayar 1–28, tahan bila telat, dan plafon bulanan. Sistem menyimpan pilihan pembayaran serta tanggal bayar Tempo pada pesanan.

| ID | Kebutuhan | Prioritas |
|---|---|---|
| AP-CAB-01 | CRUD cabang; email cabang unik. | Must |
| AP-CAB-02 | Generate token menggantikan token lama yang belum terpakai. | Must |
| AP-CAB-03 | Cabang nonaktif: user tidak bisa login dan tidak muncul di pilihan aktif. | Must |
| AP-CAB-04 | Superadmin dapat menonaktifkan cabang yang mempunyai pesanan atau riwayat transaksi. Penghapusan mensyaratkan riwayat transaksi kosong. | Must |
| AP-CAB-05 | Flag Special dihapus dari aplikasi. Kolom lama `is_special` tetap dorman untuk kompatibilitas migrasi. Flag PI menentukan apakah komponen persentase P1 diterapkan pada harga efektif pesanan cabang. | Must |

### 4.5 Katalog product & matriks harga

| ID | Kebutuhan | Prioritas |
|---|---|---|
| AP-KAT-01 | CRUD produk: nama, jenis (reguler / sertifikat), harga default, urutan tampil, aktif. Produk tidak memiliki field satuan. | Must |
| AP-KAT-02 | Matriks harga Produk × Cabang menyimpan HJM, P1 (%), Expres, dan SPV. Server menghitung tarif master dari komponen tersebut. Harga per pcs pesanan baru memakai HJM dan SPV, serta P1 jika flag PI cabang aktif. Biaya layanan memakai tarif tetap per baris dari pilihan Regular, Express, atau Super Express. | Must |
| AP-KAT-03 | Sel kosong = produk tidak dijual ke cabang itu (tidak tampil di portal cabang). | Must |
| AP-KAT-04 | Aksi "salin harga" dari satu cabang ke cabang lain / ke semua cabang. | Should |
| AP-KAT-05 | Saat submit, sistem menyimpan snapshot HJM, rasio dan nominal PI, SPV, tingkat dan biaya layanan, harga final, dan Ket. Dokumen serta laporan membaca snapshot pesanan. Transaksi lama tetap memakai komponen yang disimpan pada transaksi tersebut. | Must |
| AP-KAT-06 | Riwayat perubahan harga tercatat di audit log. | Should |

### 4.6 Rekening bank (Superadmin)

Superadmin mengelola rekening BCA dan BRI, nama pemilik, status aktif, serta penugasan rekening ke cabang. Bank dan nomor rekening tetap setelah rekening dibuat. Instruksi pembayaran, unggahan bukti, dan verifikasi rekening menggunakan rekening aktif yang ditugaskan kepada cabang terkait. Pembayaran yang memerlukan transfer membutuhkan setidaknya satu rekening efektif. Rincian perubahan rekening dan penilaian ulang bukti ada di [aturan penugasan rekening](design/branch-bank-allowlist.md).

### 4.7 Reporting

| ID | Kebutuhan | Prioritas |
|---|---|---|
| AP-REP-01 | Laporan memuat satu baris per order line dari pesanan yang sudah dikirim, termasuk nama instansi pada API dan ekspor Excel. | Must |
| AP-REP-02 | Filter mencakup rentang tanggal, cabang, status, dan kategori produk. API juga menerima filter jenis item, Deposit, dan PI. | Must |
| AP-REP-03 | Tabel laporan dan sheet utama ekspor memakai urutan: No, Serial Number, Nama Instansi, Cabang, Jml Pcs, Produk, Harga/Pcs, Produksi, PI, Expres, Bea SPV, Total Tagihan, Ket. Metadata tanggal, invoice, status, jenis, C&C, dan flag PI tetap tersedia sebagai filter laporan. | Must |
| AP-REP-04 | Sistem memproses ekspor Excel secara asinkron dengan header tetap dan format angka Rupiah. Hasil siap diunduh saat pekerjaan selesai. | Must |
| AP-REP-05 | Ringkasan bulanan per cabang (rekap) sebagai sheet kedua. | Should |

Neraca menghitung saldo awal, mutasi, dan saldo akhir Deposit dan Piutang Tempo secara terpisah. Filter kategori membatasi item pesanan. Saldo mengikuti cakupan cabang dan periode. Sheet Saldo Deposit dan Piutang Tempo ikut di ekspor Excel. Beranda cabang menampilkan saldo Deposit. Dashboard admin menghitung produk terlaris berdasarkan pcs dari pesanan Selesai dan Tempo yang sudah disetujui meski belum lunas.

**Riwayat Transfer** menyediakan daftar bukti transfer lintas cabang, filter cabang dan tanggal transfer, pratinjau bukti, serta ekspor Excel. Superadmin dapat mengoreksi tanggal transfer atau nominal untuk riwayat dan ekspor. Sistem menyimpan nilai sebelumnya dan jejak perubahan. Koreksi ini hanya memengaruhi keluaran Riwayat Transfer.

### 4.8 User management

- **Tab User Cabang** menampilkan identitas, status registrasi, status aktif, dan login terakhir. Manager dan Superadmin dapat mengubah status akun serta mengirim tautan atur ulang kata sandi. Penerbitan token registrasi dilakukan oleh Superadmin dari master Cabang.
- **Tab User Admin (Superadmin)** — nama, email, role (Superadmin / Manager), flag **terima email Invoice**, flag **terima email Surat Jalan**, status aktif, status undangan. Aksi: undang admin baru via email, ubah role, nonaktifkan.

| ID | Kebutuhan | Prioritas |
|---|---|---|
| AP-USR-01 | Penerima email Invoice dan Surat Jalan ditentukan oleh flag per admin, bukan alamat yang di-hardcode. | Must |
| AP-USR-02 | Admin nonaktif atau masih berstatus undangan tidak menerima email dan tidak bisa login. | Must |
| AP-USR-03 | Superadmin terakhir yang aktif tidak boleh dinonaktifkan atau diturunkan role-nya. | Must |

### 4.9 Pengaturan (Superadmin)

| Setting | Default | Keterangan |
|---|---|---|
| `biaya_packaging` | 3000 | Biaya packaging pesanan sertifikat |
| `token_hari` | 14 | Masa berlaku token registrasi |
| `reset_menit` | 60 | Masa berlaku link reset password |
| `max_mb` / `max_file` | 5 / 5 | Batas unggah bukti transfer |
| `digit_invoice` | 2 | Jumlah digit urut pada nomor invoice |
| `manager_boleh_revisi` | true | Izin Manager merevisi invoice |
| `ai.aktif` | false | Mengaktifkan pemeriksaan awal bukti transfer oleh AI |
| `ai.min_keyakinan` | 0.90 | Ambang keyakinan pembacaan bukti oleh AI |
| `ai.tol_kurang` / `ai.tol_lebih` | 0 / 0 | Toleransi selisih nominal (Rupiah) |
| `ai.digit_rek` | 4 | Jumlah digit akhir rekening yang dicocokkan |
| `ai.mundur` | 1 | Toleransi mundur tanggal transfer (hari) |

Pengaturan juga menampilkan status cadangan, konfigurasi OCR, dan daftar penerima email Hasil, Invoice, Surat Jalan, serta Surat Tagihan Tempo. Superadmin dapat membuka **Reset data** di halaman ini (§4.12).

### 4.10 Profil admin

Admin dapat mengubah nama tampil dan kata sandi dari Profil. Email dan role tampil sebagai informasi akun.

### 4.11 Dokumentasi, audit, dan impor master

- Halaman Dokumentasi menyediakan panduan penggunaan dan dokumentasi teknis untuk Manager dan Superadmin.
- Audit log tersedia bagi Superadmin untuk menelusuri perubahan menurut entitas, tindakan, aktor, dan tanggal. Tampilan menyamarkan data sensitif seperti token dan kredensial.
- Superadmin dapat meninjau, menerapkan, dan membatalkan penerapan impor master Impact mengikuti [kontrak impor](design/master-impact-import.md). Setiap penerapan mencatat hasil dan perubahan yang dapat ditelusuri.

### 4.12 Reset data (Superadmin)

Superadmin memilih cakupan di Pengaturan lalu mengonfirmasi penghapusan permanen dengan kode sekali pakai yang dikirim ke email akunnya. Kode terikat pada akun, sesi, dan cakupan, berlaku 10 menit, serta memiliki batas lima percobaan. Server mencatat reset yang berhasil pada audit log.

| Cakupan | Data yang dihapus |
|---|---|
| Transaksi | Pesanan, pembayaran, saldo dan mutasi Deposit, piutang dan pelunasan Tempo, dokumen, laporan transaksi, serta antrean transaksi terkait. Data master tetap tersedia. |
| Master data | Cabang dan akun cabang, token registrasi, produk, tarif, rekening, dan riwayat impor master. Sistem mensyaratkan transaksi terkait sudah kosong. |
| Master data dan transaksi | Seluruh data pada kedua cakupan. Akun admin, pengaturan, dan audit administrasi tetap tersedia. |

Server hanya menyelesaikan reset jika mendapat akses eksklusif ke data dan pekerjaan terkait sedang tidak berjalan. Jika pemeriksaan gagal, penghapusan dibatalkan tanpa perubahan sebagian. Berkas di penyimpanan dan cadangan mengikuti retensi yang berlaku.

### 4.13 Upload Hasil

Superadmin mengunggah Excel `.xlsx` berisi satu sheet. Sel A1 menentukan kategori `Klasikal` atau `Individual`. Baris kedua memuat `NAMA`, `INSTANSI`, `KODE HASIL`, dan `KODE CABANG`. Kode hasil dicocokkan dengan kode produk dalam kategori di A1. Grup Klasikal dihitung per kode cabang, kode produk, dan instansi. Grup Individual dihitung per kode cabang, kode produk, dan nama. Setiap baris sumber menambah satu pcs.

Cabang memilih hasil miliknya dari editor Pesanan. Hasil tersedia berstatus **Belum dipesan**, lalu menampilkan status pesanan yang memakainya. Sistem mencegah satu kelompok masuk dua kali. Tenggat dihitung sejak impor berhasil dan memakai satu bulan kalender atau jumlah hari yang ditentukan saat unggah. Cabang diingatkan pada H-3, H-1, dan hari H. Hasil lewat tenggat yang masih belum dipesan ikut masuk ke draft berikutnya yang kompatibel.

Manager dan Superadmin dapat mengunggah satu hingga enam PDF hasil resmi per kelompok dengan pesanan **Selesai**, masing-masing maksimal 100 MB. Cabang menerima email dan dapat membuka PDF dari Portal Cabang. Email memakai lampiran bila ukuran total mencapai paling banyak 17 MiB dan memakai tautan portal untuk ukuran yang lebih besar. Portal menampilkan status email serta menyediakan kirim ulang untuk kegagalan.

Pengguna yang memasang portal dan masih login dapat mengaktifkan push dari Profil. Cabang menerima notifikasi hasil siap dipesan dan verifikasi pesanan, top-up, atau pelunasan Tempo. Admin menerima notifikasi pesanan masuk, impor hasil berhasil, dan email hasil resmi berhasil dikirim.

---

## 5. Verifikasi bukti transfer

Pemeriksaan pembayaran menggunakan verifikasi manual dan, bila diaktifkan, penilaian awal AI/OCR. Admin membandingkan total pesanan, nominal bukti, rekening tujuan, dan alokasi Deposit sebelum mengambil keputusan. AI/OCR membaca nominal, tanggal, bank, serta digit akhir rekening tujuan dan menyimpan hasil Cocok, Perlu ditinjau, Gagal dibaca, atau Belum diperiksa.

OCR menggunakan **Gemini 2.5 Flash-Lite**. Superadmin mengatur API key dari Pengaturan. Sistem menyimpannya secara terenkripsi dan portal hanya menampilkan status konfigurasi. Uji koneksi harus berhasil sebelum OCR dapat diaktifkan. Jika OCR nonaktif atau pembacaan gagal, admin tetap dapat memverifikasi pembayaran secara manual.

Aturan penilaian AI

- Multi-bukti → nominal dijumlahkan sebelum dibandingkan.
- Selisih di luar `tol_kurang`/`tol_lebih` → perlu review (alasan: kurang bayar / lebih bayar).
- Sistem menandai perlu review jika rekening tujuan tidak cocok dengan rekening efektif cabang. Admin dapat menilai ulang tujuan transfer jika penugasan rekening berubah.
- Tanggal transfer lebih tua dari `tanggal pesanan − ai.mundur` hari → perlu review.
- Sistem menyimpan nominal terbaca, tingkat keyakinan, dan alasan penilaian. Keputusan pembayaran berada pada admin berwenang.

---

## 6. Dokumen & email

### 6.1 Dokumen

| Dokumen | Format | Dibuat saat | Penerima |
|---|---|---|---|
| Invoice | PDF | Transfer atau Deposit selesai, Tempo disetujui, atau versi revisi siap terbit | Unduhan cabang dan admin berwenang. Email cabang dan admin penerima Invoice. |
| Surat Jalan | XLSX + PDF | Terbit bersama Invoice dan memiliki versi dokumen yang sesuai | Unduhan admin berwenang. Email penerbitan awal ke admin penerima Surat Jalan. |
| Surat Tagihan Tempo | PDF | Penerbitan periode bulanan dan perubahan yang memerlukan versi baru | Unduhan cabang dan admin berwenang. Email cabang dan admin penerima Invoice. |
| Laporan order line | XLSX | Ekspor diminta dari Reporting | Unduhan oleh cabang untuk datanya sendiri atau Superadmin untuk cakupan yang dipilih. |

Invoice memuat identitas PT Grahita Indonesia, nomor dan versi invoice, tanggal, cabang, rincian order line, biaya packaging bila ada, total, dan informasi pembayaran. Penanda lunas mengikuti status pembayaran. Invoice Tempo dapat menampilkan sisa tagihan dan jatuh tempo.

Surat Jalan PDF dan XLSX berbagi nomor `YYYY-MM-XXX`, dengan urutan global 001–999 menurut bulan penerbitan WIB. Sistem menyimpan nomor dan nama penerima saat nomor diterbitkan pertama kali. Pembuatan ulang dan revisi memakai nomor yang sama. Sistem menolak penerbitan nomor baru setelah urutan bulanan mencapai 999.

### 6.2 Email

| Template | Penerima | Pemicu |
|---|---|---|
| Tautan atur ulang kata sandi | User cabang atau admin | Permintaan atur ulang |
| Undangan admin | Admin baru | Dibuat Superadmin |
| Invoice | Email cabang dan admin ber-flag Invoice | Setelah Invoice terbit, termasuk persetujuan Tempo dan revisi siap terbit |
| Surat Jalan (XLSX + PDF) | Admin ber-flag Surat Jalan | Penerbitan awal |
| Surat Tagihan dan pengingat Tempo | Cabang, serta admin ber-flag Invoice untuk Surat Tagihan | Penerbitan Surat Tagihan dan jadwal pengingat (§11) |
| Kode verifikasi reset data | Email Superadmin peminta | Permintaan kode pada Pengaturan |

| ID | Kebutuhan | Prioritas |
|---|---|---|
| EM-01 | Pengiriman email transaksi melalui outbox dengan satu percobaan awal dan maksimal lima percobaan ulang secara bawaan. | Must |
| EM-02 | Status email (antre / terkirim / gagal) tampil di detail pesanan, dengan tombol kirim ulang. | Must |
| EM-03 | Email gagal muncul sebagai chip "perlu tindakan" di dashboard admin. | Must |
| EM-04 | Konfigurasi produksi memakai SMTP Gmail. Kredensial SMTP dikelola di konfigurasi lingkungan. | Must |

---

## 7. Aturan bisnis

| Kode | Aturan |
|---|---|
| BR-01 | Satu cabang memiliki satu akun. Registrasi memakai token sekali pakai yang diterbitkan Superadmin. |
| BR-02 | Serial order line memakai format `YYYYMMDDXXX`, dengan nomor urut minimal tiga digit dan penghitung harian menurut WIB. |
| BR-03 | Nomor pokok invoice dan nomor pesanan sama. Format `YYYY-MM-XX` memakai minimal `digit_invoice` digit pada nomor urut, dengan penghitung global lintas cabang per bulan WIB. |
| BR-04 | Tanggal pesanan = tanggal submit (WIB), bukan tanggal pembuatan draft. |
| BR-05 | Harga order line di-snapshot saat submit dan tidak ikut berubah bila master harga berubah. |
| BR-06 | Produk Sertifikat: harga 0, otomatis + baris biaya packaging, tidak boleh digabung produk lain, satu invoice tersendiri. |
| BR-07 | Cabang mengubah isi pesanan saat masih draft. Perubahan invoice yang sudah terbit mengikuti alur revisi admin. |
| BR-08 | Deposit Cash & Carry memakai saldo saat submit dan transfer untuk kekurangannya. Jatuh tempo hanya berlaku pada piutang Tempo. |
| BR-09 | Sistem memberikan nomor pesanan dan serial baris di transaksi submit yang berhasil. Baris baru hasil revisi mendapat serial baru. Surat Jalan mempunyai penghitung sendiri saat penerbitan. |
| BR-10 | Semua perhitungan uang dalam Rupiah bulat (tanpa sen). |
| BR-11 | Tanggal bisnis mengikuti Asia/Jakarta. Sistem menyimpan stempel waktu dalam UTC. |

### 7.1 State machine pesanan

1. `draft` dapat diubah atau dihapus oleh cabang. Pengiriman yang berhasil mengubahnya menjadi `submitted`.
2. Pada Transfer dan Deposit, keputusan verifikasi yang sesuai mengubah `submitted` menjadi `done`. Perlu review adalah sub-status verifikasi selama pesanan masih `submitted`.
3. Persetujuan Tempo memindahkan `submitted` ke `approved_unpaid` bila masih ada piutang, atau langsung ke `done` bila saldo tagihan nol. Pelunasan penuh memindahkan `approved_unpaid` ke `done`.
4. Pada Transfer dan Deposit yang sudah selesai, revisi dengan total tetap mempertahankan status `done`. Perubahan total membuka kembali verifikasi di `submitted` sampai pembayaran versi baru direkonsiliasi. Revisi Tempo menyesuaikan piutang dan status lunas sesuai §11.

---

## 8. Cadangan dan pemulihan

Sistem mendukung cadangan terenkripsi untuk PostgreSQL dan penyimpanan objek. Tujuan cadangan mengikuti konfigurasi lingkungan, termasuk Google Drive melalui rclone. Superadmin melihat status dan kegagalan pekerjaan cadangan dari Pengaturan. Pemulihan dan pengujian cadangan dilakukan di lingkungan uji mengikuti [runbook cadangan](../infra/backup/README.md).

---

## 9. Kriteria penerimaan (ringkas)

1. Token registrasi valid menghasilkan tepat satu akun cabang. Sistem menolak token yang kedaluwarsa atau sudah dipakai.
2. Dua akun cabang melihat katalog, transaksi, dokumen, dan ekspor milik cabangnya masing-masing. Manager dapat menangani pesanan dan tagihan lintas cabang. Endpoint khusus Superadmin menolak Manager.
3. Submit paralel menghasilkan nomor invoice dan serial yang unik. Tarif dan pilihan layanan tersimpan pada baris yang dikirim. Pesanan Sertifikat mendapat satu biaya packaging dan hanya memuat produk Sertifikat.
4. Transfer memakai rekening efektif dan bukti. Deposit penuh memakai saldo, sedangkan Deposit yang kurang membutuhkan transfer sebesar selisih. Pengiriman paralel menjaga saldo nonnegatif.
5. Cabang yang memakai Tempo dapat menyertakan Deposit sebagai pembayaran awal. Sistem menolak pesanan yang melampaui sisa plafon atau sedang terkena penahanan. Admin menyetujui pesanan dan dokumen terbit. Pelunasan diterapkan ke invoice tertua yang masih memiliki piutang.
6. Konversi pesanan ke Tempo mempertahankan pembayaran awal yang sah dan membukukan sisa pada periode konversi. Kelebihan pelunasan yang disetujui Superadmin tercatat di jurnal Deposit.
7. Invoice dan Surat Jalan terbit sesuai jenis pembayaran. Kedua format Surat Jalan memakai nomor yang sama. Revisi menyimpan dokumen versi sebelumnya dan email yang gagal dapat dikirim ulang oleh admin berwenang.
8. Ekspor Reporting mengikuti filter dan cakupan peminta. Koreksi Riwayat Transfer tampil di hasil ekspor serta riwayat perubahan dengan nilai sebelumnya.
9. Reset data hanya tersedia untuk Superadmin dengan kode yang sah. Reset transaksi mempertahankan data master dan reset yang gagal tidak menyisakan penghapusan sebagian.
10. Cadangan harian muncul pada tujuan yang dikonfigurasi dan dapat dipulihkan di lingkungan uji.

---

## 10. Acuan implementasi

- [Kontrak API](../openapi/openapi.yaml), [arsitektur](Architecture.md), serta [model data](Database.md) menjelaskan struktur teknis kedua portal.
- [Skenario uji fitur](testing/skenario-e2e-seluruh-fitur.md) dan tes di `api/internal/httpapi` mendukung verifikasi penerimaan. Kriteria di §9 menjelaskan hasil yang diharapkan.
- Virtual Account tercatat dalam [kajian integrasi](design/f3-29/HASIL.md) dan berada di luar cakupan rilis acuan.

---

## 11. Pembayaran Tempo dan piutang cabang

1. **Periode tagihan** mengikuti bulan kalender WIB dari tanggal pesanan dikirim. Pesanan yang dikirim 31 Oktober dan disetujui 2 November tetap masuk periode Oktober. Konversi ke Tempo memakai tanggal konversi. Sistem menerbitkan Surat Tagihan pada tanggal 1 bulan berikutnya. Persetujuan terlambat atau revisi yang mengubah tagihan dapat menerbitkan versi baru, dengan PDF lama tetap tersedia.
2. **Jatuh tempo** memakai tanggal bayar 1–28 yang tersimpan pada pesanan, pada bulan setelah periode tagihan. Jika persetujuan melewati jatuh tempo semula, sistem memakai tanggal bayar berikutnya setelah persetujuan. Status lewat jatuh tempo mulai keesokan hari. Hari libur tidak menggeser tanggal bayar.
3. **Pengiriman dan persetujuan**. Cabang dapat membayar sebagian atau seluruh total dengan Deposit saat submit Tempo, sampai batas saldo yang tersedia. Sisa masuk pemeriksaan plafon. Superadmin menyetujui setelah rekening efektif cabang tersedia. Invoice dan Surat Jalan terbit saat disetujui. Status menjadi `approved_unpaid` bila ada sisa dan `done` bila saldo tagihan nol.
4. **Plafon bulanan** ditetapkan per cabang. Nilai 0 berarti tidak dibatasi. Pemakaian bulan berjalan mencakup sisa piutang yang berasal dari bulan itu dan nilai yang belum dibayar dari pesanan Tempo bulan itu yang menunggu persetujuan. Pembayaran awal dari Deposit mengurangi nilai yang memakai plafon. Konversi dan revisi yang menambah piutang juga tunduk pada plafon periode terkait.
5. **Konversi pesanan** tersedia bagi Superadmin untuk pesanan Transfer atau Deposit yang sudah dikirim dan memenuhi syarat. Sistem mempertahankan alokasi Deposit dan transfer yang sah sebagai pembayaran awal lalu membukukan sisa sebagai piutang Tempo pada periode konversi. Konversi memerlukan alasan, izin Tempo cabang, dan rekening efektif, serta mengikuti plafon dan penahanan Tempo.
6. **Pelunasan** boleh sebagian atau penuh dengan transfer, Deposit, atau keduanya. Deposit saja langsung dibukukan. Untuk pembayaran gabungan, sistem mencadangkan bagian Deposit sampai admin memutuskan bukti transfer, lalu mengembalikan bagian yang tidak terpakai atau seluruh cadangan bila ditolak. Sistem mengalokasikan pelunasan ke invoice terbuka tertua menurut tanggal pesanan, termasuk lintas periode. Kelebihan transfer yang disetujui Superadmin menambah saldo Deposit cabang. Migrasi 0033 memindahkan saldo kredit Tempo yang masih tersisa ke jurnal Deposit.
7. **Revisi** dapat dilakukan setelah persetujuan Tempo. Koreksi positif menambah tagihan dan memakai tanggal bayar berikutnya bila jatuh tempo sudah lewat. Koreksi negatif mengurangi sisa tagihan terlebih dahulu. Bagian yang sudah dibayar dapat menjadi kredit Deposit dengan persetujuan Superadmin. Sistem mempertahankan riwayat versi dan menerbitkan Surat Tagihan baru saat rincian tagihan berubah.
8. **Pengingat** dikirim pada H-3, H, H+1, dan H+7 untuk saldo yang masih terutang. Untuk tanggal bayar 1–3, sistem melewati H-3 dan mulai mengingatkan pada hari H.
9. **Penahanan Tempo** berlaku saat opsi tahan bila telat aktif dan cabang masih menunggak. Cabang dapat menyimpan draft atau memilih cara bayar lain yang diizinkan. Pelunasan pending yang menutup seluruh tunggakan memberi tenggang maksimal dua hari kerja. Pengajuan ulang tidak memperpanjang tenggang. Penahanan berakhir saat tunggakan lunas atau Superadmin mengubah aturan cabang.
10. **Pemantauan** menampilkan total piutang, tunggakan, umur piutang 0–30/31–60/>60 hari, status pelunasan, dan PDF Surat Tagihan. Manager dan Superadmin dapat mengekspor piutang. Cabang mengakses tagihan dan riwayatnya sendiri.
