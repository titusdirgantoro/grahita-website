import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useNavigate } from "@tanstack/react-router";

import { ApiClientError, api } from "@grahita/api-client";
import {
  Badge,
  Button,
  Card,
  CardHead,
  EmptyState,
  Field,
  Input,
  Modal,
  Notice,
  OrderItems,
  PageHead,
  ResultPagination,
  ResultRows,
  Segmented,
  Select,
  SkeletonList,
  Table,
  Textarea,
  type ResultGroup,
} from "@grahita/ui";

import { useApi } from "../useApi";
import { KartuPembayaranPesanan, type RingkasanDeposit } from "./deposit";
import { InvoicePesanan, RiwayatInvoice } from "./invoice";
import { BranchResults } from "./hasil";
import detail from "./order-detail.module.css";
import styles from "./pesanan.module.css";
import workspace from "./branch-workspace.module.css";

const rupiah = new Intl.NumberFormat("id-ID", {
  style: "currency",
  currency: "IDR",
  maximumFractionDigits: 0,
});

/** Status pesanan (Database.md §3). Tidak ada status Batal di sistem. */
export type StatusPesanan = "draft" | "submitted" | "approved_unpaid" | "done";

export interface ProdukKatalog {
  id: string;
  nama: string;
  jenis: string;
  deskripsi?: string;
  harga: number;
  harga_dasar?: number;
  p1?: string;
  pi_per_pcs?: number;
  express_per_pcs?: number;
  spv_per_pcs?: number;
  /** Hanya pada produk Sertifikat: biaya packaging per pesanan (PRD CP-KAT-04). */
  biaya_packaging?: number;
}

export interface BarisPesanan {
  line_no: number;
  result_id?: string;
  jenis: string;
  product_id?: string;
  nama: string;
  nama_instansi: string;
  keterangan?: string;
  qty: number;
  harga_satuan: number;
  harga_dasar?: number;
  pi_ratio?: string;
  pi_per_pcs?: number;
  express_per_pcs?: number;
  use_express?: boolean;
  service_level?: ServiceLevel;
  spv_per_pcs?: number;
  produksi?: number;
  pi?: number;
  express?: number;
  bea_spv?: number;
  subtotal: number;
  serial_number?: string;
}

export interface Pesanan {
  id: string;
  nomor?: string;
  status: StatusPesanan;
  verif_status?: string;
  alasan_review?: string;
  versi?: number;
  is_cnc: boolean;
  is_tempo?: boolean;
  tempo_due_date?: string;
  tempo_paid_amount?: number;
  is_sertifikat?: boolean;
  tanggal?: string;
  catatan?: string;
  total: number;
  jumlah_item: number;
  created_at: string;
  updated_at?: string;
  lines?: BarisPesanan[];
}

/**
 * BuktiTransfer adalah metadata satu bukti transfer (F1-13). Isi berkasnya
 * tidak pernah ada di sini: unduhan selalu lewat tautan berumur pendek dari
 * endpoint `.../download`.
 */
export interface BuktiTransfer {
  id: string;
  order_id: string;
  nama_file: string;
  mime_type: string;
  ukuran_byte: number;
  sha256: string;
  uploaded_by_kind: "branch" | "admin";
  uploaded_by_nama?: string;
  created_at: string;
}

interface RekeningPembayaran {
  id: string;
  bank: string;
  nama_pemilik: string;
  nomor: string;
  display_nomor: string;
}

/** TautanBukti adalah presigned URL berumur pendek untuk pratinjau/unduh. */
export interface TautanBukti {
  url: string;
  expires_in: number;
  nama_file: string;
  mime_type: string;
}

/** penandaUnggah menampilkan siapa yang mengunggah bukti (cabang atau admin). */
export function penandaUnggah(b: Pick<BuktiTransfer, "uploaded_by_kind" | "uploaded_by_nama">): string {
  if (b.uploaded_by_kind === "admin") {
    return b.uploaded_by_nama ? `Admin ${b.uploaded_by_nama}` : "Admin Pusat";
  }
  return "Cabang";
}

/** ukuranTampil menampilkan ukuran berkas secara ringkas. */
export function ukuranTampil(byte: number): string {
  if (byte >= 1024 * 1024) return `${(byte / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(byte / 1024))} KB`;
}

const FILTER_STATUS = [
  { value: "semua", label: "Semua" },
  { value: "draft", label: "Draft" },
  { value: "submitted", label: "Menunggu" },
  { value: "approved_unpaid", label: "Disetujui — belum lunas" },
  { value: "done", label: "Selesai" },
] as const;

/** labelStatus adalah teks chip status pesanan. */
function labelStatus(status: StatusPesanan, verif?: string): string {
  if (status === "draft") return "Draft";
  if (status === "done") return "Selesai";
  if (status === "approved_unpaid") return "Disetujui — belum lunas";
  return verif === "perlu_review" ? "Perlu review" : "Menunggu verifikasi";
}

function toneStatus(status: StatusPesanan, verif?: string): "draft" | "warning" | "success" | "danger" {
  if (status === "draft") return "draft";
  if (status === "done") return "success";
  if (status === "approved_unpaid") return "warning";
  return verif === "perlu_review" ? "danger" : "warning";
}

/** judulPesanan memakai nomor pesanan; draft belum punya nomor. */
export function judulPesanan(o: Pick<Pesanan, "nomor" | "status">): string {
  return o.nomor && o.nomor !== "" ? o.nomor : "Draft";
}

/** tanggalTampil memilih tanggal submit (bila ada) atau tanggal dibuat. */
function tanggalTampil(o: Pesanan): string {
  const sumber = o.tanggal ?? o.created_at;
  if (!sumber) return "—";
  const t = new Date(o.tanggal ? `${sumber}T00:00:00` : sumber);
  if (Number.isNaN(t.getTime())) return sumber;
  return t.toLocaleDateString("id-ID", { day: "2-digit", month: "short", year: "numeric" });
}

/** galatPesan menerjemahkan error API menjadi pesan yang bisa dibaca pengguna. */
function galatPesan(err: unknown): string {
  if (err instanceof ApiClientError) return err.message;
  return "Tidak bisa menyelesaikan permintaan. Coba lagi.";
}

// ---------------------------------------------------------------- daftar ----

/**
 * PesananPage — /pesanan: daftar pesanan cabang dengan filter status.
 *
 * Daftar datang dari GET /api/v1/orders yang dibatasi branch_id SESI, jadi
 * pesanan cabang lain tidak pernah tampil di sini (PRD CP-ORD-01).
 */
export function PesananPage({ status, tab, hasil, dari, sampai }: {
  status?: string; tab?: "invoice" | "hasil"; hasil?: string; dari?: string; sampai?: string;
}) {
  const navigate = useNavigate();
  const lihatHasil = Boolean(hasil) || tab === "hasil";
  const lihatInvoice = !lihatHasil && tab === "invoice";

  return (
    <>
      <PageHead
        title="Pesanan"
        sub={lihatInvoice ? "Cari invoice berdasarkan tanggal atau buka detail pesanannya." : undefined}
        actions={
          <Button className={workspace.control} variant="primary" icon="plus" onClick={() => void navigate({ to: "/pesanan/baru" })}>
            Buat pesanan
          </Button>
        }
      />
      <nav className={workspace.sectionNav} aria-label="Tampilan pesanan">
        <Link to="/pesanan" search={(sekarang) => ({ ...sekarang, tab: undefined, hasil: undefined })} aria-current={!lihatInvoice && !lihatHasil ? "page" : undefined}>
          Daftar pesanan
        </Link>
        <Link to="/pesanan" search={{ tab: "hasil" }} aria-current={lihatHasil ? "page" : undefined}>Hasil cabang</Link>
        <Link to="/pesanan" search={(sekarang) => ({ ...sekarang, tab: "invoice", hasil: undefined })} aria-current={lihatInvoice ? "page" : undefined}>
          Riwayat invoice
        </Link>
      </nav>
      {lihatHasil ? <BranchResults key={hasil ?? ""} initialId={hasil} />
        : lihatInvoice ? <RiwayatInvoice key={`${dari ?? ""}/${sampai ?? ""}`} dari={dari} sampai={sampai} /> : <DaftarPesanan status={status} />}
    </>
  );
}

function DaftarPesanan({ status }: { status?: string }) {
  const navigate = useNavigate();
  const filter = FILTER_STATUS.find((opsi) => opsi.value === status)?.value ?? "semua";
  const path = filter === "semua" ? "/orders" : `/orders?status=${filter}`;
  const { data, memuat, galat } = useApi<Pesanan[]>(path);

  return (
      <Card as="section" className={workspace.panel}>
        <CardHead
          title="Daftar pesanan"
          tools={!memuat && !galat && data ? <span className={workspace.footnote}>{data.length} pesanan</span> : undefined}
        />
        <div className={workspace.filterStrip}>
            <Segmented
              className={workspace.statusFilter}
              label="Status pesanan"
              options={FILTER_STATUS}
              value={filter}
              onChange={(v) => {
                void navigate({
                  to: "/pesanan",
                  search: (sekarang) => ({ ...sekarang, status: v === "semua" ? undefined : v }),
                });
              }}
            />
        </div>
        {memuat ? (
          <SkeletonList rows={3} />
        ) : galat ? (
          <Notice tone="danger">{galat}</Notice>
        ) : !data?.length ? (
          <EmptyState icon="receipt">{filter === "draft"
            ? "Tidak ada draft. Pesanan yang disimpan tanpa dikirim muncul di sini."
            : "Belum ada pesanan di status ini."}</EmptyState>
        ) : (
        <Table stack="narrow" caption="Daftar pesanan cabang" className={workspace.table}>
          <thead>
            <tr>
              <th scope="col">Nomor pesanan</th>
              <th scope="col">Tanggal</th>
              <th scope="col" className="num">
                Item
              </th>
              <th scope="col" className="num">
                Total
              </th>
              <th scope="col">Status</th>
            </tr>
          </thead>
          <tbody>
            {data.map((o) => (
                <tr key={o.id} className={workspace.linkRow}>
                  <td>
                    <div className={workspace.identity}>
                    <Link to="/pesanan/$id" params={{ id: o.id }} className={`${workspace.textLink} ${workspace.rowLink}`}>
                      {judulPesanan(o)}
                    </Link>
                    {o.is_cnc ? <Badge tone="cnc">Deposit</Badge> : null}
                    {o.is_tempo ? <Badge tone="info">Tempo</Badge> : null}
                    </div>
                  </td>
                  <td className={styles.muted}>
                    {o.status === "draft" ? `Dibuat ${tanggalTampil(o)}` : tanggalTampil(o)}
                  </td>
                  <td className="num">
                    {o.jumlah_item}
                  </td>
                  <td className="num">
                    <b>{rupiah.format(o.total)}</b>
                  </td>
                  <td>
                    <Badge tone={toneStatus(o.status, o.verif_status)}>
                      {labelStatus(o.status, o.verif_status)}
                    </Badge>
                  </td>
                </tr>
              ))}
          </tbody>
        </Table>
        )}
      </Card>
  );
}

// --------------------------------------------------------------- detail ----

/**
 * PesananDetailPage — /pesanan/{id}: header, baris pesanan, total, dan aksi
 * draft (ubah / hapus). Pesanan cabang lain dijawab 404 oleh API.
 */
export function PesananDetailPage({ id }: { id: string }) {
  const navigate = useNavigate();
  const { data, memuat, galat, muatUlang } = useApi<Pesanan>(`/orders/${id}`);
  const cabang = useApi<{ nama: string }>("/me/branch");
  const [konfirmasi, setKonfirmasi] = useState(false);
  const [hapusGalat, setHapusGalat] = useState<string | null>(null);
  const [menghapus, setMenghapus] = useState(false);
  const [kirim, setKirim] = useState(false);
  const [pesanKirim, setPesanKirim] = useState<string | null>(null);

  async function hapusDraft() {
    setMenghapus(true);
    setHapusGalat(null);
    try {
      await api.delete(`/orders/${id}`);
      await navigate({ to: "/pesanan" });
    } catch (err) {
      setHapusGalat(galatPesan(err));
      setMenghapus(false);
      setKonfirmasi(false);
      muatUlang();
    }
  }

  if (memuat) {
    return (
      <>
        <PageHead title="Detail pesanan" />
        <Card>
          <SkeletonList rows={4} />
        </Card>
      </>
    );
  }
  if (galat || !data) {
    return (
      <>
        <PageHead title="Detail pesanan" />
        <Card>
          <Notice tone="danger">{galat ?? "Pesanan tidak ditemukan."}</Notice>
          <div className={styles.tools}>
            <Button variant="secondary" icon="arrow-left" onClick={() => void navigate({ to: "/pesanan" })}>
              Kembali ke pesanan
            </Button>
          </div>
        </Card>
      </>
    );
  }

  const draft = data.status === "draft";
  const cabangNama = cabang.data?.nama;

  return (
    <>
      <nav aria-label="Lokasi halaman" className={detail.breadcrumb}>
        <Link to="/pesanan" className={styles.back}>
          <i className="ph ph-arrow-left" aria-hidden="true" /> Pesanan
        </Link>
      </nav>
      <PageHead
        title={judulPesanan(data)}
        sub={cabangNama}
        actions={
          draft ? (
            <div className={styles.tools}>
              <Button variant="secondary" icon="trash" onClick={() => setKonfirmasi(true)}>
                Hapus draft
              </Button>
              <Button
                variant="secondary"
                icon="pencil-simple"
                onClick={() => void navigate({ to: "/pesanan/$id/ubah", params: { id: data.id } })}
              >
                Ubah
              </Button>
              <Button variant="primary" icon="paper-plane-tilt" onClick={() => setKirim(true)}>
                Kirim pesanan
              </Button>
            </div>
          ) : undefined
        }
      />

      <div className={detail.page}>
        <section className={detail.summary} aria-label="Ringkasan pesanan">
          <div className={styles.tools}>
            <Badge tone={toneStatus(data.status, data.verif_status)}>
              {labelStatus(data.status, data.verif_status)}
            </Badge>
            {data.is_cnc ? <Badge tone="cnc">Deposit</Badge> : null}
            {data.is_tempo ? <Badge tone="info">Tempo</Badge> : null}
            {data.versi ? <Badge tone="rev">Revisi {data.versi}</Badge> : null}
            {data.is_sertifikat ? <Badge tone="info">Sertifikat</Badge> : null}
          </div>
          <dl className={detail.metrics}>
            <div><dt>Total pesanan</dt><dd className={detail.total}>{rupiah.format(data.total)}</dd></div>
            <div><dt>{draft ? "Dibuat" : "Tanggal pesanan"}</dt><dd>{tanggalTampil(data)}</dd></div>
            <div><dt>Jumlah unit</dt><dd>{data.jumlah_item} pcs</dd></div>
          </dl>
          <p className={detail.statusNote}>{draft
            ? "Nomor pesanan dibuat saat draft dikirim."
            : "Pesanan sudah dikirim. Hubungi admin Pusat jika perlu koreksi."}</p>
        </section>
        {hapusGalat ? <Notice tone="danger">{hapusGalat}</Notice> : null}
        {pesanKirim ? <Notice tone="success">{pesanKirim}</Notice> : null}
        {data.verif_status === "perlu_review" && data.alasan_review ? (
          <Notice tone="warning">
            Alasan perlu review: {({
              kurang_bayar: "Pembayaran kurang",
              lebih_bayar: "Pembayaran lebih",
              tidak_terbaca: "Bukti pembayaran tidak terbaca",
              rekening_beda: "Rekening tujuan berbeda",
              lainnya: "Alasan lain. Hubungi admin Pusat untuk rinciannya.",
            } as Record<string, string>)[data.alasan_review] ?? "Hubungi admin Pusat untuk rinciannya."}
          </Notice>
        ) : null}
        {!draft ? (
          <nav aria-label="Bagian detail pesanan" className={detail.shortcuts}>
            <a href="#item-pesanan">Item pesanan</a>
            <a href="#pembayaran-pesanan">Pembayaran</a>
            <a href="#invoice">Invoice</a>
          </nav>
        ) : null}
        <div className={!draft ? detail.columns : undefined}>
          <div className={detail.stack} id="item-pesanan" tabIndex={-1}>
            <OrderItems lines={data.lines ?? []} />
            {data.catatan ? <Card as="section">
              <CardHead title="Catatan pesanan" />
              <p className={detail.note}>{data.catatan}</p>
            </Card> : null}
          </div>
          {!draft ? (
            <div className={detail.stack} id="pembayaran-pesanan" tabIndex={-1}>
              {data.is_tempo ? (
                <Card>
                  <CardHead title="Pembayaran Tempo" />
                  {data.status === "submitted" ? (
                    <Notice tone="info">Pesanan menunggu persetujuan admin. Setelah disetujui, invoice dan tagihan tersedia untuk pelunasan.</Notice>
                  ) : (
                    <>
                      <Notice tone={data.status === "done" ? "success" : "info"}>
                        {data.status === "done" ? "Tagihan pesanan ini sudah lunas." : "Pelunasan pesanan ini dicatat melalui menu Tagihan."}
                      </Notice>
                      <dl className={styles.metaGrid}>
                        <div><dt>Total pesanan</dt><dd>{rupiah.format(data.total)}</dd></div>
                        <div><dt>Terbayar</dt><dd>{rupiah.format(data.tempo_paid_amount ?? 0)}</dd></div>
                        <div><dt>Sisa</dt><dd>{rupiah.format(Math.max(0, data.total - (data.tempo_paid_amount ?? 0)))}</dd></div>
                        <div><dt>Jatuh tempo</dt><dd>{data.tempo_due_date ?? "—"}</dd></div>
                      </dl>
                    </>
                  )}
                  <Link to="/tagihan" className={styles.tagihanLink}>Lihat Tagihan</Link>
                </Card>
              ) : (
                <>
                  <KartuPembayaranPesanan id={data.id} />
                  <KartuRekeningPembayaran />
                  <KartuBukti id={data.id} bolehUnggah={data.status === "submitted"} />
                </>
              )}
              <InvoicePesanan key={data.id} id={data.id} nomor={data.nomor} tanggal={data.tanggal}
                total={data.total} versi={data.versi ?? 0} siap={data.status === "done" || data.status === "approved_unpaid"} />
            </div>
          ) : null}
        </div>
      </div>

      <Modal
        open={konfirmasi}
        onClose={() => setKonfirmasi(false)}
        title="Hapus draft ini?"
        footer={
          <>
            <Button variant="secondary" onClick={() => setKonfirmasi(false)} disabled={menghapus}>
              Batal
            </Button>
            <Button variant="primary" onClick={() => void hapusDraft()} disabled={menghapus}>
              {menghapus ? "Menghapus…" : "Hapus draft"}
            </Button>
          </>
        }
      >
        <p className="muted small">
          Draft yang dihapus hilang permanen. Pesanan yang sudah dikirim tidak bisa dihapus dari portal
          cabang.
        </p>
      </Modal>

      <ModalKirim
        open={kirim}
        onClose={() => setKirim(false)}
        pesanan={data}
        onSukses={() => {
          setKirim(false);
          setPesanKirim(
            "Pesanan sudah dikirim. Nomor pesanan sudah terbit dan pesanan terkunci.",
          );
          muatUlang();
        }}
      />
    </>
  );
}

// -------------------------------------------------------------- kirim ------

/** CabangRingkas adalah bagian data cabang yang dipakai modal kirim. */
interface CabangRingkas {
  is_cnc: boolean;
  is_tempo?: boolean;
  allow_transfer?: boolean;
}

const EVENT_REKENING_TIDAK_SEGAR = "grahita:rekening-tidak-segar";

function tandaiRekeningTidakSegar() {
  window.dispatchEvent(new Event(EVENT_REKENING_TIDAK_SEGAR));
}

function KartuRekeningPembayaran() {
  const { data, memuat, galat, muatUlang } = useApi<RekeningPembayaran[]>("/bank-accounts");
  const rekening = data ?? [];
  useEffect(() => {
    const muatTerbaru = () => muatUlang();
    window.addEventListener(EVENT_REKENING_TIDAK_SEGAR, muatTerbaru);
    return () => window.removeEventListener(EVENT_REKENING_TIDAK_SEGAR, muatTerbaru);
  }, [muatUlang]);
  return (
    <Card>
      <CardHead title="Rekening tujuan pembayaran" />
      {memuat ? <SkeletonList rows={2} /> : null}
      {galat ? <Notice tone="danger">{galat}</Notice> : null}
      {!memuat && !galat && rekening.length === 0 ? (
        <Notice tone="danger">
          Rekening tujuan untuk cabang ini belum ditetapkan. Jangan melakukan transfer; hubungi admin.
        </Notice>
      ) : null}
      {!memuat && !galat && rekening.length > 0 ? (
        <ul>
          {rekening.map((r) => (
            <li key={r.id}>
              <b>{r.bank}</b> · <span className="tabular">{r.nomor}</span> · {r.nama_pemilik}
            </li>
          ))}
        </ul>
      ) : null}
    </Card>
  );
}

/**
 * ModalKirim mengirim draft menjadi pesanan resmi (F1-14): satu permintaan
 * multipart berisi berkas bukti transfer dan, untuk cabang Deposit, versi
 * saldo deposit yang sedang ditampilkan.
 *
 * Cabang Deposit membayar dari saldo deposit (keputusan 2026-10-18): server
 * memotong saldo sebanyak mungkin (maksimal total pesanan) di dalam transaksi
 * submit, dan sisanya wajib ditransfer dengan bukti. Angka di modal ini hanya
 * pratinjau; yang mengikat tetap server — bila saldo berubah sejak ditampilkan,
 * API menjawab 409 DEPOSIT_CHANGED dan modal memuat ulang saldo. Cabang
 * non-Deposit wajib minimal satu bukti seperti sebelumnya.
 */
function ModalKirim({
  open,
  onClose,
  pesanan,
  onSukses,
}: {
  open: boolean;
  onClose: () => void;
  pesanan: Pesanan;
  onSukses: () => void;
}) {
  const { data: cabang, memuat: memuatCabang, galat: galatCabang } = useApi<CabangRingkas>("/me/branch", open);
  const allowDeposit = cabang?.is_cnc === true;
  const allowTempo = cabang?.is_tempo === true;
  const allowTransfer = cabang?.allow_transfer ?? (!allowDeposit && !allowTempo);
  const [paymentMode, setPaymentMode] = useState<"transfer" | "deposit" | "tempo" | "">("");
  const choices = ([allowTransfer && "transfer", allowDeposit && "deposit", allowTempo && "tempo"]
    .filter(Boolean)) as Array<"transfer" | "deposit" | "tempo">;
  const selectedMode = paymentMode && choices.includes(paymentMode)
    ? paymentMode
    : choices.length === 1 ? choices[0] : "";
  useEffect(() => {
    if (!open) { setPaymentMode(""); return; }
    if (!cabang) return;
    setPaymentMode((current) => current && choices.includes(current) ? current : choices.length === 1 ? choices[0] : "");
  }, [open, cabang, allowTransfer, allowDeposit, allowTempo]);
  const cnc = selectedMode === "deposit";
  const tempo = selectedMode === "tempo";
  const tempoInfo = useApi<{ hold_active: boolean; overdue: number; monthly_limit?: number; monthly_used?: number }>("/tempo/overview", open && allowTempo);
  const saldo = useApi<RingkasanDeposit>("/deposit", open && (cnc || tempo));
  const [depositTempo, setDepositTempo] = useState("");
  useEffect(() => { if (!open) setDepositTempo(""); }, [open]);
  const { data: rekening, memuat: memuatRekening, galat: galatRekening, muatUlang: muatRekening } = useApi<RekeningPembayaran[]>("/bank-accounts", open);
  const [berkas, setBerkas] = useState<File[]>([]);
  const [buktiTersimpan, setBuktiTersimpan] = useState<BuktiTransfer[] | null>(null);
  const [memuatBukti, setMemuatBukti] = useState(false);
  const [galatBukti, setGalatBukti] = useState<string | null>(null);
  const [versiBerkas, setVersiBerkas] = useState(0);

  useEffect(() => {
    if (!open) return;
    let aktif = true;
    setBuktiTersimpan(null);
    setBerkas([]);
    setVersiBerkas((v) => v + 1);
    setMemuatBukti(true);
    setGalatBukti(null);
    api.get<BuktiTransfer[]>(`/orders/${pesanan.id}/proofs`)
      .then((hasil) => { if (aktif) setBuktiTersimpan(hasil); })
      .catch(() => { if (aktif) setGalatBukti("Bukti tersimpan belum dapat diperiksa. Coba muat ulang sebelum mengirim."); })
      .finally(() => { if (aktif) setMemuatBukti(false); });
    return () => { aktif = false; };
  }, [open, pesanan.id]);

  async function periksaBuktiTersimpan() {
    setMemuatBukti(true);
    setGalatBukti(null);
    try {
      const hasil = await api.get<BuktiTransfer[]>(`/orders/${pesanan.id}/proofs`);
      setBuktiTersimpan(hasil);
      // Upload may have committed before submit failed. Only remove an exact
      // content match; keep any files that were not saved so they can be retried.
      const belumTersimpan = await Promise.all(berkas.map(async (file) => {
        try {
          const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
          const hash = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
          return hasil.some((b) => b.sha256.toLowerCase() === hash) ? null : file;
        } catch { return file; }
      }));
      setBerkas(belumTersimpan.filter((file): file is File => file !== null));
      setVersiBerkas((v) => v + 1);
    } catch {
      setGalatBukti("Bukti tersimpan belum dapat diperiksa. Muat ulang bukti sebelum mencoba lagi.");
    } finally { setMemuatBukti(false); }
  }

  const [galat, setGalat] = useState<string | null>(null);
  const [mengirim, setMengirim] = useState(false);

  const potong = cnc && saldo.data ? Math.max(0, Math.min(saldo.data.available_balance, pesanan.total)) : 0;
  const sisa = Math.max(0, pesanan.total - potong);
  const nominalTempo = tempo ? Number(depositTempo || 0) : 0;
  const maksimumDepositTempo = Math.min(saldo.data?.available_balance ?? 0, pesanan.total);
  const sisaTempo = pesanan.total - nominalTempo;
  const plafon = tempoInfo.data?.monthly_limit ?? 0;
  const sisaPlafon = Math.max(0, plafon - (tempoInfo.data?.monthly_used ?? 0));
  const depositTempoValid = Number.isSafeInteger(nominalTempo) && nominalTempo >= 0 && nominalTempo <= maksimumDepositTempo &&
    (nominalTempo === 0 || (!saldo.memuat && !saldo.galat && saldo.data !== null));
  const plafonCukup = plafon === 0 || sisaTempo <= sisaPlafon;
  const wajibBukti = selectedMode === "transfer" || (cnc && sisa > 0);
  const transferTersedia = !memuatRekening && !galatRekening && (rekening?.length ?? 0) > 0;
  const tempoSiap = !tempo || (tempoInfo.data !== null && !tempoInfo.memuat && !tempoInfo.galat && !tempoInfo.data.hold_active && depositTempoValid && plafonCukup);
  const siap = cabang !== null && selectedMode !== "" && (!cnc || saldo.data !== null) && tempoSiap
    && (!wajibBukti || (!memuatBukti && !galatBukti && buktiTersimpan !== null));

  function tutup() {
    if (mengirim) return;
    setGalat(null);
    onClose();
  }

  async function kirim() {
    if (!siap) return;
    if (wajibBukti && berkas.length === 0 && !buktiTersimpan?.length) {
      setGalat(
        cnc
          ? "Saldo deposit belum menutup seluruh pesanan. Unggah bukti transfer untuk sisanya (JPG, PNG, atau PDF)."
          : "Pesanan wajib disertai minimal satu bukti transfer (JPG, PNG, atau PDF).",
      );
      return;
    }
    setMengirim(true);
    setGalat(null);
    try {
      const form = new FormData();
      form.append("payment_mode", selectedMode);
      if (wajibBukti) for (const f of berkas) form.append("file", f);
      if ((cnc || (tempo && nominalTempo > 0)) && saldo.data) form.append("expected_journal_version", String(saldo.data.journal_version));
      if (tempo && nominalTempo > 0) form.append("tempo_deposit_amount", String(nominalTempo));
      await api.postForm<Pesanan>(`/orders/${pesanan.id}/submit`, form);
      setBerkas([]);
      onSukses();
    } catch (err) {
      setGalat(galatPesan(err));
      await periksaBuktiTersimpan();
      if (err instanceof ApiClientError && err.code === "DEPOSIT_CHANGED") saldo.muatUlang();
      if (err instanceof ApiClientError && err.code === "TEMPO_MONTHLY_LIMIT") tempoInfo.muatUlang();
      if (err instanceof ApiClientError && err.code === "BRANCH_BANK_ACCOUNT_UNAVAILABLE") {
        tandaiRekeningTidakSegar();
        muatRekening();
      }
    } finally {
      setMengirim(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={tutup}
      title="Kirim pesanan"
      footer={
        <>
          <Button variant="secondary" onClick={tutup} disabled={mengirim}>
            Batal
          </Button>
          <Button
            variant="primary"
            icon="paper-plane-tilt"
            onClick={() => void kirim()}
            disabled={mengirim || !siap || (wajibBukti && !transferTersedia)}
          >
            {mengirim ? "Mengirim…" : "Kirim pesanan"}
          </Button>
        </>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void kirim();
        }}
        data-testid="form-kirim"
        className={styles.stack}
      >
        <Notice tone="info">
          Setelah dikirim, nomor pesanan dibuat, harga dikunci sesuai daftar harga
          cabang saat ini, dan pesanan tidak dapat diubah atau dihapus lagi dari portal cabang.
        </Notice>
        {cabang ? <fieldset className={styles.paymentOptions}>
          <legend>Cara pembayaran pesanan</legend>
          <p className="muted small">Pilih satu skema untuk pesanan ini. Pilihan tersimpan setelah pesanan dikirim.</p>
          {([
            ["transfer", "Transfer", "Unggah bukti transfer saat mengirim pesanan.", allowTransfer],
            ["deposit", "Deposit", "Saldo deposit digunakan lebih dulu; sisanya bisa ditransfer.", allowDeposit],
            ["tempo", "Tempo", tempoInfo.data?.hold_active ? "Ditahan karena ada tagihan lewat jatuh tempo. Lunasi di menu Tagihan untuk memakai Tempo lagi." : "Bayar melalui Tagihan setelah pesanan disetujui admin.", allowTempo],
          ] as const).filter(([, , , allowed]) => allowed).map(([mode, title, hint]) => (
            <label key={mode} className={`${styles.paymentOption} ${selectedMode === mode ? styles.paymentOptionSelected : ""}`}>
              <input type="radio" name="payment_mode" value={mode} checked={selectedMode === mode}
                disabled={mode === "tempo" && (tempoInfo.data?.hold_active || Boolean(tempoInfo.galat))}
                onChange={() => { setPaymentMode(mode); setBerkas([]); setGalat(null); }} />
              <span><b>{title}</b><small>{hint}</small></span>
            </label>
          ))}
        </fieldset> : null}
        {allowTempo && tempoInfo.galat ? <Notice tone="danger">Status tagihan belum dapat dimuat. Coba tutup dan buka ulang dialog sebelum memilih Tempo.</Notice> : null}
        {tempo ? <div className={styles.rincianBayar}>
          {saldo.data && saldo.data.available_balance > 0 ? <Field label="Deposit yang ingin dipakai (Rp)" htmlFor="kirim-tempo-deposit"
            hint={`Saldo tersedia ${rupiah.format(saldo.data.available_balance)}. Kosongkan jika tidak memakai Deposit.`}
            error={depositTempoValid ? undefined : "Nominal harus bulat dan sesuai saldo serta total pesanan."}>
            <Input id="kirim-tempo-deposit" type="number" min={0} step={1} max={maksimumDepositTempo}
              value={depositTempo} onChange={(e) => setDepositTempo(e.target.value)} />
          </Field> : null}
          <div className={styles.rincianBaris}><span>Sisa yang masuk Tempo</span><strong>{rupiah.format(Math.max(0, sisaTempo))}</strong></div>
          {plafon > 0 ? <div className={styles.rincianBaris}><span>Sisa plafon bulan ini</span><strong>{rupiah.format(sisaPlafon)}</strong></div> : null}
          {!plafonCukup ? <Notice tone="warning">Nominal Tempo melebihi sisa plafon bulan ini.</Notice> : null}
          <p className="muted small">Setelah disetujui, sisa pembayaran tampil di menu Tagihan.</p>
        </div> : null}
        {galat ? <Notice tone="danger">{galat}</Notice> : null}
        {galatCabang || saldo.galat ? <Notice tone="danger">{galatCabang ?? saldo.galat}</Notice> : null}
        {memuatCabang || saldo.memuat ? <SkeletonList rows={2} /> : null}

        {cnc && saldo.data ? (
          <div className={styles.rincianBayar} data-testid="rincian-bayar">
            <b>Pembayaran dari deposit (Deposit)</b>
            <div className={styles.rincianBaris}>
              <span>Total pesanan</span>
              <span className="tabular">{rupiah.format(pesanan.total)}</span>
            </div>
            <div className={styles.rincianBaris}>
              <span>
                Dibayar dari saldo deposit
                <span className={`${styles.rincianCatatan} muted small`}>
                  {`Saldo tersedia ${rupiah.format(saldo.data.available_balance)}`}
                </span>
              </span>
              <span className="tabular">{`− ${rupiah.format(potong)}`}</span>
            </div>
            <div className={`${styles.rincianBaris} ${styles.rincianSisa}`}>
              <span>Sisa yang ditransfer</span>
              <span className="tabular" data-testid="sisa-transfer">
                {rupiah.format(sisa)}
              </span>
            </div>
          </div>
        ) : null}
        {cnc && saldo.data && sisa === 0 ? (
          <Notice tone="success">
            Saldo deposit mencukupi. Pesanan dibayar penuh dari deposit, jadi bukti transfer tidak diperlukan.
            Admin Pusat tetap memverifikasi pesanan sebelum selesai.
          </Notice>
        ) : null}
        {cnc && saldo.data && sisa > 0 ? (
          <Notice tone="warning">
            {`Saldo deposit kurang ${rupiah.format(sisa)}. Transfer sisanya ke rekening cabang lalu unggah buktinya, atau top-up deposit lebih dulu di menu Deposit.`}
          </Notice>
        ) : null}

        {siap && wajibBukti && !transferTersedia ? (
          <Notice tone="danger">
            {galatRekening
              ? "Rekening tujuan terbaru tidak dapat dimuat. Transfer diblokir; coba lagi atau hubungi admin."
              : memuatRekening
                ? "Rekening tujuan sedang diperiksa. Transfer diblokir sampai data terbaru tersedia."
                : "Rekening tujuan untuk cabang ini belum ditetapkan. Jangan melakukan transfer; hubungi admin."}
          </Notice>
        ) : null}

        {wajibBukti && memuatBukti ? <p role="status">Memeriksa bukti tersimpan…</p> : null}
        {wajibBukti && galatBukti ? <Notice tone="danger">{galatBukti}
          <Button variant="secondary" onClick={() => void periksaBuktiTersimpan()} disabled={memuatBukti}>Muat ulang bukti</Button>
        </Notice> : null}
        {wajibBukti && Boolean(buktiTersimpan?.length) ? <Notice tone="info">
          Bukti berikut sudah tersimpan dan akan dipakai saat mengirim. Tidak perlu mengunggah ulang.
          <ul>{buktiTersimpan?.map((b) => <li key={b.id}>{b.nama_file}</li>)}</ul>
        </Notice> : null}
        {wajibBukti && berkas.length > 0 ? <div>
          <p className="muted small">Berkas baru: {berkas.map((f) => f.name).join(", ")}</p>
          <Button variant="secondary" disabled={mengirim} onClick={() => { setBerkas([]); setVersiBerkas((v) => v + 1); }}>Batalkan pilihan berkas baru</Button>
        </div> : null}
        {siap && wajibBukti ? (
          <Field
            label={buktiTersimpan?.length ? "Tambah bukti lain (opsional)" : cnc ? "Bukti transfer sisa pembayaran (JPG/PNG/PDF)" : "Bukti transfer (JPG/PNG/PDF, minimal satu berkas)"}
            htmlFor="berkas-kirim"
            hint="Boleh beberapa berkas bila pembayaran dicicil."
          >
            <Input
              key={versiBerkas}
              id="berkas-kirim"
              type="file"
              multiple
              accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf"
              onChange={(e) => setBerkas(Array.from(e.target.files ?? []))}
            />
          </Field>
        ) : null}
      </form>
    </Modal>
  );
}

// -------------------------------------------------------------- bukti ------

/**
 * KartuBukti menampilkan bukti transfer pesanan beserta pengunggahnya dan
 * memberi pratinjau/zoom lewat tautan unduh berumur pendek (F1-13).
 *
 * Berkas hanya boleh ditambah oleh cabang pada pesanan yang sudah dikirim
 * (pembayaran cicilan/Deposit, PRD CP-ORD-07). Validasi ukuran/jumlah yang
 * mengikat tetap di server: batas `max_file`/`max_mb` dibaca dari setelan
 * server, dan UI hanya menampilkan pesan kesalahan yang dikembalikan API
 * (tidak ada angka batas yang ditulis ulang di klien).
 */
function KartuBukti({ id, bolehUnggah }: { id: string; bolehUnggah: boolean }) {
  const { data, memuat, galat, muatUlang } = useApi<BuktiTransfer[]>(`/orders/${id}/proofs`);
  const { data: rekening, memuat: memuatRekening, galat: galatRekening, muatUlang: muatRekening } = useApi<RekeningPembayaran[]>("/bank-accounts", bolehUnggah);
  const [pratinjau, setPratinjau] = useState<TautanBukti | null>(null);
  const [zoom, setZoom] = useState(false);
  const [galatLihat, setGalatLihat] = useState<string | null>(null);
  const [berkas, setBerkas] = useState<File[]>([]);
  const [galatUnggah, setGalatUnggah] = useState<string | null>(null);
  const [mengunggah, setMengunggah] = useState(false);

  const daftar = data ?? [];

  async function lihat(b: BuktiTransfer) {
    setGalatLihat(null);
    try {
      const tautan = await api.get<TautanBukti>(`/orders/${id}/proofs/${b.id}/download`);
      setZoom(false);
      setPratinjau(tautan);
    } catch (err) {
      setGalatLihat(galatPesan(err));
    }
  }

  async function unggah(e: FormEvent) {
    e.preventDefault();
    if (berkas.length === 0) {
      setGalatUnggah("Pilih minimal satu berkas bukti (JPG, PNG, atau PDF).");
      return;
    }
    setMengunggah(true);
    setGalatUnggah(null);
    try {
      const form = new FormData();
      for (const f of berkas) form.append("file", f);
      await api.postForm<BuktiTransfer[]>(`/orders/${id}/proofs`, form);
      setBerkas([]);
      muatUlang();
    } catch (err) {
      setGalatUnggah(galatPesan(err));
      if (err instanceof ApiClientError && err.code === "BRANCH_BANK_ACCOUNT_UNAVAILABLE") {
        tandaiRekeningTidakSegar();
        muatRekening();
      }
    } finally {
      setMengunggah(false);
    }
  }

  return (
    <Card>
      <CardHead title="Bukti transfer" />
      {memuat ? <SkeletonList rows={2} /> : null}
      {galat ? <Notice tone="danger">{galat}</Notice> : null}
      {galatLihat ? <Notice tone="danger">{galatLihat}</Notice> : null}
      {!memuat && !galat && daftar.length === 0 ? (
        <p className="muted small" data-testid="bukti-kosong">
          Belum ada bukti transfer pada pesanan ini.
        </p>
      ) : null}
      {daftar.length > 0 ? (
        <Table stack="narrow" caption="Bukti transfer">
          <thead>
            <tr>
              <th scope="col">Berkas</th>
              <th scope="col">Pengunggah</th>
              <th scope="col" className="num">
                Ukuran
              </th>
              <th scope="col">Aksi</th>
            </tr>
          </thead>
          <tbody>
            {daftar.map((b) => (
              <tr key={b.id} data-testid="baris-bukti">
                <td>{b.nama_file}</td>
                <td className={styles.muted}>{penandaUnggah(b)}</td>
                <td className="num">{ukuranTampil(b.ukuran_byte)}</td>
                <td>
                  <Button variant="ghost" icon="magnifying-glass-plus" onClick={() => void lihat(b)}>
                    Lihat
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </Table>
      ) : null}

      {bolehUnggah ? (
        <form className={styles.unggahBukti} onSubmit={(e) => void unggah(e)}>
          {memuatRekening || galatRekening || (rekening?.length ?? 0) === 0 ? (
            <Notice tone="danger">
              {galatRekening
                ? "Unggah bukti diblokir karena rekening tujuan terbaru tidak dapat dimuat. Coba lagi atau hubungi admin."
                : memuatRekening
                  ? "Unggah bukti diblokir sampai rekening tujuan terbaru selesai diperiksa."
                  : "Unggah bukti diblokir karena rekening tujuan cabang belum ditetapkan. Hubungi admin."}
            </Notice>
          ) : null}
          <Field
            label="Tambah bukti (JPG/PNG/PDF, boleh beberapa)"
            htmlFor="berkas-bukti"
            error={galatUnggah}
          >
            <Input
              id="berkas-bukti"
              type="file"
              multiple
              accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf"
              onChange={(e) => setBerkas(Array.from(e.target.files ?? []))}
            />
          </Field>
          <Button
            variant="primary"
            type="submit"
            icon="upload-simple"
            disabled={mengunggah || memuatRekening || Boolean(galatRekening) || (rekening?.length ?? 0) === 0}
          >
            {mengunggah ? "Mengunggah…" : "Unggah bukti"}
          </Button>
        </form>
      ) : null}

      <Modal
        open={pratinjau !== null}
        onClose={() => setPratinjau(null)}
        title={pratinjau?.nama_file ?? "Bukti transfer"}
        footer={
          <>
            <Button variant="secondary" onClick={() => setPratinjau(null)}>
              Tutup
            </Button>
            {pratinjau ? (
              <a className="btn btn-primary" href={pratinjau.url} target="_blank" rel="noreferrer">
                Unduh
              </a>
            ) : null}
          </>
        }
      >
        {pratinjau && pratinjau.mime_type === "application/pdf" ? (
          <p className="muted small">
            Berkas PDF dibuka di tab baru lewat tautan unduh berumur pendek (
            {Math.round(pratinjau.expires_in / 60)} menit).
          </p>
        ) : null}
        {pratinjau && pratinjau.mime_type !== "application/pdf" ? (
          <img
            src={pratinjau.url}
            alt={pratinjau.nama_file}
            className={zoom ? styles.buktiZoom : styles.buktiPratinjau}
            onClick={() => setZoom((z) => !z)}
            data-testid="pratinjau-bukti"
          />
        ) : null}
      </Modal>
    </Card>
  );
}

// --------------------------------------------------------------- editor ----

const serviceLevels = [
  { id: "regular", label: "Regular", fee: 0 },
  { id: "express", label: "Express", fee: 100_000 },
  { id: "super_express", label: "Super Express", fee: 150_000 },
] as const;

type ServiceLevel = (typeof serviceLevels)[number]["id"];

function serviceFee(level: ServiceLevel) {
  return serviceLevels.find((option) => option.id === level)?.fee ?? 0;
}

function editorService(line: Pick<BarisPesanan, "service_level" | "use_express" | "express_per_pcs">): ServiceLevel {
  return line.service_level || ((line.use_express ?? Boolean(line.express_per_pcs)) ? "express" : "regular");
}

function linePreview(price: number, legacyFee: number, qty: number, level: ServiceLevel) {
  return (price - legacyFee) * qty + serviceFee(level);
}

interface BarisEditor {
  kunci: number;
  resultId?: string;
  kategori?: string;
  productName?: string;
  productId: string;
  qty: number;
  namaInstansi: string;
  keterangan: string;
  serviceLevel: ServiceLevel;
}

/**
 * PesananEditorPage — /pesanan/baru dan /pesanan/{id}/ubah.
 *
 * Editor mengirim product_id, qty, dan nama_instansi: harga satuan diambil server dari
 * daftar harga cabang, dan total dihitung ulang server saat menyimpan. Angka
 * total yang tampil di sini hanya pratinjau (PRD CP-ORD-02, BR-10).
 */
export function PesananEditorPage({ id }: { id?: string }) {
  const navigate = useNavigate();
  const katalog = useApi<ProdukKatalog[]>("/catalog");
  const cabang = useApi<{ nama: string }>("/me/branch");
  // Draft hanya dimuat saat mengubah pesanan yang sudah ada.
  const pesanan = useApi<Pesanan>(id ? `/orders/${id}` : "/orders", Boolean(id));

  const [baris, setBaris] = useState<BarisEditor[]>([]);
  const [page, setPage] = useState(0);
  const [hasOverdue, setHasOverdue] = useState(false);
  const hasil = useApi<ResultGroup[]>(`/results?tersedia=true&limit=26&offset=${page * 25}`);
  const hasilRows = hasil.data ?? [];
  const [catatan, setCatatan] = useState("");
  const [galat, setGalat] = useState<string | null>(null);
  const [menyimpan, setMenyimpan] = useState(false);
  const [siap, setSiap] = useState(false);
  const [versiDraft, setVersiDraft] = useState<string>();
  const [konflikDraft, setKonflikDraft] = useState(false);

  // Isi editor dari draft yang sedang diubah (hanya baris produk).
  useEffect(() => {
    if (!id || !pesanan.data || siap) return;
    const barisAwal = (pesanan.data.lines ?? [])
      .filter((l) => l.jenis === "product" && l.product_id)
      .map((l, i) => ({ kunci: i + 1, resultId: l.result_id, productId: l.product_id as string, productName: l.nama, qty: l.qty, namaInstansi: l.nama_instansi ?? "", keterangan: l.keterangan ?? "", serviceLevel: editorService(l) }));
    setBaris(barisAwal);
    setCatatan(pesanan.data.catatan ?? "");
    setVersiDraft(pesanan.data.updated_at);
    setSiap(true);
  }, [id, pesanan.data, siap]);

  useEffect(() => {
    if (page === 0 && !hasil.memuat && hasil.data) setHasOverdue(hasil.data.some((row) => row.lewat_tenggat));
  }, [page, hasil.memuat, hasil.data]);

  const produk = katalog.data ?? [];
  const perId = useMemo(() => new Map(produk.map((p) => [p.id, p])), [produk]);
  const adaSertifikat = baris.some((b) => perId.get(b.productId)?.jenis === "sertifikat");
  const adaReguler = baris.some((b) => {
    const p = perId.get(b.productId);
    return p !== undefined && p.jenis !== "sertifikat";
  });
  // Biaya packaging pesanan Sertifikat (CP-SER-02): nilainya datang dari
  // katalog server (setelan `biaya_packaging` yang berlaku), dan barisnya
  // dibuat server saat draft disimpan — editor hanya menampilkannya sebagai
  // baris terkunci agar totalnya sama dengan perhitungan server.
  const biayaPackaging = adaSertifikat
    ? produk.find((p) => p.jenis === "sertifikat")?.biaya_packaging ?? 0
    : 0;
  const total =
    baris.reduce((s, b) => {
      const p = perId.get(b.productId);
      return s + (p ? linePreview(p.harga, p.express_per_pcs ?? 0, Number(b.qty) || 0, b.serviceLevel) : 0);
    }, 0) + biayaPackaging;

  const bolehTambah = baris.length < 100;
  const legacy = Boolean(id && pesanan.data?.lines?.some((line) => line.jenis === "product" && !line.result_id));
  const selectedResults = new Set(baris.flatMap((b) => b.resultId ? [b.resultId] : []));

  function pilihHasil(row: ResultGroup) {
    setBaris((lama) => {
      if (lama.some((b) => b.resultId === row.id)) return lama.filter((b) => b.resultId !== row.id);
      return [...lama, {
        kunci: Math.max(0, ...lama.map((b) => b.kunci)) + 1,
        resultId: row.id, kategori: row.kategori,
        productId: row.product_id, productName: row.produk, qty: row.qty, namaInstansi: row.nama, keterangan: "", serviceLevel: "regular",
      }];
    });
  }

  const ubahBaris = useCallback((kunci: number, patch: Partial<BarisEditor>) => {
    setBaris((lama) => lama.map((b) => (b.kunci === kunci ? { ...b, ...patch } : b)));
  }, []);

  const tambahBaris = useCallback(() => {
    setBaris((lama) => [...lama, { kunci: Math.max(0, ...lama.map((b) => b.kunci)) + 1, productId: "", qty: 1, namaInstansi: "", keterangan: "", serviceLevel: "regular" }]);
  }, []);

  const hapusBaris = useCallback((kunci: number) => {
    setBaris((lama) => lama.filter((b) => b.kunci !== kunci));
  }, []);

  async function simpan() {
    setGalat(null);
    const tanpaProduk = baris.findIndex((b) => !b.productId && b.namaInstansi.trim());
    if (tanpaProduk >= 0) {
      setGalat(`Pilih produk untuk baris ${tanpaProduk + 1}.`);
      return;
    }
    const dipakai = baris.filter((b) => b.productId !== "");
    if (dipakai.length === 0 && (id || !hasOverdue)) {
      setGalat("Pilih minimal satu hasil sebelum menyimpan draft.");
      return;
    }
    if (dipakai.some((b) => !(Number(b.qty) >= 1))) {
      setGalat("Qty setiap baris minimal 1.");
      return;
    }
    if (dipakai.some((b) => !b.namaInstansi.trim())) {
      setGalat("Nama Instansi wajib diisi pada setiap baris produk.");
      return;
    }
    setMenyimpan(true);
    try {
      const body = {
        catatan,
        lines: dipakai.map((b) => ({
          ...(b.resultId ? { result_id: b.resultId } : { product_id: b.productId, qty: Number(b.qty), nama_instansi: b.namaInstansi.trim() }),
          keterangan: b.keterangan.trim(), service_level: b.serviceLevel,
        })),
      };
      const hasil = id
        ? await api.put<Pesanan>(`/orders/${id}`, { ...body, expected_updated_at: versiDraft })
        : await api.post<Pesanan>("/orders", body);
      await navigate({ to: "/pesanan/$id", params: { id: hasil.id } });
    } catch (err) {
      setGalat(galatPesan(err));
      if (err instanceof ApiClientError && err.code === "DRAFT_CHANGED") setKonflikDraft(true);
      setMenyimpan(false);
    }
  }

  async function muatDraftTerbaru() {
    if (!id) return;
    setMenyimpan(true);
    try {
      const terbaru = await api.get<Pesanan>(`/orders/${id}`);
      if (terbaru.status !== "draft") {
        setGalat("Pesanan ini sudah dikirim. Buka detail pesanan untuk melihat status terbaru.");
        return;
      }
      setBaris((terbaru.lines ?? []).filter((l) => l.jenis === "product" && l.product_id).map((l, i) => ({
        kunci: i + 1, resultId: l.result_id, productId: l.product_id as string, productName: l.nama, qty: l.qty,
        namaInstansi: l.nama_instansi ?? "", keterangan: l.keterangan ?? "",
        serviceLevel: editorService(l),
      })));
      setCatatan(terbaru.catatan ?? "");
      setVersiDraft(terbaru.updated_at);
      setKonflikDraft(false);
      setGalat(null);
    } catch (err) {
      setGalat(galatPesan(err));
    } finally {
      setMenyimpan(false);
    }
  }

  if (id && !pesanan.memuat && (pesanan.galat || (pesanan.data && pesanan.data.status !== "draft"))) {
    return (
      <>
        <Link to="/pesanan" className={styles.back}>
          <i className="ph ph-arrow-left" aria-hidden="true" /> Pesanan
        </Link>
        <PageHead title="Ubah draft" />
        <Card>
          <Notice tone="warning">
            {pesanan.galat ?? "Pesanan ini sudah dikirim sehingga tidak dapat diubah."}
          </Notice>
          <div className={styles.tools}>
            <Button variant="secondary" onClick={() => void navigate({ to: "/pesanan" })}>
              Kembali ke pesanan
            </Button>
          </div>
        </Card>
      </>
    );
  }

  const memuat = katalog.memuat || cabang.memuat || (id !== undefined && (pesanan.memuat || !siap));

  return (
    <>
      <Link
        to={id ? "/pesanan/$id" : "/pesanan"}
        params={id ? { id } : undefined}
        className={styles.back}
      >
        <i className="ph ph-arrow-left" aria-hidden="true" /> {id ? "Detail pesanan" : "Pesanan"}
      </Link>
      <PageHead
        title={id ? "Ubah draft" : "Buat pesanan"}
        sub="Harga mengikuti daftar harga cabang Anda dan dikunci saat pesanan dikirim."
      />

      <div className={styles.stack}>
        <Card>
          <CardHead title="Pilih hasil siap dipesan" />
          {!id && hasOverdue ? <Notice tone="info">Hasil yang melewati tenggat akan masuk otomatis ke draft baru yang sesuai.</Notice> : null}
          {hasil.memuat ? <SkeletonList rows={3} /> : hasil.galat ? (
            <Notice tone="danger">{hasil.galat} <Button onClick={hasil.muatUlang}>Muat ulang hasil</Button></Notice>
          ) : !hasilRows.length ? (
            <EmptyState icon="file-text">Belum ada hasil yang siap dipesan.</EmptyState>
          ) : (
            <ResultRows groups={hasilRows.slice(0, 25)} selection={{
              selected: selectedResults, toggle: pilihHasil,
              disabled: (row) => menyimpan || memuat || (!selectedResults.has(row.id) && (
                !bolehTambah || (perId.get(row.product_id)?.jenis === "sertifikat" ? adaReguler : adaSertifikat)
              )),
            }} />
          )}
          {page > 0 || hasilRows.length > 25 ? <ResultPagination page={page} onChange={setPage} hasNext={hasilRows.length > 25} busy={hasil.memuat} /> : null}
        </Card>
        <Card>
          <CardHead title="Item pesanan" tools={cabang.data?.nama && <span className="muted small">{cabang.data.nama}</span>} />
          <p className={styles.orderHelp}>Express {rupiah.format(serviceFee("express"))} dan Super Express {rupiah.format(serviceFee("super_express"))} dikenakan sekali per baris.</p>
          {katalog.galat ? <Notice tone="danger">{katalog.galat}</Notice> : null}
          {adaSertifikat ? (
            <Notice tone="info">
              Sertifikat dipesan terpisah dari produk reguler. Tambahkan baris untuk tiap instansi;
              biaya packaging tetap satu kali per pesanan.
              {biayaPackaging > 0
                ? ` Biaya packaging ${rupiah.format(biayaPackaging)} ditambahkan otomatis per pesanan.`
                : " Biaya packaging ditambahkan otomatis per pesanan."}
            </Notice>
          ) : null}

          {memuat ? (
            <SkeletonList rows={2} />
          ) : (
            <>
              {!baris.length ? <EmptyState icon="receipt">Pilih hasil untuk mengisi item pesanan.</EmptyState> : null}
              <div className={styles.orderLines}>
                {baris.map((b, i) => {
                  const p = perId.get(b.productId);
                  const qty = Number(b.qty) || 0;
                  const biayaLayanan = serviceFee(b.serviceLevel);
                  return (
                    <article className={styles.orderLine} key={b.kunci} aria-labelledby={`baris-${b.kunci}`}>
                      <div className={styles.lineHeader}>
                        <h3 id={`baris-${b.kunci}`}>{b.resultId ? b.namaInstansi : `Baris ${i + 1}`}</h3>
                        <Button variant="ghost" icon="trash" iconOnly
                          aria-label={b.resultId ? `Hapus hasil ${b.namaInstansi}` : `Hapus baris ${i + 1}`} disabled={menyimpan}
                          onClick={() => hapusBaris(b.kunci)} />
                      </div>
                      <div className={styles.lineFields}>
                        {b.resultId ? <dl className={styles.lineAmounts}>
                          <div><dt>Produk</dt><dd>{p?.nama ?? b.productName ?? "Produk hasil"}</dd></div>
                          {b.kategori ? <div><dt>Kategori</dt><dd>{b.kategori}</dd></div> : null}
                          <div><dt>Jumlah</dt><dd>{qty} pcs</dd></div>
                        </dl> : <>
                        <Field label="Nama Instansi" htmlFor={`instansi-${b.kunci}`}>
                          <Input id={`instansi-${b.kunci}`} aria-label={`Nama Instansi baris ${i + 1}`} required
                            value={b.namaInstansi} placeholder="Contoh: TK Al-Fatih"
                            onChange={(e) => ubahBaris(b.kunci, { namaInstansi: Array.from(e.target.value).slice(0, 160).join("") })} />
                        </Field>
                        <Field label="Produk" htmlFor={`produk-${b.kunci}`}>
                          <Select id={`produk-${b.kunci}`} aria-label={`Produk baris ${i + 1}`} value={b.productId}
                            onChange={(e) => ubahBaris(b.kunci, { productId: e.target.value, serviceLevel: "regular" })}>
                            <option value="">Pilih produk</option>
                            {produk.map((opt) => {
                              const sertifikat = opt.jenis === "sertifikat";
                              return (
                                <option key={opt.id} value={opt.id} disabled={sertifikat ? adaReguler : adaSertifikat}>
                                  {opt.nama}
                                  {sertifikat ? " (dipesan terpisah)" : ""}
                                </option>
                              );
                            })}
                          </Select>
                        </Field>
                        </>}
                        <Field label="Layanan" htmlFor={`layanan-${b.kunci}`}
                          hint={biayaLayanan > 0 ? `+${rupiah.format(biayaLayanan)}` : undefined}>
                          <Select id={`layanan-${b.kunci}`} aria-label={`Layanan baris ${i + 1}`} value={b.serviceLevel}
                            onChange={(e) => ubahBaris(b.kunci, { serviceLevel: e.target.value as BarisEditor["serviceLevel"] })}>
                            {serviceLevels.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
                          </Select>
                        </Field>
                        {!b.resultId ? <Field label="Jumlah pcs" htmlFor={`qty-${b.kunci}`}>
                          <div className={styles.stepper}>
                            <Button variant="secondary" icon="minus" iconOnly aria-label={`Kurangi qty baris ${i + 1}`}
                              disabled={qty <= 1} onClick={() => ubahBaris(b.kunci, { qty: Math.max(1, qty - 1) })} />
                            <Input id={`qty-${b.kunci}`} inputMode="numeric" aria-label={`Qty baris ${i + 1}`} value={String(b.qty)}
                              onChange={(e) => ubahBaris(b.kunci, { qty: Number(e.target.value.replace(/[^0-9]/g, "")) || 0 })} />
                            <Button variant="secondary" icon="plus" iconOnly aria-label={`Tambah qty baris ${i + 1}`}
                              onClick={() => ubahBaris(b.kunci, { qty: qty + 1 })} />
                          </div>
                        </Field> : null}
                        <Field className={styles.lineNote} label="Keterangan (opsional)" htmlFor={`ket-${b.kunci}`}>
                          <Input id={`ket-${b.kunci}`} aria-label={`Keterangan baris ${i + 1}`} value={b.keterangan}
                            placeholder="Opsional" onChange={(e) => ubahBaris(b.kunci, { keterangan: Array.from(e.target.value).slice(0, 250).join("") })} />
                        </Field>
                      </div>
                      {p ? (
                        <dl className={styles.lineAmounts} aria-label="Rincian harga">
                          <div><dt>Harga/pcs</dt><dd>{rupiah.format(p.harga_dasar ?? p.harga)}</dd></div>
                          <div><dt>Produksi</dt><dd>{rupiah.format((p.harga_dasar ?? p.harga) * qty)}</dd></div>
                          <div><dt>PI</dt><dd>{rupiah.format((p.pi_per_pcs ?? 0) * qty)}</dd></div>
                          <div><dt>Bea SPV</dt><dd>{rupiah.format((p.spv_per_pcs ?? 0) * qty)}</dd></div>
                          <div className={styles.lineTotal}>
                            <dt>Total tagihan</dt><dd>{rupiah.format(linePreview(p.harga, p.express_per_pcs ?? 0, qty, b.serviceLevel))}</dd>
                          </div>
                        </dl>
                      ) : null}
                    </article>
                  );
                })}
                {adaSertifikat ? (
                  <div className={styles.linePackaging} data-testid="baris-packaging">
                    <span>Biaya packaging</span>
                    <strong>{rupiah.format(biayaPackaging)}</strong>
                  </div>
                ) : null}
              </div>
              <div className={styles.tools}>
                {legacy ? <Button className={workspace.control} variant="secondary" icon="plus" disabled={!bolehTambah} onClick={tambahBaris}>
                  Tambah baris
                </Button> : null}
                {adaSertifikat ? (
                  <span className="muted small">Produk reguler dipesan melalui pesanan terpisah.</span>
                ) : adaReguler ? (
                  <span className="muted small">
                    Sertifikat dipesan terpisah. Buat pesanan baru untuk Sertifikat.
                  </span>
                ) : null}
              </div>
            </>
          )}
        </Card>

        <Card>
          <Field label="Catatan (opsional)" htmlFor="catatan-pesanan" hint="Maksimal 500 karakter.">
            <Textarea
              id="catatan-pesanan"
              maxLength={500}
              value={catatan}
              placeholder="Contoh: dikirim bersama pesanan sebelumnya"
              onChange={(e) => setCatatan(e.target.value)}
            />
          </Field>
        </Card>

        {galat ? <Notice tone="danger">{galat}</Notice> : null}
        {konflikDraft && id ? (
          <Notice tone="warning">
            <p>Isian Anda tetap ada di editor ini. Salin perubahan yang ingin dipertahankan, lalu muat draft terbaru dan terapkan kembali perubahan tersebut.</p>
            <div className={styles.tools}>
              <a href={`/pesanan/${id}`} target="_blank" rel="noreferrer" className="btn btn-secondary">Lihat draft terbaru di tab baru</a>
              <Button variant="secondary" disabled={menyimpan} onClick={() => void muatDraftTerbaru()}>
                Muat ulang dan buang perubahan lokal
              </Button>
            </div>
          </Notice>
        ) : null}

        <Card className={styles.stickyTotal}>
          <div className={styles.totalBar}>
            <div>
              <span className="muted small">Total</span>
              <b className={`${styles.totalNilai} tabular`} data-testid="total-draft">
                {rupiah.format(total)}
              </b>
              <span className="muted caption">
                Total final dihitung ulang server saat draft disimpan.
              </span>
            </div>
            <div className={styles.tools}>
              <Button
                className={workspace.control}
                variant="primary"
                icon="check-circle"
                disabled={menyimpan || memuat || konflikDraft || (Boolean(id) && !versiDraft) || (!baris.length && (Boolean(id) || !hasOverdue))}
                onClick={() => void simpan()}
              >
                {menyimpan ? "Menyimpan…" : "Simpan draft"}
              </Button>
            </div>
          </div>
        </Card>
      </div>
    </>
  );
}
