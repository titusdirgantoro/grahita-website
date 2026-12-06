import { Link } from "@tanstack/react-router";

import styles from "./tutorial-guide.module.css";
import gambar from "./tutorial-screens.json";

type Bagian = {
  id: string;
  judul: string;
  langkah: string[];
  layar: (keyof typeof gambar)[];
  tujuan?: { teks: string; ke: "/" | "/katalog" | "/pesanan" | "/pesanan/baru" | "/deposit" | "/tagihan" | "/profil" | "/reporting" };
};

const BAGIAN: Bagian[] = [
  {
    id: "akses",
    judul: "Aktivasi akun dan masuk",
    langkah: [
      "Minta token registrasi dari admin Pusat. Buka Daftar dengan token, isi token, lalu tekan Lanjutkan. Token hanya bisa dipakai satu kali. Jika kedaluwarsa atau sudah terpakai, minta token baru.",
      "Cocokkan data cabang yang sudah diisi Pusat. Lengkapi nomor telepon, buat kata sandi minimal 8 karakter yang memuat huruf dan angka, lalu konfirmasikan dan pilih Buat akun.",
      "Masuk dengan email dan kata sandi akun cabang. Jika akun Pusat tidak dapat masuk, gunakan akun Portal Cabang yang diberikan kepada Anda.",
    ],
    layar: ["masuk", "token", "aktivasi"],
  },
  {
    id: "katalog",
    judul: "Beranda, navigasi, dan Katalog",
    langkah: [
      "Gunakan Beranda untuk melihat pesanan bulan ini, draft, dan pesanan yang menunggu verifikasi. Tombol Buat pesanan membawa Anda langsung ke editor.",
      "Di ponsel, buka Lainnya pada navigasi bawah untuk menemukan Tagihan, Reporting, Tutorial, atau Profil.",
      "Buka Katalog untuk mencari produk dan memeriksa harga khusus cabang. Produk yang tersedia mengikuti pengaturan Pusat.",
    ],
    layar: ["beranda", "menu-hp", "katalog"],
    tujuan: { teks: "Buka Katalog", ke: "/katalog" },
  },
  {
    id: "buat",
    judul: "Buat dan kelola draft pesanan",
    langkah: [
      "Buka Buat pesanan. Isi Nama Instansi, Produk, dan Jumlah pcs pada setiap kartu. Pilih Tambah baris untuk produk atau instansi berikutnya. Gunakan Hapus pada kartu yang tidak jadi dipesan.",
      "Pilih Regular, Express, atau Super Express di setiap kartu. Regular tanpa tambahan. Express Rp100.000 dan Super Express Rp150.000 dikenakan sekali per baris. Periksa Harga/pcs, Produksi, PI, biaya layanan, Bea SPV, dan total. Isi Keterangan per item atau Catatan untuk seluruh pesanan bila perlu.",
      "Buat pesanan terpisah untuk Sertifikat. Harga produknya Rp0 dan biaya packaging ditambahkan otomatis sekali per pesanan.",
      "Tekan Simpan draft. Buka detailnya kembali untuk Ubah, Hapus draft, atau Kirim pesanan. Jika sistem mendeteksi draft sudah diubah melalui perangkat lain, salin isian yang masih diperlukan sebelum memuat versi terbaru.",
    ],
    layar: ["pemesanan", "sertifikat", "draft"],
    tujuan: { teks: "Buat pesanan", ke: "/pesanan/baru" },
  },
  {
    id: "kirim",
    judul: "Kirim pesanan dan pantau verifikasi",
    langkah: [
      "Buka detail draft dan tekan Kirim pesanan. Pilih Transfer, Deposit, atau Tempo sesuai opsi yang diberikan Pusat untuk cabang Anda. Panduan untuk setiap cara bayar ada di bagian berikutnya.",
      "Saat dikirim, pesanan baru mendapat nomor dengan format YYYY-MM-XXXX. Harga dan item terkunci. Pesanan masuk Menunggu verifikasi hingga ditinjau admin Pusat.",
      "Jika status Perlu review, baca alasannya. Jika form tambah bukti tersedia, pilih berkas tambahan dan unggah dari detail pesanan. Untuk koreksi pesanan setelah dikirim, hubungi admin Pusat.",
    ],
    layar: ["perlu-review"],
    tujuan: { teks: "Lihat pesanan", ke: "/pesanan" },
  },
  {
    id: "transfer",
    judul: "Kirim pesanan dengan Transfer",
    langkah: [
      "Pastikan rekening tujuan yang berlaku untuk cabang Anda sebelum mengirim dana. Jika dialog menunjukkan rekening belum tersedia atau gagal dimuat, hubungi admin Pusat. Sistem memblokir pengiriman yang memerlukan bukti sampai rekening tersedia.",
      "Di dialog Kirim pesanan, pilih Transfer. Unggah bukti JPG, PNG, atau PDF. Untuk beberapa transfer, lampirkan masing-masing bukti sesuai batas yang ditampilkan.",
      "Kirim pesanan dan pantau hasilnya di detail. Bukti yang sudah tersimpan tetap dapat dipakai saat mencoba mengirim ulang. Status menjadi Selesai setelah pembayaran disetujui.",
    ],
    layar: ["kirim-transfer", "rekening-belum-tersedia"],
    tujuan: { teks: "Lihat pesanan", ke: "/pesanan" },
  },
  {
    id: "deposit",
    judul: "Top-up dan bayar pesanan dengan Deposit",
    langkah: [
      "Buka Deposit dan periksa Saldo tersedia. Jika cabang mempunyai akses top-up, pilih Rekening tujuan, isi Nominal top-up sesuai transfer, lampirkan bukti, dan tekan Kirim top-up.",
      "Cek Riwayat top-up untuk melihat pengajuan yang sedang diperiksa, masuk saldo, atau ditolak. Saldo baru bisa dipakai setelah top-up terverifikasi. Jika ditolak, baca alasannya sebelum mengajukan ulang. Periksa semua potongan dan kredit pada Mutasi saldo.",
      "Saat mengirim pesanan dengan Deposit, periksa saldo terpakai dan Sisa yang ditransfer. Jika saldo cukup, Anda bisa mengirim tanpa bukti. Jika kurang, transfer selisih dan unggah bukti, atau top-up dulu.",
      "Jika pesanan masih menunggu pemeriksaan dan ada sisa tagihan, isi nominal pada Gunakan deposit di detail pesanan bila tombolnya tersedia. Admin Pusat tetap memeriksa pesanan sebelum statusnya menjadi Selesai.",
    ],
    layar: ["deposit", "kirim-deposit-cukup", "kirim-deposit-kurang", "pakai-deposit-pesanan"],
    tujuan: { teks: "Buka Deposit", ke: "/deposit" },
  },
  {
    id: "tempo",
    judul: "Kirim pesanan Tempo dan periksa tagihan",
    langkah: [
      "Pilih Tempo saat mengirim pesanan. Isi Deposit yang ingin dipakai jika Anda memilih membayar sebagian di awal. Biarkan kosong untuk menagihkan seluruhnya melalui Tempo. Periksa sisa yang masuk Tempo dan plafon bulan ini.",
      "Jika nominal melebihi plafon, sesuaikan pesanan, gunakan sebagian Deposit bila tersedia, atau pilih cara bayar lain yang diizinkan. Jika Tempo ditahan karena tunggakan, cek Tagihan sebelum mengirim lagi. Bukti yang cukup dan sedang diperiksa dapat menunda penahanan sementara.",
      "Setelah admin menyetujui dan masih ada sisa pembayaran, pesanan berstatus Disetujui, belum lunas. Saldo Deposit tersedia tidak otomatis dipotong saat persetujuan.",
      "Buka Tagihan untuk melihat sisa per periode, jatuh tempo, dan umur piutang. Unduh Surat Tagihan pada periode yang dokumennya sudah terbit. Invoice tiap pesanan bisa dibuka dari Pesanan.",
    ],
    layar: ["kirim-tempo", "tempo-ditahan", "tempo-belum-lunas", "tagihan"],
    tujuan: { teks: "Buka Tagihan", ke: "/tagihan" },
  },
  {
    id: "pelunasan",
    judul: "Bayar tagihan lewat Transfer, Deposit, atau gabungan",
    langkah: [
      "Transfer. Isi nominal yang ditransfer, pilih rekening tujuan, lampirkan JPG, PNG, atau PDF maksimal 10 MB, lalu pilih Kirim bukti pelunasan. Tunggu verifikasi admin.",
      "Deposit. Isi nominal hingga batas saldo tersedia dan sisa tagihan, lalu pilih Bayar dengan Deposit. Pembayaran tercatat langsung, termasuk untuk pelunasan sebagian. Jika saldo tersedia Rp0, pilih Transfer atau gunakan Deposit setelah saldo bertambah.",
      "Deposit + Transfer. Isi nominal dari Deposit dan nominal transfer, pilih rekening tujuan, unggah bukti, lalu pilih Ajukan pelunasan. Deposit yang dipilih dicadangkan selama bukti diperiksa.",
      "Sistem mengalokasikan pelunasan mulai dari invoice terlama. Sisa tagihan tetap tampil jika pembayaran baru menutup sebagian.",
    ],
    layar: ["bayar-transfer", "bayar-deposit", "bayar-gabungan", "saldo-deposit-kosong"],
    tujuan: { teks: "Buka Tagihan", ke: "/tagihan" },
  },
  {
    id: "hasil-bayar",
    judul: "Cek penolakan, kelebihan transfer, dan mutasi",
    langkah: [
      "Buka Riwayat pelunasan untuk melihat pembayaran yang menunggu verifikasi, terverifikasi, atau ditolak. Gunakan Lihat bukti untuk memeriksa berkas transfer yang sudah diunggah.",
      "Jika bukti ditolak, baca alasannya dan perbaiki sebelum mengajukan kembali. Bagian Deposit yang dicadangkan dikembalikan ke saldo tersedia jika bukti ditolak atau bagian tersebut tidak terpakai.",
      "Jika transfer melebihi seluruh sisa tagihan, kelebihannya dikreditkan ke Deposit setelah verifikasi Superadmin. Periksa hasil alokasi di Tagihan dan dana masuk di Mutasi saldo. Deposit tersebut dapat dipakai untuk pembayaran berikutnya.",
    ],
    layar: ["riwayat-pelunasan"],
    tujuan: { teks: "Lihat mutasi Deposit", ke: "/deposit" },
  },
  {
    id: "dokumen",
    judul: "Buka detail pesanan dan unduh invoice",
    langkah: [
      "Di Pesanan, gunakan filter status dan klik bagian mana pun pada baris untuk membuka detail. Tekan tautan nomor pesanan jika memakai keyboard. Periksa item, biaya, status pembayaran, dan bukti yang tersimpan.",
      "Setelah pesanan disetujui, buka bagian Invoice pada detailnya. Atau pilih tab Riwayat invoice di menu Pesanan dan gunakan filter tanggal untuk menemukan dokumen.",
      "Nomor invoice baru mengikuti format YYYY-MM-XXXX. Jika ada revisi, periksa versi dan totalnya. Tautan ke versi asli dan revisi yang sudah terbit tersedia di detail. Bila PDF masih bertanda Belum tersedia, periksa kembali setelah dokumen selesai dibuat.",
    ],
    layar: ["pesanan", "invoice", "invoice-detail"],
    tujuan: { teks: "Buka Pesanan", ke: "/pesanan" },
  },
  {
    id: "reporting",
    judul: "Filter laporan dan unduh Excel",
    langkah: [
      "Buka Reporting untuk melihat rincian item termasuk Serial Number. Pilih rentang tanggal dan, bila perlu, status pesanan. Cabang mengikuti akun yang sedang masuk.",
      "Pilih Terapkan filter dan periksa hasilnya. Jika kosong, sesuaikan tanggal atau status. Untuk menyimpan hasil, pilih Ekspor Excel lalu tunggu sampai Unduh Excel tersedia.",
    ],
    layar: ["reporting"],
    tujuan: { teks: "Buka Reporting", ke: "/reporting" },
  },
  {
    id: "akun",
    judul: "Atur ulang kata sandi dan kelola Profil",
    langkah: [
      "Jika lupa kata sandi, pilih Lupa password dari halaman Masuk. Masukkan email akun cabang dan minta tautan atur ulang. Periksa kotak masuk dan spam.",
      "Buka tautan sekali pakai dari email. Isi dan konfirmasi kata sandi baru, lalu masuk kembali. Jika tautan tidak berlaku, minta tautan baru. Sesi yang lama akan diakhiri setelah kata sandi berhasil diatur ulang.",
      "Jika masih bisa masuk, buka Profil untuk melihat informasi cabang dan metode bayar aktif. Untuk mengganti kata sandi, isi kata sandi saat ini, kata sandi baru, dan konfirmasi, lalu simpan. Gunakan Keluar ketika selesai di perangkat bersama.",
      "Untuk koreksi data cabang atau bantuan terkait transaksi, hubungi Pusat. Sertakan nomor pesanan, invoice, atau periode tagihan yang sesuai.",
    ],
    layar: ["lupa", "atur-ulang", "profil"],
    tujuan: { teks: "Buka Profil", ke: "/profil" },
  },
];

function GambarBerpenanda({ layar }: { layar: (typeof gambar)[keyof typeof gambar] }) {
  const src = `/tutorial/${layar.file}`;
  return (
    <details className={styles.capture}>
      <summary>{layar.judul}</summary>
      <figure className={styles.figure}>
        <div className={styles.frame}>
          <img src={src} alt={layar.judul} width={layar.lebar} height={layar.tinggi} loading="lazy" />
          {layar.penanda.map((p) => (
            <span
              key={p.nomor}
              className={styles.marker}
              style={{ left: `${p.x}%`, top: `${p.y}%`, width: `${p.w}%`, height: `${p.h}%` }}
              aria-hidden="true"
            >
              <span>{p.nomor}</span>
            </span>
          ))}
        </div>
        <figcaption>
          <ol className={styles.legend} role="list" aria-label="Penjelasan penanda">
            {layar.penanda.map((p) => (
              <li key={p.nomor}>
                <span className={styles.legendNumber}>{p.nomor}</span>
                <div>
                  <strong>{p.label}</strong>
                  <p>{p.penjelasan}</p>
                </div>
              </li>
            ))}
          </ol>
          <a className={styles.fullImage} href={src} target="_blank" rel="noopener noreferrer">Buka gambar asli di tab baru</a>
        </figcaption>
      </figure>
    </details>
  );
}

export function PanduanLengkap() {
  return (
    <div className={styles.guide}>
      <header className={styles.intro}>
        <h2>Panduan penggunaan Portal Cabang</h2>
        <p>Buka tangkapan layar untuk melihat letak tombol dan kolom. Cocokkan nomor pada gambar dengan penjelasan di bawahnya. Gambar memakai data simulasi. Pilihan pembayaran dan menu mengikuti izin cabang Anda.</p>
      </header>
      <nav className={styles.contents} aria-label="Daftar isi tutorial">
        {BAGIAN.map((bagian, i) => <a key={bagian.id} href={`#panduan-${bagian.id}`}><span aria-hidden="true">{i + 1}</span>{bagian.judul}</a>)}
      </nav>
      {BAGIAN.map((bagian, i) => (
        <section className={styles.section} id={`panduan-${bagian.id}`} key={bagian.id} aria-labelledby={`judul-${bagian.id}`}>
          <div className={styles.sectionHead}>
            <span className={styles.index} aria-hidden="true">{i + 1}</span>
            <h3 id={`judul-${bagian.id}`}>{bagian.judul}</h3>
          </div>
          <ol className={styles.steps}>{bagian.langkah.map((langkah) => <li key={langkah}>{langkah}</li>)}</ol>
          <div className={styles.gallery}>
            {bagian.layar.map((id) => <GambarBerpenanda key={id} layar={gambar[id]} />)}
          </div>
          {bagian.tujuan ? <Link className={styles.link} to={bagian.tujuan.ke}>{bagian.tujuan.teks}</Link> : null}
        </section>
      ))}
    </div>
  );
}
