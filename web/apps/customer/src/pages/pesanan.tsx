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
  PageHead,
  Segmented,
  Select,
  SkeletonList,
  Table,
  Textarea,
} from "@grahita/ui";

import { useApi } from "../useApi";
import { KartuPembayaranPesanan, type RingkasanDeposit } from "./deposit";
import styles from "./pesanan.module.css";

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
export function PesananPage({ statusAwal }: { statusAwal?: string }) {
  const navigate = useNavigate();
  const [filter, setFilter] = useState<string>(
    FILTER_STATUS.some((f) => f.value === statusAwal) ? (statusAwal as string) : "semua",
  );
  const path = filter === "semua" ? "/orders" : `/orders?status=${filter}`;
  const { data, memuat, galat } = useApi<Pesanan[]>(path);

  return (
    <>
      <PageHead
        title="Pesanan"
        sub={data ? `${data.length} pesanan pada filter ini` : "Draft, pesanan menunggu verifikasi, dan yang sudah selesai"}
        actions={
          <Button variant="primary" icon="plus" onClick={() => void navigate({ to: "/pesanan/baru" })}>
            Buat pesanan
          </Button>
        }
      />
      <Card>
        <CardHead
          title="Daftar pesanan"
          tools={
            <Segmented
              label="Status pesanan"
              options={FILTER_STATUS}
              value={filter}
              onChange={(v) => {
                setFilter(v);
                // Filter disimpan di URL search param supaya bisa di-bookmark
                // (SystemDesign.md §7.2).
                void navigate({
                  to: "/pesanan",
                  search: v === "semua" ? {} : { status: v },
                });
              }}
            />
          }
        />
        <Table mobileCards caption="Daftar pesanan cabang">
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
            {memuat ? (
              <tr>
                <td colSpan={5}>
                  <SkeletonList rows={3} />
                </td>
              </tr>
            ) : galat ? (
              <tr>
                <td colSpan={5}>
                  <Notice tone="danger">{galat}</Notice>
                </td>
              </tr>
            ) : !data || data.length === 0 ? (
              <tr>
                <td colSpan={5}>
                  <EmptyState icon="receipt">
                    {filter === "draft"
                      ? "Tidak ada draft. Pesanan yang disimpan tanpa dikirim muncul di sini."
                      : "Belum ada pesanan di status ini."}
                  </EmptyState>
                </td>
              </tr>
            ) : (
              data.map((o) => (
                <tr key={o.id}>
                  <td>
                    <Link to="/pesanan/$id" params={{ id: o.id }} className={styles.nomor}>
                      {judulPesanan(o)}
                    </Link>
                    {o.is_cnc ? <Badge tone="cnc">C&amp;C</Badge> : null}
                    {o.is_tempo ? <Badge tone="info">Tempo</Badge> : null}
                  </td>
                  <td className={styles.muted}>
                    {o.status === "draft" ? `Dibuat ${tanggalTampil(o)}` : tanggalTampil(o)}
                  </td>
                  <td className="num">
                    {o.jumlah_item}
                    <span className={styles.unitM}> item</span>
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
              ))
            )}
          </tbody>
        </Table>
      </Card>
    </>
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

  return (
    <>
      <Link to="/pesanan" className={styles.back}>
        <i className="ph ph-arrow-left" aria-hidden="true" /> Pesanan
      </Link>
      <PageHead
        title={judulPesanan(data)}
        sub={draft ? "Draft belum dikirim dan belum mendapat nomor pesanan" : `Tanggal pesanan ${tanggalTampil(data)}`}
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

      <div className={styles.detailGrid}>
        <div className={styles.stack}>
          {draft ? (
            <Notice tone="info">
              Draft belum mendapat nomor pesanan. Nomor dan serial number dibuat saat pesanan dikirim.
            </Notice>
          ) : (
            <Notice tone="warning">
              Pesanan sudah dikirim sehingga tidak dapat diubah atau dihapus dari portal cabang.
            </Notice>
          )}
          {hapusGalat ? <Notice tone="danger">{hapusGalat}</Notice> : null}
          {pesanKirim ? <Notice tone="success">{pesanKirim}</Notice> : null}

          <div className={styles.tools}>
            <Badge tone={toneStatus(data.status, data.verif_status)}>
              {labelStatus(data.status, data.verif_status)}
            </Badge>
            {data.is_cnc ? <Badge tone="cnc">Cash &amp; Carry</Badge> : null}
            {data.is_tempo ? <Badge tone="info">Tempo</Badge> : null}
            {data.versi ? <Badge tone="rev">Revisi {data.versi}</Badge> : null}
            {data.is_sertifikat ? <Badge tone="info">Sertifikat</Badge> : null}
          </div>
          <Card>
            <dl className={styles.metaGrid}>
              <div>
                <dt>{draft ? "Dibuat" : "Tanggal pesanan"}</dt>
                <dd>{tanggalTampil(data)}</dd>
              </div>
              <div className={styles.metaPenuh}>
                <dt>Catatan</dt>
                <dd className={styles.muted}>{data.catatan || "—"}</dd>
              </div>
            </dl>
          </Card>

          <Card>
            <CardHead title="Item" />
            <Table stack="narrow" caption="Baris pesanan">
              <thead>
                <tr>
                  <th scope="col">No</th>
                  <th scope="col">Serial Number</th>
                  <th scope="col">Nama Instansi</th>
                  <th scope="col">Cabang</th>
                  <th scope="col" className="num">Jml Pcs</th>
                  <th scope="col">Produk</th>
                  <th scope="col" className="num">Harga/Pcs</th>
                  <th scope="col" className="num">Produksi</th>
                  <th scope="col" className="num">PI</th>
                  <th scope="col" className="num">Expres</th>
                  <th scope="col" className="num">Bea SPV</th>
                  <th scope="col" className="num">Total Tagihan</th>
                  <th scope="col">Ket</th>
                </tr>
              </thead>
              <tbody>
                {(data.lines ?? []).map((l) => (
                  <tr key={l.line_no}>
                    <td>{l.line_no}</td>
                    <td className={styles.muted}>{l.serial_number || (draft ? "Dibuat saat dikirim" : "—")}</td>
                    <td>{l.nama_instansi || "—"}</td>
                    <td>{cabang.data?.nama ?? "—"}</td>
                    <td className="num">{l.qty}</td>
                    <td>
                      {l.jenis === "packaging" ? (
                        <>
                          <i className="ph ph-lock-simple muted" aria-hidden="true" />{" "}
                        </>
                      ) : null}
                      {l.nama}
                    </td>
                    <td className="num">{rupiah.format(l.harga_dasar ?? l.harga_satuan)}</td>
                    <td className="num">{rupiah.format(l.produksi ?? l.subtotal)}</td>
                    <td className="num">{l.pi ? rupiah.format(l.pi) : "—"}</td>
                    <td className="num">{l.express ? rupiah.format(l.express) : "—"}</td>
                    <td className="num">{l.bea_spv ? rupiah.format(l.bea_spv) : "—"}</td>
                    <td className="num">{rupiah.format(l.subtotal)}</td>
                    <td>{l.keterangan || "—"}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={11}>Total</td>
                  <td className="num">
                    <b>{rupiah.format(data.total)}</b>
                  </td>
                  <td />
                </tr>
              </tfoot>
            </Table>
          </Card>

          {data.status !== "draft" ? (
            data.is_tempo ? (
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
            )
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
            "Pesanan sudah dikirim. Nomor pesanan dan serial number sudah terbit dan pesanan terkunci.",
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
 * multipart berisi berkas bukti transfer dan, untuk cabang Cash & Carry, versi
 * saldo deposit yang sedang ditampilkan.
 *
 * Cabang C&C membayar dari saldo deposit (keputusan 2026-10-18): server
 * memotong saldo sebanyak mungkin (maksimal total pesanan) di dalam transaksi
 * submit, dan sisanya wajib ditransfer dengan bukti. Angka di modal ini hanya
 * pratinjau; yang mengikat tetap server — bila saldo berubah sejak ditampilkan,
 * API menjawab 409 DEPOSIT_CHANGED dan modal memuat ulang saldo. Cabang
 * non-C&C wajib minimal satu bukti seperti sebelumnya.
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
  const tempoInfo = useApi<{ hold_active: boolean; overdue: number }>("/tempo/overview", open && allowTempo);
  const saldo = useApi<RingkasanDeposit>("/deposit", open && cnc);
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
  const wajibBukti = selectedMode === "transfer" || (cnc && sisa > 0);
  const transferTersedia = !memuatRekening && !galatRekening && (rekening?.length ?? 0) > 0;
  const tempoSiap = !tempo || (tempoInfo.data !== null && !tempoInfo.memuat && !tempoInfo.galat && !tempoInfo.data.hold_active);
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
      if (cnc && saldo.data) form.append("expected_journal_version", String(saldo.data.journal_version));
      await api.postForm<Pesanan>(`/orders/${pesanan.id}/submit`, form);
      setBerkas([]);
      onSukses();
    } catch (err) {
      setGalat(galatPesan(err));
      await periksaBuktiTersimpan();
      if (err instanceof ApiClientError && err.code === "DEPOSIT_CHANGED") saldo.muatUlang();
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
          Setelah dikirim, nomor pesanan dan serial number dibuat, harga dikunci sesuai daftar harga
          cabang saat ini, dan pesanan tidak dapat diubah atau dihapus lagi dari portal cabang.
        </Notice>
        {cabang ? <fieldset className={styles.paymentOptions}>
          <legend>Cara pembayaran pesanan</legend>
          <p className="muted small">Pilih satu skema untuk pesanan ini. Pilihan tersimpan setelah pesanan dikirim.</p>
          {([
            ["transfer", "Transfer di muka", "Unggah bukti transfer saat mengirim pesanan.", allowTransfer],
            ["deposit", "Deposit (Cash & Carry)", "Saldo deposit digunakan lebih dulu; sisanya bisa ditransfer.", allowDeposit],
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
        {tempo ? <Notice tone="info">Pesanan Tempo dikirim tanpa bukti transfer. Setelah admin menyetujui, invoice dan surat jalan terbit; pembayaran dilakukan melalui menu Tagihan.</Notice> : null}
        {galat ? <Notice tone="danger">{galat}</Notice> : null}
        {galatCabang || saldo.galat ? <Notice tone="danger">{galatCabang ?? saldo.galat}</Notice> : null}
        {memuatCabang || saldo.memuat ? <SkeletonList rows={2} /> : null}

        {cnc && saldo.data ? (
          <div className={styles.rincianBayar} data-testid="rincian-bayar">
            <b>Pembayaran dari deposit (Cash &amp; Carry)</b>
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
 * (pembayaran cicilan/C&C, PRD CP-ORD-07). Validasi ukuran/jumlah yang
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

interface BarisEditor {
  kunci: number;
  productId: string;
  qty: number;
  namaInstansi: string;
  keterangan: string;
  useExpress: boolean;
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

  const [baris, setBaris] = useState<BarisEditor[]>([{ kunci: 1, productId: "", qty: 1, namaInstansi: "", keterangan: "", useExpress: false }]);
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
      .map((l, i) => ({ kunci: i + 1, productId: l.product_id as string, qty: l.qty, namaInstansi: l.nama_instansi ?? "", keterangan: l.keterangan ?? "", useExpress: l.use_express ?? Boolean(l.express_per_pcs) }));
    setBaris(barisAwal.length > 0 ? barisAwal : [{ kunci: 1, productId: "", qty: 1, namaInstansi: "", keterangan: "", useExpress: false }]);
    setCatatan(pesanan.data.catatan ?? "");
    setVersiDraft(pesanan.data.updated_at);
    setSiap(true);
  }, [id, pesanan.data, siap]);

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
      return s + (p ? (p.harga - (b.useExpress ? 0 : (p.express_per_pcs ?? 0))) * (Number(b.qty) || 0) : 0);
    }, 0) + biayaPackaging;

  const bolehTambah = baris.length < 100;

  const ubahBaris = useCallback((kunci: number, patch: Partial<BarisEditor>) => {
    setBaris((lama) => lama.map((b) => (b.kunci === kunci ? { ...b, ...patch } : b)));
  }, []);

  const tambahBaris = useCallback(() => {
    setBaris((lama) => [...lama, { kunci: Math.max(...lama.map((b) => b.kunci)) + 1, productId: "", qty: 1, namaInstansi: "", keterangan: "", useExpress: false }]);
  }, []);

  const hapusBaris = useCallback((kunci: number) => {
    setBaris((lama) => (lama.length === 1 ? lama : lama.filter((b) => b.kunci !== kunci)));
  }, []);

  async function simpan() {
    setGalat(null);
    const tanpaProduk = baris.findIndex((b) => !b.productId && b.namaInstansi.trim());
    if (tanpaProduk >= 0) {
      setGalat(`Pilih produk untuk baris ${tanpaProduk + 1}.`);
      return;
    }
    const dipakai = baris.filter((b) => b.productId !== "");
    if (dipakai.length === 0) {
      setGalat("Pilih minimal satu produk sebelum menyimpan draft.");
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
        lines: dipakai.map((b) => ({ product_id: b.productId, qty: Number(b.qty), nama_instansi: b.namaInstansi.trim(), keterangan: b.keterangan.trim(), use_express: b.useExpress })),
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
        kunci: i + 1, productId: l.product_id as string, qty: l.qty,
        namaInstansi: l.nama_instansi ?? "", keterangan: l.keterangan ?? "",
        useExpress: l.use_express ?? Boolean(l.express_per_pcs),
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
          <CardHead title="Item pesanan" />
          <p className="muted small">Satu baris untuk satu instansi dan produk. Nama Instansi maksimal 160 karakter. Nomor serial dibuat otomatis saat pesanan dikirim. Expres dapat dipilih terpisah untuk setiap baris.</p>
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
              <div className={styles.lines}>
                <div className={styles.linesHead} aria-hidden="true">
                  <span>No</span>
                  <span>Serial Number</span>
                  <span>Nama Instansi</span>
                  <span>Cabang</span>
                  <span>Jml Pcs</span>
                  <span>Produk</span>
                  <span className="num">Harga/Pcs</span>
                  <span className="num">Produksi</span>
                  <span className="num">PI</span>
                  <span className="num">Expres</span>
                  <span className="num">Bea SPV</span>
                  <span className="num">Total Tagihan</span>
                  <span>Ket</span>
                </div>
                {baris.map((b, i) => {
                  const p = perId.get(b.productId);
                  const qty = Number(b.qty) || 0;
                  return (
                    <div className={styles.line} key={b.kunci}>
                      <div className={styles.lNo}><span className={styles.mLbl}>No</span>{i + 1}</div>
                      <div className={styles.lSerial}><span className={styles.mLbl}>Serial Number</span><span className="muted small">Dibuat saat dikirim</span></div>
                      <div className={styles.lInstansi}>
                        <label className={styles.mLbl} htmlFor={`instansi-${b.kunci}`}>Nama Instansi</label>
                        <Input id={`instansi-${b.kunci}`} aria-label={`Nama Instansi baris ${i + 1}`} required
                          value={b.namaInstansi} placeholder="Contoh: TK Al-Fatih"
                          onChange={(e) => ubahBaris(b.kunci, { namaInstansi: Array.from(e.target.value).slice(0, 160).join("") })} />
                      </div>
                      <div className={styles.lCabang}><span className={styles.mLbl}>Cabang</span>{cabang.data?.nama ?? "—"}</div>
                      <div className={styles.lQty}>
                        <span className={styles.mLbl}>Jml Pcs</span>
                        <div className={styles.stepper}>
                          <Button variant="secondary" icon="minus" iconOnly aria-label={`Kurangi qty baris ${i + 1}`}
                            disabled={qty <= 1} onClick={() => ubahBaris(b.kunci, { qty: Math.max(1, qty - 1) })} />
                          <Input inputMode="numeric" aria-label={`Qty baris ${i + 1}`} value={String(b.qty)}
                            onChange={(e) => { const angka = Number(e.target.value.replace(/[^0-9]/g, "")); ubahBaris(b.kunci, { qty: Number.isNaN(angka) ? 0 : angka }); }} />
                          <Button variant="secondary" icon="plus" iconOnly aria-label={`Tambah qty baris ${i + 1}`}
                            onClick={() => ubahBaris(b.kunci, { qty: qty + 1 })} />
                        </div>
                      </div>
                      <div className={styles.lProd}>
                        <label className="sr" htmlFor={`produk-${b.kunci}`}>
                          Produk baris {i + 1}
                        </label>
                        <Select
                          id={`produk-${b.kunci}`}
                          value={b.productId}
                          onChange={(e) => ubahBaris(b.kunci, { productId: e.target.value, useExpress: false })}
                        >
                          <option value="">Pilih produk</option>
                          {produk.map((opt) => {
                            const sertifikat = opt.jenis === "sertifikat";
                            // Sertifikat tidak boleh dicampur produk reguler.
                            const nonaktif = sertifikat ? adaReguler : adaSertifikat;
                            return (
                              <option key={opt.id} value={opt.id} disabled={nonaktif}>
                                {opt.nama}
                                {sertifikat ? " (dipesan terpisah)" : ""}
                              </option>
                            );
                          })}
                        </Select>
                      </div>
                      <div className={`${styles.lHarga} num`}>
                        <span className={styles.mLbl}>Harga/Pcs</span>{p ? rupiah.format(p.harga_dasar ?? p.harga) : "—"}
                      </div>
                      <div className={`${styles.lProduksi} num`}><span className={styles.mLbl}>Produksi</span>{p ? rupiah.format((p.harga_dasar ?? p.harga) * qty) : "—"}</div>
                      <div className={`${styles.lPI} num`}><span className={styles.mLbl}>PI</span>{p && p.pi_per_pcs ? rupiah.format(p.pi_per_pcs * qty) : "—"}</div>
                      <div className={styles.lExpress}>
                        <span className={styles.mLbl}>Expres</span>
                        {p && p.jenis !== "sertifikat" && (p.express_per_pcs ?? 0) > 0 ? (
                          <label className={styles.expressChoice}>
                            <input type="checkbox" checked={b.useExpress} onChange={(e) => ubahBaris(b.kunci, { useExpress: e.target.checked })} aria-label={`Gunakan Expres baris ${i + 1}`} />
                            <span>{b.useExpress ? rupiah.format((p.express_per_pcs ?? 0) * qty) : `+${rupiah.format((p.express_per_pcs ?? 0) * qty)}`}</span>
                          </label>
                        ) : "—"}
                      </div>
                      <div className={`${styles.lSPV} num`}><span className={styles.mLbl}>Bea SPV</span>{p && p.spv_per_pcs ? rupiah.format(p.spv_per_pcs * qty) : "—"}</div>
                      <div className={`${styles.lSub} num`}><span className={styles.mLbl}>Total Tagihan</span><b>{p ? rupiah.format((p.harga - (b.useExpress ? 0 : (p.express_per_pcs ?? 0))) * qty) : "—"}</b></div>
                      <div className={styles.lKet}><label className={styles.mLbl} htmlFor={`ket-${b.kunci}`}>Ket</label>
                        <Input id={`ket-${b.kunci}`} aria-label={`Keterangan baris ${i + 1}`} value={b.keterangan}
                          placeholder="Opsional" onChange={(e) => ubahBaris(b.kunci, { keterangan: Array.from(e.target.value).slice(0, 250).join("") })} />
                      </div>
                      <div className={styles.lDel}>
                        <Button
                          variant="ghost"
                          icon="trash"
                          iconOnly
                          aria-label={`Hapus baris ${i + 1}`}
                          disabled={baris.length === 1}
                          onClick={() => hapusBaris(b.kunci)}
                        />
                      </div>
                    </div>
                  );
                })}
                {adaSertifikat ? (
                  <div className={`${styles.line} ${styles.linePack}`} data-testid="baris-packaging">
                    <div className={styles.lNo}>—</div>
                    <div className={styles.lSerial}>—</div>
                    <div className={styles.lInstansi}>—</div>
                    <div className={styles.lCabang}>{cabang.data?.nama ?? "—"}</div>
                    <div className={styles.lQty}>
                      <span className={styles.mLbl}>Jml Pcs</span>1
                    </div>
                    <div className={styles.lProd}>
                      <i className="ph ph-lock-simple" aria-hidden="true" />
                      Biaya packaging
                    </div>
                    <div className={`${styles.lHarga} num`}>
                      <span className={styles.mLbl}>Harga/Pcs</span>
                      {rupiah.format(biayaPackaging)}
                    </div>
                    <div className={`${styles.lProduksi} num`}><span className={styles.mLbl}>Produksi</span>{rupiah.format(biayaPackaging)}</div>
                    <div className={`${styles.lPI} num`}><span className={styles.mLbl}>PI</span>—</div>
                    <div className={`${styles.lExpress} num`}><span className={styles.mLbl}>Expres</span>—</div>
                    <div className={`${styles.lSPV} num`}><span className={styles.mLbl}>Bea SPV</span>—</div>
                    <div className={`${styles.lSub} num`}>
                      <span className={styles.mLbl}>Total Tagihan</span>
                      <b>{rupiah.format(biayaPackaging)}</b>
                    </div>
                    <div className={styles.lKet}>Otomatis</div>
                    <div className={styles.lDel} />
                  </div>
                ) : null}
              </div>
              <div className={styles.tools}>
                <Button variant="secondary" icon="plus" disabled={!bolehTambah} onClick={tambahBaris}>
                  Tambah baris
                </Button>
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
                variant="primary"
                icon="check-circle"
                disabled={menyimpan || memuat || konflikDraft || (Boolean(id) && !versiDraft)}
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
