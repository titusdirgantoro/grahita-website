import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";

import { Card, PageHead } from "@grahita/ui";

import catalog from "./documentation-scenarios.json";
import { DatabaseUmlDiagrams, GuideFlowDiagram, OverviewFlowDiagram } from "./documentation-diagrams";
import { GuideScreenshot, type GuideScreenshotId } from "./documentation-screenshot";
import { ScenarioFlowToggle } from "./documentation-scenario-flowchart";
import styles from "./documentation.module.css";

type Section = "panduan" | "teknis";

interface Scenario {
  id: string;
  priority: string;
  layer: string;
  action: string;
  expected: string;
}

interface ScenarioGroup {
  title: string;
  items: Scenario[];
}

const scenarioGroups = catalog as ScenarioGroup[];
const totalScenarios = scenarioGroups.reduce((sum, group) => sum + group.items.length, 0);

const screenshotsBySection = {
  akses: ["admin-masuk", "token"],
  master: ["admin-cabang", "katalog"],
  pesanan: ["pemesanan", "admin-pesanan"],
  transfer: ["kirim-transfer", "admin-verifikasi"],
  deposit: ["deposit", "admin-topup"],
  tempo: ["kirim-tempo", "bayar-gabungan", "admin-pelunasan"],
  dokumen: ["admin-dokumen", "admin-revisi", "admin-simpan-revisi"],
  pantau: ["admin-reporting"],
  pengecualian: ["admin-review-transfer", "admin-tolak-pelunasan", "admin-batalkan-deposit", "admin-alihkan-tempo"],
  "pengaturan-awal": ["admin-rekening-efektif", "admin-harga-cabang", "admin-token-registrasi", "admin-undang-admin"],
  pemulihan: ["admin-invoice-belum-terbit", "admin-email-gagal", "admin-koreksi-transfer", "admin-riwayat-koreksi", "admin-audit-koreksi"],
} as const satisfies Record<string, readonly GuideScreenshotId[]>;

const guide = [
  {
    id: "akses",
    title: "1. Akses dan akun",
    audience: "Superadmin · Manager · Cabang",
    steps: [
      "Superadmin membuat master cabang, memilih cara pembayaran yang diizinkan, menetapkan rekening tujuan, lalu membuat token registrasi. Token dikirim lewat jalur komunikasi resmi dan hanya berlaku satu kali.",
      "Cabang membuka halaman daftar, memvalidasi token, memeriksa identitas cabang yang terkunci, lalu mengisi telepon dan kata sandi. Setelah aktivasi, cabang masuk melalui portal cabang.",
      "Admin masuk melalui portal admin. Superadmin dapat mengundang admin, mengubah peran dan flag penerima email; Manager hanya melihat fungsi sesuai haknya.",
      "Jika lupa kata sandi, gunakan tautan Lupa kata sandi. Di Profil, pemilik akun dapat mengganti kata sandi; admin juga dapat mengganti nama tampilannya. Mengganti kata sandi mencabut sesi lain.",
    ],
    note: "Token salah, kedaluwarsa, atau sudah dipakai tidak dapat digunakan ulang. Cabang dan akun yang nonaktif tidak dapat masuk.",
  },
  {
    id: "master",
    title: "2. Siapkan cabang, produk, harga, dan rekening",
    audience: "Superadmin · Manager",
    steps: [
      "Di Cabang, isi identitas dan pilih satu atau beberapa izin pembayaran: Transfer, Deposit, dan Tempo. Tiap pesanan nantinya memilih tepat satu cara bayar.",
      "Untuk Tempo, isi tanggal bayar 1–28, plafon bulanan, dan aturan penahanan saat ada tunggakan. Plafon Rp0 berarti tanpa batas. Tanggal bayar disalin saat pesanan Tempo dikirim atau saat sisa pembayaran dialihkan ke Tempo.",
      "Di Rekening bank, Superadmin mengelola rekening aktif dan penugasan per cabang. Cabang hanya melihat rekening efektif miliknya.",
      "Di Katalog product, kelola produk aktif, tipe Sertifikat, urutan, dan harga tiap cabang. Tarif dapat memuat Produksi, PI, Bea SPV, dan komponen Expres dari tarif lama. Harga dikunci saat pesanan dikirim.",
      "Di Pengaturan, Superadmin menetapkan biaya packaging, batas unggah, masa token/reset, izin revisi Manager, serta opsi OCR. Kunci Gemini 2.5 Flash-Lite hanya diisi dan dikelola Superadmin.",
    ],
    note: "Produk tanpa harga cabang tidak tersedia di katalog cabang tersebut. Perubahan master tidak menghitung ulang pesanan yang telah dikirim.",
  },
  {
    id: "pesanan",
    title: "3. Buat dan kirim pesanan cabang",
    audience: "Cabang",
    steps: [
      "Buka Katalog untuk melihat produk dan harga cabang sendiri, lalu buat draft dari Pesanan. Draft dapat disimpan, diubah, dihapus, dan dibuka kembali.",
      "Isi Nama Instansi, produk, dan jumlah pcs pada setiap kartu item. Pilih Regular, Express, atau Super Express. Biaya layanan Express Rp100.000 dan Super Express Rp150.000 dikenakan sekali per baris.",
      "Periksa harga per pcs, Produksi, PI, biaya layanan, Bea SPV, dan subtotal. Gunakan Tambah baris untuk item atau instansi berikutnya. Keterangan item dan catatan pesanan dapat diisi bila perlu.",
      "Klik Kirim pesanan dan pilih cara bayar yang diizinkan. Lampirkan bukti saat Transfer atau saat Deposit kurang. Nomor pesanan mengikuti tahun dan bulan WIB, misalnya 2026-12-0042, dengan lebar urutan dari Pengaturan. Serial per baris mengikuti tanggal WIB.",
      "Dari daftar Pesanan Cabang, klik baris untuk membuka detail. Ringkasan menampilkan status dan total. Buka Rincian biaya per item atau lompat ke Pembayaran dan Invoice. Nomor serial dapat dilihat admin pada kartu item dan tersedia pada dokumen serta Reporting.",
      "Di Portal Admin, buka Riwayat pemesanan lalu detail pesanan. Lihat progres, kartu item, dan tab Dokumen, Riwayat, atau Email. Tautan Ke pembayaran dan bukti membawa Anda ke panel pemeriksaan.",
    ],
    note: "Pesan Sertifikat secara terpisah. Harga produknya Rp0 dan biaya packaging ditambahkan otomatis sekali per pesanan. Setelah pesanan dikirim, hubungi admin Pusat untuk koreksi.",
  },
  {
    id: "transfer",
    title: "4. Jalur Transfer",
    audience: "Cabang · Manager · Superadmin",
    steps: [
      "Cabang memastikan rekening tujuan yang berlaku, memilih Transfer, dan melampirkan bukti pada dialog Kirim pesanan. Jika rekening belum tersedia, hubungi admin Pusat sebelum transfer.",
      "Buka detail pesanan dan pilih Tinjau bukti atau Verifikasi. Cocokkan rekening tujuan dan dana yang diterima. Jika perlu informasi tambahan, tandai Perlu review beserta alasannya.",
      "Bila AI aktif, Gemini membaca bukti dan menampilkan Pemeriksaan AI: Cocok, Perlu ditinjau, Gagal dibaca, atau Belum diperiksa. Ini hanya pemeriksaan awal; pesanan tetap Menunggu verifikasi. Admin memeriksa bukti lalu memutuskan pembayaran.",
      "Setelah nilai pembayaran memenuhi total, pesanan menjadi Selesai. Worker menerbitkan invoice dan surat jalan serta mengirim email sesuai flag penerima.",
    ],
    note: "Bukti berlebih yang dialihkan ke Deposit memerlukan keputusan Superadmin. Verifikasi berulang tidak boleh membuat pembayaran ganda.",
  },
  {
    id: "deposit",
    title: "5. Jalur Deposit",
    audience: "Cabang · Manager · Superadmin",
    steps: [
      "Cabang membuka Deposit untuk melihat saldo dan mutasi. Cabang dengan izin Deposit dapat mengajukan top-up dengan memilih rekening, mengisi nominal, dan mengunggah bukti. Saldo bertambah setelah verifikasi.",
      "Admin meninjau top-up. Hanya Superadmin dapat memverifikasi kredit saldo; Manager dapat meninjau atau menolak sesuai haknya.",
      "Saat submit, sistem memakai saldo yang tersedia. Jika saldo kurang dari total, cabang mengunggah bukti untuk selisihnya; pesanan menjadi Selesai setelah seluruh sumber pembayaran disetujui.",
      "Cocokkan saldo, jurnal, alokasi, dan sisa pesanan. Reversal dan revisi yang menyentuh Deposit memerlukan alasan dan otorisasi yang sesuai.",
    ],
    note: "Saldo dan harga bisa berubah sejak form dibuka. Jika muncul konflik versi, muat ulang sebelum melanjutkan.",
  },
  {
    id: "tempo",
    title: "6. Jalur Tempo dan pelunasan",
    audience: "Cabang · Manager · Superadmin",
    steps: [
      "Cabang memilih Tempo saat pengiriman dan boleh mengisi Deposit awal. Jika dikosongkan, saldo tidak dipotong otomatis. Periksa Sisa yang masuk Tempo dan plafon sebelum mengirim. Plafon mencakup sisa piutang dan pesanan Tempo yang menunggu persetujuan pada bulan yang sama.",
      "Manager atau Superadmin memilih Setujui (tempo). Jika masih ada sisa, status menjadi Disetujui dan belum lunas. Jika total sudah tertutup, status menjadi Selesai. Invoice dan Surat Jalan dibuat setelah persetujuan. Periode mengikuti tanggal kirim WIB. Jatuh tempo memakai tanggal bayar yang tersimpan dan bergeser bila persetujuan terlambat.",
      "Jika pesanan Transfer atau Deposit masih menunggu verifikasi dan ada sisa, Superadmin dapat memilih Jadikan sisa pembayaran sebagai Tempo. Cocokkan dana dan rekening, isi alasan, lalu periksa sisa yang dialihkan. Periode pengalihan mengikuti tanggal tindakan WIB.",
      "Cabang membuka Tagihan untuk memeriksa jatuh tempo dan Surat Tagihan bulanan. Pelunasan dengan Deposit saja dicatat langsung, termasuk pembayaran sebagian. Transfer memerlukan bukti dan verifikasi. Pada Deposit + Transfer, bagian Deposit dicadangkan selama bukti diperiksa.",
      "Admin memverifikasi bukti di Tagihan cabang. Sistem mengalokasikan pembayaran mulai dari invoice terlama. Jika bukti ditolak atau Deposit tidak habis terpakai, sisa cadangan kembali ke saldo. Kelebihan transfer masuk Deposit setelah verifikasi Superadmin.",
      "Pengingat dikirim pada H, H+1, dan H+7 saat tagihan masih bersisa. H-3 juga berlaku untuk tanggal bayar 4–28. Tunggakan mulai H+1 WIB. Jika aturan penahanan aktif, hanya pilihan Tempo yang ditahan.",
    ],
    note: "Bukti yang cukup menutup tunggakan memberi masa tenggang dua hari kerja selama pemeriksaan. Unggahan ulang tidak memperpanjangnya. Seluruh dana tersedia tercatat di saldo Deposit.",
  },
  {
    id: "dokumen",
    title: "7. Dokumen, revisi, dan riwayat",
    audience: "Cabang · Manager · Superadmin",
    steps: [
      "Cabang membuka bagian Invoice di detail pesanan atau tab Riwayat invoice di menu Pesanan. Pilih versi asli atau revisi yang sudah terbit. Admin membuka tab Dokumen untuk Invoice PDF dan Surat Jalan PDF/XLSX.",
      "Surat Jalan baru memakai nomor sendiri berbentuk YYYY-MM-XXX. Nomor dan penerima disimpan saat nomor ditetapkan. Invoice dan Surat Jalan PDF memakai A4 mendatar.",
      "Buka Revisi invoice pada pesanan Selesai atau Tempo yang sudah disetujui. Periksa versi saat ini, estimasi total baru, dan selisihnya sambil mengedit kartu item. Estimasi tidak ditampilkan untuk Sertifikat karena biaya packaging dihitung saat simpan.",
      "Isi alasan wajib dan simpan. Total final dihitung server, nomor invoice tetap, dan versi dokumen bertambah. Unduh versi lama dari Dokumen. Revisi tersedia untuk Manager bila diizinkan di Pengaturan.",
      "Jika revisi memengaruhi Deposit, periksa bagian Pengembalian Deposit dan isi rencana yang diperlukan. Pada Tempo, selisih mengubah piutang. Kelebihan yang memenuhi syarat masuk saldo Deposit melalui tindakan Superadmin.",
    ],
    note: "Dokumen dibuat di latar belakang. Periksa tab Dokumen untuk versi yang siap dan tab Email untuk status pengiriman serta Kirim ulang. Setelah revisi, invoice dikirim ulang sesuai penerima yang ditetapkan. Surat Jalan revisi tersedia di tab Dokumen.",
  },
  {
    id: "pantau",
    title: "8. Pantau, laporkan, dan kelola sistem",
    audience: "Manager · Superadmin",
    steps: [
      "Dashboard dan Riwayat pemesanan menampilkan order, status verifikasi, filter, dan item yang perlu tindakan. Deposit cabang menampilkan top-up, sedangkan Tagihan cabang menampilkan piutang, umur piutang, pelunasan, dan Surat Tagihan.",
      "Reporting menampilkan satu baris per item. Superadmin dapat memfilter lintas cabang dan membuat ekspor XLSX. Cabang dapat memfilter dan mengunduh Excel untuk cabang sendiri. Ekspor piutang tersedia di Tagihan cabang.",
      "Di Riwayat Transfer, Superadmin dapat memeriksa bukti pesanan, top-up, dan pelunasan Tempo. Koreksi tanggal atau nominal tercatat di Riwayat perubahan dan berlaku untuk laporan Riwayat Transfer serta ekspornya.",
      "User management mengelola akun sesuai peran. Superadmin dapat memeriksa aktor, waktu, dan perubahan di Audit log. Cabang dapat membuka Tutorial untuk mengikuti langkah, tangkapan layar, dan penjelasan setiap penanda.",
      "Untuk masalah akses, periksa status akun, peran, sesi, dan rekening yang ditugaskan. Untuk masalah transaksi, periksa timeline, verifikasi, job, dokumen, dan audit sebelum mengulang aksi.",
    ],
    note: "Di Pengaturan, Superadmin dapat melihat status OCR dan riwayat cadangan. Periksa status pekerjaan terbaru sebelum mengandalkan salinan cadangan.",
  },
  {
    id: "pengecualian",
    title: "9. Tangani transaksi pengecualian",
    audience: "Manager · Superadmin",
    steps: [
      "Jika bukti pesanan Transfer atau Deposit bermasalah, buka detail pesanan dan pilih Tinjau bukti. Tentukan Alasan review, lalu klik Tandai perlu review. Pesanan tetap menunggu verifikasi. Saldo dan sisa tagihan tetap sama.",
      "Jika bukti pelunasan Tempo bermasalah, buka Tagihan cabang, cocokkan cabang dan pengajuan, lalu pilih Tolak bukti. Isi alasan dan konfirmasi. Pengajuan menjadi Ditolak, tagihan tetap bersisa, dan Deposit yang dicadangkan kembali ke saldo tersedia. Untuk bukti top-up, gunakan Deposit cabang → Tolak, isi alasan, lalu simpan. Top-up yang ditolak tidak menambah saldo.",
      "Superadmin dapat mengembalikan Deposit yang salah dialokasikan ke pesanan yang masih menunggu verifikasi. Buka Pembayaran dan bukti, cari alokasi aktif, lalu pilih Batalkan. Isi nominal hingga sebesar alokasi aktif beserta alasannya. Saldo Deposit dan sisa tagihan pesanan bertambah sebesar nominal pembatalan. Periksa keduanya sebelum memverifikasi pembayaran.",
      "Untuk mengalihkan sisa ke Tempo, Superadmin membuka pesanan Transfer atau Deposit yang masih menunggu verifikasi, lalu memilih Jadikan sisa pembayaran sebagai Tempo. Cocokkan rekening dan dana masuk per bukti, periksa Deposit yang sudah dipakai, isi alasan, lalu centang konfirmasi dan klik Setujui Tempo. Sisa masuk Tagihan cabang dan pesanan menjadi Disetujui (belum lunas).",
    ],
    note: "Pengalihan mengikuti izin, penahanan, dan plafon Tempo cabang. Jika dana sudah menutup total pesanan, gunakan verifikasi pembayaran. Untuk pesanan yang sudah disetujui atau selesai, periksa opsi pengembalian Deposit di Revisi invoice.",
  },
  {
    id: "pengaturan-awal",
    title: "10. Siapkan cabang untuk pertama kali",
    audience: "Superadmin · Manager untuk matriks harga",
    steps: [
      "Superadmin mengaktifkan rekening di menu Rekening bank. Di Cabang, buka kartu cabang, pilih Kelola rekening tujuan, centang rekening yang boleh dipakai, lalu klik Simpan assignment. Buka kembali daftar untuk memeriksa status Efektif. Tanpa rekening efektif, instruksi transfer dan unggah bukti cabang diblokir.",
      "Manager atau Superadmin menetapkan harga di Katalog product → Matriks harga. Klik sel pada perpotongan produk dan cabang. Isi HJM, PI, dan SPV, periksa Tarif per item, lalu simpan. Pastikan produk aktif dan selnya berisi tarif agar produk tersedia di katalog cabang. Sertifikat memakai harga Rp0.",
      "Untuk membuat token registrasi, Superadmin menyimpan cabang aktif dengan nama kepala cabang dan email yang benar. Buka Detail cabang → Akun & token registrasi → Buat token. Salin token sebelum menutup dialog dan kirim lewat jalur resmi. Cabang menggunakan token sekali sebelum kedaluwarsa. Membuat token baru membatalkan token sebelumnya.",
      "Superadmin mengundang admin lewat User management → User admin → Undang admin. Isi nama dan email, pilih Role, atur penerima salinan invoice atau Surat Jalan, lalu klik Kirim undangan. Penerima membuka tautan di email untuk membuat kata sandi.",
    ],
    note: "Untuk cabang yang sudah punya akun, gunakan Lupa kata sandi untuk pemulihan akses. Token registrasi tersedia bagi cabang yang belum punya akun.",
  },
  {
    id: "pemulihan",
    title: "11. Pulihkan dokumen dan telusuri koreksi",
    audience: "Manager · Superadmin",
    steps: [
      "Jika invoice belum terbit, buka tab Dokumen di detail pesanan Selesai atau Tempo yang sudah Disetujui. Selama pesan otomatis masih tampil, tunggu daftar diperbarui. Jika status gagal dimuat atau koneksi terputus, klik Muat ulang status. Jika berkas versi berjalan masih belum tersedia, gunakan Buat dokumen dan periksa kembali hasilnya di tab Dokumen.",
      "Jika email pesanan gagal, buka tab Email. Periksa penerima, jumlah percobaan, dan pesan galat pada baris failed. Setelah penyebabnya ditangani, gunakan Kirim ulang pada jenis email yang gagal. Periksa riwayat sampai baris percobaan menunjukkan sent.",
      "Untuk mengoreksi laporan transfer, Superadmin memfilter Riwayat Transfer menurut cabang atau tanggal, mencocokkan bukti, lalu memilih Edit. Perbaiki tanggal transfer atau nominal dan klik Simpan koreksi. Buka Riwayat perubahan untuk melihat nilai sebelum dan sesudah beserta aktor dan waktu WIB.",
      "Untuk menelusuri koreksi, Superadmin membuka Audit log, memilih Entitas Riwayat Transfer dan Aksi Ubah. Gunakan aktor atau rentang tanggal bila perlu, lalu cocokkan waktu dan aktornya dengan Riwayat perubahan. Klik Lihat diff untuk membandingkan nilai sebelum dan sesudah.",
    ],
    note: "Koreksi Riwayat Transfer hanya memperbarui tampilan laporan dan ekspor Excel. Saldo Deposit, verifikasi, dan piutang Tempo tetap mengikuti transaksi sumber.",
  },
] as const;

function ScenarioCatalog() {
  const [query, setQuery] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (window.location.hash !== "#skenario") return;
    const frame = window.requestAnimationFrame(() => heading.current?.scrollIntoView());
    return () => window.cancelAnimationFrame(frame);
  }, []);
  const filtered = useMemo(() => {
    const term = query.trim().toLocaleLowerCase("id-ID");
    return scenarioGroups.map((group) => ({
      ...group,
      items: term
        ? group.items.filter((item) => `${item.id} ${item.priority} ${item.layer} ${item.action} ${item.expected}`.toLocaleLowerCase("id-ID").includes(term))
        : group.items,
    })).filter((group) => group.items.length > 0);
  }, [query]);
  const count = filtered.reduce((sum, group) => sum + group.items.length, 0);

  return (
    <Card as="section" className={styles.article}>
      <h2 id="skenario" ref={heading}>{`Katalog ${totalScenarios} skenario end to end`}</h2>
      <p>Katalog ini memuat seluruh perjalanan, variasi, hasil yang diharapkan, dan kasus kegagalan dari rencana uji sistem. Cari berdasarkan ID, fitur, peran, atau kata kunci. Ini adalah daftar skenario, bukan status hasil pengujian.</p>
      <GuideFlowDiagram sectionId="skenario" title="Katalog skenario pengujian" />
      <label className={styles.searchLabel} htmlFor="cari-skenario">Cari skenario</label>
      <input id="cari-skenario" className={styles.search} type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Contoh: Tempo, bukti, ORD-11" />
      <p className={styles.count} role="status">{count} dari {totalScenarios} skenario ditampilkan</p>
      {filtered.length === 0 ? <p>Tidak ada skenario yang cocok. Coba kata kunci lain.</p> : (
        <div className={styles.scenarioGroups}>
          {filtered.map((group, index) => (
            <details key={group.title} open={query.length > 0 || index === 0}>
              <summary>{group.title} <span>{group.items.length} skenario</span></summary>
              <ol className={styles.scenarioList}>
                {group.items.map((item) => (
                  <li key={item.id}>
                    <div className={styles.scenarioMeta}><strong>{item.id}</strong><span>{item.priority} · {item.layer}</span></div>
                    <p>{item.action.replaceAll("`", "")}</p>
                    {item.expected ? <p className={styles.expected}><b>Hasil:</b> {item.expected.replaceAll("`", "")}</p> : null}
                    <ScenarioFlowToggle id={item.id} action={item.action} expected={item.expected} />
                  </li>
                ))}
              </ol>
            </details>
          ))}
        </div>
      )}
    </Card>
  );
}

function Guide() {
  return (
    <>
      <Card as="section" className={styles.article}>
        <h2 id="alur">Alur dari awal hingga selesai</h2>
        <p>Mulai dari data master, cabang membuat draft dan memilih satu cara bayar per pesanan. Setiap jalur berakhir pada dokumen dan riwayat; Tempo juga melewati pelunasan piutang.</p>
        <p>Buka tangkapan layar di setiap bagian. Nomor pada gambar cocok dengan penjelasan di bawahnya. Contoh memakai data simulasi.</p>
        <OverviewFlowDiagram />
      </Card>
      <nav className={styles.toc} aria-label="Isi panduan">
        {guide.map((section) => <a key={section.id} href={`#${section.id}`}>{section.title}</a>)}
      </nav>
      {guide.map((section) => (
        <Card as="section" className={styles.article} key={section.id}>
          <h2 id={section.id}>{section.title}</h2>
          <p className={styles.audience}>{section.audience}</p>
          <GuideFlowDiagram sectionId={section.id} title={section.title} />
          <ol className={styles.steps}>{section.steps.map((step) => <li key={step}>{step}</li>)}</ol>
          <p className={styles.note}><b>Perhatikan:</b> {section.note}</p>
          <div className={styles.screenshots}>
            {screenshotsBySection[section.id].map((id) => <GuideScreenshot key={id} id={id} />)}
          </div>
        </Card>
      ))}
    </>
  );
}

const entities = [
  ["branches → branch_prices / branch_tariff_versions", "Izin bayar, rekening, dan tarif efektif tiap cabang"],
  ["branches → orders → order_lines", "Satu cabang memiliki banyak pesanan; tiap baris menyimpan instansi, serial, qty, dan snapshot komponen harga"],
  ["orders → payment_proofs → verification_logs", "Bukti, keputusan verifikasi, dan jejak audit pembayaran"],
  ["branches → branch_deposit_accounts → branch_deposit_transactions", "Saldo dan mutasi Deposit dengan sumber serta versi jurnal"],
  ["orders → tempo_charges → tempo_allocations", "Piutang dan alokasi pelunasan FIFO lintas invoice"],
  ["tempo_receipts → tempo_allocations / branch_deposit_transactions", "Pelunasan Transfer, Deposit, atau gabungan. Jurnal mencatat penggunaan atau pelepasan Deposit dan kelebihan transfer."],
  ["orders → tempo_conversion_payments", "Bukti transfer yang sudah dicocokkan saat Superadmin mengalihkan sisa pesanan ke Tempo. Periode pengalihan dicatat pada pesanan."],
  ["tempo_statements → tempo_statement_lines", "Surat Tagihan berversi per cabang dan periode"],
  ["orders → documents / invoice_revisions / delivery_note_numbers", "Dokumen berversi, snapshot revisi, serta nomor Surat Jalan dan penerimanya"],
] as const;

function Technical() {
  return (
    <>
      <Card as="section" className={styles.article}>
        <h2 id="arsitektur">Arsitektur sistem yang berjalan</h2>
        <p>Portal Cabang dan Portal Admin memakai React, TypeScript, Vite, dan paket UI bersama. Nginx menangani HTTPS di host, lalu meneruskan permintaan ke Caddy. Caddy melayani aplikasi web dan meneruskan permintaan API ke Go. API dan worker River memakai PostgreSQL yang sama.</p>
        <div className={styles.architecture} role="img" aria-label="Portal Cabang dan Admin melalui Nginx dan Caddy menuju API Go dan worker River. Layanan pendukung meliputi PostgreSQL, MinIO, Gotenberg, SMTP, dan Gemini opsional.">
          <div className={styles.archPortals}>
            <div><b>Portal Cabang</b><span>React · Vite</span></div>
            <div><b>Portal Admin</b><span>React · Vite</span></div>
          </div>
          <span className={styles.archArrow} aria-hidden="true">↓</span>
          <div><b>Nginx dan Caddy</b><span>HTTPS di Nginx · Caddy melayani web dan proxy API</span></div>
          <span className={styles.archArrow} aria-hidden="true">↓</span>
          <div><b>API Go + worker River</b><span>Auth · master · pesanan · pembayaran · dokumen · laporan</span></div>
          <span className={styles.archArrow} aria-hidden="true">↓</span>
          <div className={styles.archServices}>
            <span>PostgreSQL 18<br />data, sesi, audit, antrean</span>
            <span>MinIO / S3<br />bukti dan dokumen</span>
            <span>Gotenberg<br />render PDF</span>
            <span>SMTP<br />email</span>
            <span>Gemini 2.5 Flash-Lite<br />OCR opsional</span>
          </div>
        </div>
      </Card>
      <nav className={styles.toc} aria-label="Isi dokumentasi teknis">
        <a href="#arsitektur">Arsitektur</a><a href="#relasi">Relasi data</a><a href="#mekanisme">Mekanisme</a><a href="#operasi">Operasi</a>
        <a href="#skenario">{totalScenarios} skenario</a>
      </nav>
      <Card as="section" className={styles.article}>
        <h2 id="relasi">Model data dan relasi inti</h2>
        <p>Diagram UML/ERD berikut menampilkan tabel dan foreign key inti dari migrasi database, beserta kardinalitas relasinya. PK berarti primary key; FK berarti foreign key; tanda tanya berarti relasi opsional. Tabel pendukung lain diringkas di bawah diagram. Nominal uang disimpan sebagai BIGINT Rupiah bulat; timestamp disimpan UTC lalu ditampilkan dalam WIB.</p>
        <DatabaseUmlDiagrams />
        <dl className={styles.entities}>
          {entities.map(([name, explanation]) => <div key={name}><dt>{name}</dt><dd>{explanation}</dd></div>)}
        </dl>
      </Card>
      <Card as="section" className={styles.article}>
        <h2 id="mekanisme">Mekanisme transaksi dan dokumen</h2>
        <div className={styles.techGrid}>
          <div><h3>Status pesanan</h3><p>Draft menjadi submitted saat dikirim. Transfer dan Deposit menjadi done setelah pembayaran penuh diverifikasi. Tempo yang disetujui menjadi approved_unpaid jika masih bersisa, atau done jika total sudah tertutup. Nomor, serial, harga, dan data pembayaran disimpan pada transaksi yang menetapkannya.</p></div>
          <div><h3>Saldo Deposit dan piutang Tempo</h3><p>Plafon Tempo menghitung sisa piutang dan pesanan menunggu persetujuan untuk bulan yang sama. Pelunasan dialokasikan mulai dari invoice terlama. Dana tersedia dan kelebihan transfer dicatat di jurnal Deposit. Migrasi 33 memindahkan saldo Tempo historis yang masih tersedia ke Deposit.</p></div>
          <div><h3>Pekerjaan asinkron</h3><p>River menangani PDF, email, OCR, Surat Tagihan, pengingat, ekspor, dan cadangan. Tab Dokumen Admin menerima pembaruan status melalui aliran peristiwa. Dokumen berversi disimpan di S3 dan diunduh melalui tautan berumur pendek. Operasi yang mendukung kunci idempotensi memakai kunci yang sama saat percobaan ulang.</p></div>
          <div><h3>Kontrol akses</h3><p>Sesi memakai cookie aman dan CSRF; kata sandi di-hash Argon2id. API memeriksa role dan kepemilikan cabang pada setiap permintaan. Rahasia OCR disimpan terenkripsi dan pengelolaannya khusus Superadmin; audit mencatat perubahan tanpa menyalin rahasia.</p></div>
        </div>
      </Card>
      <Card as="section" className={styles.article}>
        <h2 id="operasi">Operasi, pemantauan, dan pemulihan</h2>
        <ul className={styles.steps}>
          <li>Deploy memakai image API/web dan migrasi goose; cek kedua host melalui /readyz dan versi migrasi sebelum membuka trafik.</li>
          <li>Prometheus memantau API, worker, dan layanan pendukung; log JSON dikumpulkan melalui Loki. Endpoint /metrics hanya tersedia di jaringan internal.</li>
          <li>Produksi memakai target cadangan lokal. Periksa riwayat database dan objek terenkripsi di Pengaturan. Pemulihan dari kehilangan VPS memerlukan salinan offsite dan uji pemulihan dari salinan tersebut.</li>
          <li>Jika job gagal, periksa status River, log worker, objek S3, dan audit sebelum retry. Jaga nomor, ledger, dan versi dokumen tetap konsisten.</li>
        </ul>
      </Card>
      <ScenarioCatalog />
    </>
  );
}

export function DocumentationPage({ section }: { section: Section }) {
  return (
    <>
      <PageHead title="Dokumentasi" sub="Panduan penggunaan dan rancangan teknis sistem Grahita" />
      <div className={styles.stack}>
        <nav className={styles.tabs} aria-label="Jenis dokumentasi">
          <Link to="/dokumentasi" activeOptions={{ exact: true }} aria-current={section === "panduan" ? "page" : undefined}>Panduan Penggunaan</Link>
          <Link to="/dokumentasi/teknis" aria-current={section === "teknis" ? "page" : undefined}>Dokumentasi Teknis</Link>
        </nav>
        {section === "panduan" ? <Guide /> : <Technical />}
      </div>
    </>
  );
}
