import { TempoConversion } from "./tempo-conversion";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";

import { Link, useNavigate, useParams, useSearch } from "@tanstack/react-router";

import { ApiClientError, api, buatIdempotencyKey } from "@grahita/api-client";
import {
  Badge,
  Button,
  Card,
  CardHead,
  Chip,
  EmptyState,
  Field,
  Input,
  Modal,
  Notice,
  OrderItems,
  PageHead,
  Select,
  SkeletonList,
  Table,
  Textarea,
  useToast,
  type BadgeTone,
  type Role,
} from "@grahita/ui";

import { useApi } from "../useApi";
import { useSesi } from "../session";
import { formatWaktu } from "./pengguna";
import {
  IsianRencanaReversal,
  PanelPembayaranAdmin,
  RincianSettlement,
  pesanDepositAdmin,
  susunRencanaReversal,
  susunSettlement,
  type PembayaranPesanan,
  type RencanaReversal,
  type SplitBukti,
} from "./deposit";
import styles from "./admin-pages.module.css";
import revisi from "./invoice-revision.module.css";
import detail from "./order-detail.module.css";
import { dokumenPesananSiap, OrderProgress, OrderTabs, type OrderTab } from "./order-detail-layout";
import riwayat from "./riwayat.module.css";

/**
 * FilterPesanan adalah state filter riwayat pemesanan admin yang disimpan di
 * URL search params (SystemDesign.md §7.2) supaya bisa di-bookmark/di-share.
 * Nilainya dipetakan satu-satu ke query string GET /api/v1/admin/orders.
 */
export interface FilterPesanan {
  cari?: string;
  cabang?: string;
  status?: string;
  verif?: string;
  cnc?: boolean;
  email_gagal?: boolean;
  dari?: string;
  sampai?: string;
  grup?: string;
  halaman?: number;
}

/** PesananAdmin adalah satu baris GET /api/v1/admin/orders (F1-15). */
export interface PesananAdmin {
  id: string;
  nomor?: string;
  versi: number;
  branch_id: string;
  branch_nama: string;
  tanggal?: string;
  status: string;
  verif_status: string;
  is_cnc: boolean;
  is_tempo?: boolean;
  tempo_due_date?: string;
  tempo_paid_amount?: number;
  is_sertifikat: boolean;
  total: number;
  jumlah_item: number;
  email_gagal: boolean;
  submitted_at?: string;
  created_at: string;
  updated_at: string;
}

export interface PesananGrup {
  kunci: string;
  label: string;
  jumlah: number;
  total: number;
}

export interface PesananHalaman {
  items: PesananAdmin[];
  total: number;
  halaman: number;
  per_halaman: number;
  grup?: string;
  ringkasan?: PesananGrup[];
}

interface BarisPesanan {
  line_no: number;
  jenis: string;
  nama: string;
  nama_instansi: string;
  keterangan?: string;
  qty: number;
  harga_satuan: number;
  harga_dasar?: number;
  produksi?: number;
  pi?: number;
  service_level?: string;
  express?: number;
  service_fee?: number;
  bea_spv?: number;
  subtotal: number;
  serial_number?: string;
}

interface EntriTimeline {
  at: string;
  icon?: string;
  teks: string;
  actor_kind: string;
}

interface DokumenPesanan {
  id: string;
  jenis: string;
  versi: number;
  ukuran_byte: number;
  created_at: string;
}

interface LogVerifikasi {
  id: string;
  metode: string;
  total_pesanan: number;
  total_terbaca: number;
  selisih: number;
  hasil: string;
  alasan?: string;
  catatan?: string;
  admin_nama?: string;
  created_at: string;
  branch_allowlist_version?: number;
  destination_results?: Array<{
    payment_proof_id: string;
    status: string;
    bank_snapshot?: string;
    account_owner_snapshot?: string;
    account_last_digits_snapshot?: string;
  }>;
}

/** PesananDetail adalah respons GET /api/v1/admin/orders/{id} (F1-15). */
export interface PesananDetail {
  id: string;
  nomor?: string;
  versi: number;
  branch_id: string;
  branch_nama: string;
  branch_kepala: string;
  branch_email: string;
  branch_cnc: boolean;
  status: string;
  verif_status: string;
  alasan_review?: string;
  is_cnc: boolean;
  is_tempo?: boolean;
  tempo_due_date?: string;
  tempo_paid_amount?: number;
  is_sertifikat: boolean;
  tanggal?: string;
  submitted_at?: string;
  done_at?: string;
  created_at: string;
  updated_at: string;
  catatan: string;
  note_admin: string;
  total: number;
  jumlah_item: number;
  email_gagal: boolean;
  lines: BarisPesanan[];
  timeline: EntriTimeline[];
  dokumen: DokumenPesanan[];
  verifikasi: LogVerifikasi[];
  pemeriksaan_ai?: {
    status: "belum_diperiksa" | "cocok" | "perlu_review" | "gagal_dibaca" | "perlu_diperiksa_ulang";
    hasil?: string;
    alasan?: string;
    catatan?: string;
    total_terbaca?: number;
    keyakinan_terendah?: number;
    jumlah_bukti?: number;
    diperiksa_at?: string;
  };
}

/**
 * BarisRevisi adalah satu baris pada daftar baris FINAL revisi (F2-25).
 *
 * `line_no > 0` menandai baris lama yang dipertahankan (serial/jenis/produknya
 * tetap; hanya qty/harga yang boleh berubah). `line_no === 0` adalah baris
 * produk BARU yang dikirim dengan `product_id` tanpa `line_no`. qty/harga
 * disimpan sebagai teks mentah supaya admin bisa mengetik bebas; angka baru
 * diurai saat dikirim.
 */
interface BarisRevisi {
  kunci: string;
  line_no: number;
  product_id?: string;
  nama: string;
  nama_instansi: string;
  keterangan: string;
  serial_number?: string;
  qty: string;
  harga: string;
  service_fee?: number;
}

/** Produk pada matriks harga (GET /admin/prices) untuk baris baru revisi. */
interface ProdukMatriks {
  id: string;
  nama: string;
  jenis: string;
  is_active: boolean;
}

interface SelMatriks {
  branch_id: string;
  product_id: string;
  harga: number;
  express?: number | null;
}

interface MatriksHarga {
  produk: ProdukMatriks[];
  cabang: { id: string; nama: string }[];
  sel: SelMatriks[];
}

/** Bukti transfer (endpoint F1-13; dipakai ulang oleh detail F1-15). */
interface BuktiTransfer {
  id: string;
  order_id: string;
  nama_file: string;
  mime_type: string;
  ukuran_byte: number;
  uploaded_by_kind: string;
  uploaded_by_nama?: string;
  created_at: string;
  ocr_nominal?: number;
  ocr_tanggal?: string;
  ocr_bank?: string;
  ocr_rek_akhir?: string;
  ocr_confidence?: number;
  ocr_at?: string;
}

interface RekeningEfektif {
  id: string;
  bank: string;
  nama_pemilik: string;
  display_nomor: string;
}

interface RekeningOrder {
  accounts: RekeningEfektif[];
  allowlist_version: number;
  ai_active: boolean;
}

/** Riwayat email pesanan (endpoint F1-16). */
interface EmailPesanan {
  id: string;
  jenis: string;
  to_addr: string[];
  subject: string;
  status: string;
  attempts: number;
  last_error?: string;
  sent_at?: string;
  created_at: string;
}

const rupiah = new Intl.NumberFormat("id-ID", {
  style: "currency",
  currency: "IDR",
  maximumFractionDigits: 0,
});

const tanggalPanjang = new Intl.DateTimeFormat("id-ID", {
  day: "2-digit",
  month: "short",
  year: "numeric",
  timeZone: "Asia/Jakarta",
});

const LABEL_STATUS: Record<string, string> = {
  draft: "Draft",
  submitted: "Submitted",
  approved_unpaid: "Disetujui — belum lunas",
  done: "Selesai",
};
const TONE_STATUS: Record<string, BadgeTone> = {
  draft: "neutral",
  submitted: "warning",
  approved_unpaid: "warning",
  done: "success",
};
const LABEL_VERIF: Record<string, string> = {
  belum: "Menunggu verifikasi",
  cocok: "Terverifikasi",
  perlu_review: "Perlu review",
};
const TONE_VERIF: Record<string, BadgeTone> = {
  belum: "warning",
  cocok: "success",
  perlu_review: "danger",
};
const LABEL_ALASAN: Record<string, string> = {
  kurang_bayar: "Kurang bayar",
  lebih_bayar: "Lebih bayar",
  tidak_terbaca: "Bukti tidak terbaca",
  rekening_beda: "Rekening tidak sesuai",
  lainnya: "Lainnya",
};

const LABEL_AI: Record<string, string> = {
  belum_diperiksa: "Belum diperiksa AI",
  cocok: "Pemeriksaan AI: Cocok",
  perlu_review: "Pemeriksaan AI: Perlu ditinjau",
  gagal_dibaca: "Pemeriksaan AI: Gagal dibaca",
  perlu_diperiksa_ulang: "Pemeriksaan AI: Perlu diperiksa ulang",
};
const TONE_AI: Record<string, BadgeTone> = {
  belum_diperiksa: "neutral",
  cocok: "success",
  perlu_review: "warning",
  gagal_dibaca: "warning",
  perlu_diperiksa_ulang: "warning",
};

const LABEL_STATUS_REKENING: Record<string, string> = {
  allowed: "Sesuai",
  not_allowed: "Tidak diizinkan",
  inactive: "Nonaktif",
  ambiguous: "Ambigu",
  unreadable: "Tidak terbaca",
};

export function labelStatusRekening(status?: string): string {
  return status ? (LABEL_STATUS_REKENING[status] ?? "Tidak terbaca") : "Tidak terbaca";
}

/**
 * PILIHAN_ALASAN adalah daftar tertutup alasan review (PRD §4.2 AP-ORD-07,
 * §7.1). Urutannya sama dengan enum review_reason di server; klien tidak
 * pernah mengirim alasan di luar daftar ini.
 */
const PILIHAN_ALASAN = ["kurang_bayar", "lebih_bayar", "tidak_terbaca", "rekening_beda", "lainnya"] as const;

/** Keputusan verifikasi: `cocok` menyetujui (→ Done), `perlu_review` menandai. */
type KeputusanVerifikasi = "cocok" | "perlu_review";

/**
 * bolehVerifikasi meniru peta kapabilitas server (api/internal/auth/actor.go):
 * `admin.verify` dimiliki Manager maupun Superadmin. Portal admin memang hanya
 * dihuni kedua peran itu, tetapi penjaga ini tetap ada supaya tombol verifikasi
 * tidak pernah muncul untuk peran yang tidak berhak — API tetap otoritas akhir.
 */
export function bolehVerifikasi(peran: Role): boolean {
  return peran === "manager" || peran === "superadmin";
}

/**
 * bolehRevisi meniru peta kapabilitas server (api/internal/auth/actor.go):
 * `admin.revise` hanya dimiliki staf Pusat — Superadmin selalu, Manager hanya
 * bila setelan `manager_boleh_revisi` aktif (PRD §4.9). Setelan itu TIDAK
 * dibaca UI; karena itu penjaga ini hanya menyembunyikan aksi dari peran yang
 * memang bukan staf Pusat, dan API tetap otoritas akhir atas izin Manager.
 */
export function bolehRevisi(peran: Role): boolean {
  return peran === "manager" || peran === "superadmin";
}

/**
 * uraiBilanganBulat membaca qty/harga revisi yang diketik admin dengan KETAT:
 * hanya digit 0-9 (bilangan bulat non-negatif). Teks kosong, negatif, desimal,
 * atau bersimbol lain dikembalikan `null` supaya ditolak dan dilaporkan ke
 * operator — bukan diam-diam dibersihkan menjadi angka lain. Tanpa ini
 * penyaringan digit membuat "-5" menjadi 5 dan "1.5" menjadi 15 sehingga
 * penjaga qty<1/harga<0 praktis mati dan salah ketik tersamarkan.
 */
export function uraiBilanganBulat(nilai: string): number | null {
  const teks = nilai.trim();
  if (!/^\d+$/.test(teks)) return null;
  const n = Number.parseInt(teks, 10);
  return Number.isFinite(n) ? n : null;
}

function estimasiTotalRevisi(baris: BarisRevisi[]): number | null {
  if (baris.length === 0) return null;
  let total = 0;
  for (const item of baris) {
    const qty = uraiBilanganBulat(item.qty);
    const harga = uraiBilanganBulat(item.harga);
    if (qty === null || qty < 1 || !Number.isSafeInteger(qty) ||
        harga === null || !Number.isSafeInteger(harga)) return null;
    total += qty * harga + (item.service_fee ?? 0);
    if (!Number.isSafeInteger(total)) return null;
  }
  return total;
}

/**
 * parseNominal membaca nominal yang diketik admin (boleh memakai titik/spasi
 * pemisah ribuan). Kosong berarti tidak ada nominal terbaca (dikirim sebagai
 * null), bukan nol — selisih lalu dihitung server dari 0 − total.
 */
export function parseNominal(nilai: string): number | null {
  const digit = nilai.replace(/[^\d]/g, "");
  if (digit === "") return null;
  const n = Number(digit);
  return Number.isFinite(n) ? n : null;
}

const LABEL_DOKUMEN: Record<string, string> = {
  invoice_pdf: "Invoice",
  surat_jalan_pdf: "Surat jalan (PDF)",
  surat_jalan_xlsx: "Surat jalan (Excel)",
  report_xlsx: "Laporan",
};
const LABEL_EMAIL: Record<string, string> = {
  invoice_cabang: "Invoice ke cabang",
  invoice_admin: "Invoice ke admin",
  surat_jalan_admin: "Surat jalan ke admin",
  reset_password: "Tautan reset kata sandi",
  undangan_admin: "Undangan admin",
  reminder_cnc: "Pengingat Deposit",
};
const TONE_EMAIL: Record<string, BadgeTone> = {
  queued: "warning",
  sending: "warning",
  sent: "success",
  failed: "danger",
};

const GRUP = [
  { value: "tanpa", label: "Tanpa grup" },
  { value: "cabang", label: "Per cabang" },
  { value: "hari", label: "Per hari" },
  { value: "bulan", label: "Per bulan" },
  { value: "tahun", label: "Per tahun" },
] as const;

const PER_HALAMAN = 25;

function tanggalSingkat(nilai?: string): string {
  if (!nilai) return "—";
  const t = new Date(nilai);
  if (Number.isNaN(t.getTime())) return "—";
  return tanggalPanjang.format(t);
}

/** queryPesanan menerjemahkan filter menjadi query string API. */
export function queryPesanan(f: FilterPesanan): string {
  const p = new URLSearchParams();
  if (f.cari) p.set("cari", f.cari);
  if (f.cabang) p.set("cabang", f.cabang);
  if (f.status && f.status !== "semua") p.set("status", f.status);
  if (f.verif && f.verif !== "semua") p.set("verif", f.verif);
  if (f.cnc) p.set("cnc", "true");
  if (f.email_gagal) p.set("email_gagal", "true");
  if (f.dari) p.set("dari", f.dari);
  if (f.sampai) p.set("sampai", f.sampai);
  if (f.grup && f.grup !== "tanpa") p.set("grup", f.grup);
  p.set("halaman", String(f.halaman && f.halaman > 0 ? f.halaman : 1));
  p.set("per_halaman", String(PER_HALAMAN));
  return p.toString();
}

function pesanGalat(err: unknown): string {
  return err instanceof ApiClientError ? err.message : "Terjadi kesalahan. Coba lagi.";
}

/**
 * pesanVerifikasi menerjemahkan galat POST /verify (F1-18) ke bahasa manusia.
 * Kode 409 bermakna pesanannya sudah berpindah keadaan di sisi server —
 * bukan kesalahan admin — sehingga jawabannya menjelaskan, bukan menuduh.
 */
function pesanVerifikasi(err: unknown): string {
  if (err instanceof ApiClientError) {
    switch (err.code) {
      case "ORDER_ALREADY_DONE":
        return "Pesanan ini sudah selesai diverifikasi. Tampilan dimuat ulang.";
      case "ORDER_NOT_SUBMITTED":
        return "Verifikasi hanya untuk pesanan yang sudah dikirim.";
      default:
        return pesanDepositAdmin(err);
    }
  }
  return "Terjadi kesalahan. Coba lagi.";
}

/**
 * pesanRevisi menerjemahkan galat POST /api/v1/admin/orders/{id}/revise (F2-25)
 * ke bahasa manusia. Kode 409 adalah fail-closed yang memang disengaja server:
 * tidak ada versi/baris yang berubah, jadi UI tidak pernah boleh mengklaim
 * berhasil, menaikkan versi lokal, atau mengulang sendiri.
 */
function pesanRevisi(err: unknown): string {
  if (err instanceof ApiClientError) {
    if (err.status === 409 && err.code === "INVOICE_NOT_READY") {
      return "Invoice versi berjalan belum selesai dirender, jadi revisi belum bisa menaikkan versi. Tunggu proses dokumen selesai, lalu kirim ulang manual. Detail & dokumen dimuat ulang.";
    }
    if (err.status === 409 && err.code === "ORDER_NOT_DONE") {
      return "Revisi tersedia untuk pesanan Selesai dan Tempo yang sudah disetujui.";
    }
    if (err.status === 403) {
      return `Anda tidak diizinkan merevisi invoice ini. ${err.message}`;
    }
    if (err.status === 503) {
      return `Layanan revisi belum siap. ${err.message} Coba lagi beberapa saat lagi.`;
    }
    return pesanDepositAdmin(err);
  }
  return "Terjadi kesalahan. Coba lagi.";
}

/**
 * pPesanan (admin) — /pesanan: riwayat seluruh cabang dengan pencarian, filter,
 * grouping, dan paginasi server (PRD AP-ORD-01..03).
 */
export function PesananAdminPage() {
  const search = useSearch({ strict: false }) as FilterPesanan;
  const navigate = useNavigate();
  const [cariKetik, setCariKetik] = useState(search.cari ?? "");

  // Nilai filter yang diketik dipertahankan saat URL berubah karena navigasi
  // lain (mis. tombol paginasi) — hanya disinkronkan bila search berubah.
  useEffect(() => {
    setCariKetik(search.cari ?? "");
  }, [search.cari]);

  const ubah = useCallback(
    (patch: FilterPesanan, resetHalaman = true) => {
      void navigate({
        to: "/pesanan",
        search: ((prev: FilterPesanan) => ({
          ...prev,
          ...patch,
          ...(resetHalaman ? { halaman: 1 } : {}),
        })) as never,
      });
    },
    [navigate],
  );

  const query = queryPesanan(search);
  const { data, memuat, galat } = useApi<PesananHalaman>(`/admin/orders?${query}`);
  const { data: cabang } = useApi<{ id: string; nama: string }[]>("/admin/branch-options");

  const items = data?.items ?? [];
  const total = data?.total ?? 0;
  const halaman = data?.halaman ?? search.halaman ?? 1;
  const totalHalaman = Math.max(1, Math.ceil(total / (data?.per_halaman ?? PER_HALAMAN)));
  const grup = data?.grup ?? "";
  const ringkasan = data?.ringkasan ?? [];
  const adaFilter = Boolean(
    search.cari || search.cabang || search.status || search.verif || search.cnc || search.email_gagal || search.dari || search.sampai,
  );

  const namaCabang = search.cabang ? cabang?.find((c) => c.id === search.cabang)?.nama : undefined;
  const jumlahFilterLanjut = [search.status, search.verif, search.grup, search.dari, search.sampai, search.cnc, search.email_gagal]
    .filter(Boolean).length;
  const [filterTerbuka, setFilterTerbuka] = useState(false);

  return (
    <>
      <PageHead
        title="Riwayat pemesanan"
        sub={`${memuat && !data ? "…" : `${total} pesanan`} · ${namaCabang ?? "seluruh cabang"}`}
      />

      <Card>
        <form
          className={riwayat.filter}
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            ubah({ cari: cariKetik.trim() || undefined });
          }}
        >
          <div className={riwayat.baris1}>
            <Field label="Cari nomor, cabang, atau serial" htmlFor="ord-cari" className={riwayat.cari}>
              <Input
                id="ord-cari"
                value={cariKetik}
                placeholder="Contoh: 2026-10-0"
                onChange={(e) => setCariKetik(e.target.value)}
              />
            </Field>
            <Button type="submit" variant="secondary" icon="magnifying-glass" className={riwayat.tombolCari}>
              Cari
            </Button>
            <Button
              type="button"
              variant="secondary"
              icon="sliders-horizontal"
              className={riwayat.tombolFilter}
              aria-expanded={filterTerbuka}
              aria-controls="ord-filter-lanjut"
              onClick={() => setFilterTerbuka((v) => !v)}
            >
              {jumlahFilterLanjut ? `Filter (${jumlahFilterLanjut})` : "Filter"}
            </Button>
          </div>
          <div id="ord-filter-lanjut" className={riwayat.lanjut} data-terbuka={filterTerbuka || undefined}>
            <Field label="Status" htmlFor="ord-status">
              <Select
                id="ord-status"
                value={search.status ?? "semua"}
                onChange={(e) => ubah({ status: e.target.value === "semua" ? undefined : e.target.value })}
              >
                <option value="semua">Semua status</option>
                <option value="draft">Draft</option>
                <option value="submitted">Submitted</option>
                <option value="done">Selesai</option>
                <option value="approved_unpaid">Disetujui — belum lunas</option>
              </Select>
            </Field>
            <Field label="Verifikasi" htmlFor="ord-verif">
              <Select
                id="ord-verif"
                value={search.verif ?? "semua"}
                onChange={(e) => ubah({ verif: e.target.value === "semua" ? undefined : e.target.value })}
              >
                <option value="semua">Semua</option>
                <option value="belum">Menunggu verifikasi</option>
                <option value="cocok">Terverifikasi</option>
                <option value="perlu_review">Perlu review</option>
              </Select>
            </Field>
            <Field label="Kelompokkan" htmlFor="ord-grup">
              <Select
                id="ord-grup"
                value={search.grup ?? "tanpa"}
                onChange={(e) => ubah({ grup: e.target.value === "tanpa" ? undefined : e.target.value })}
              >
                {GRUP.map((g) => (
                  <option key={g.value} value={g.value}>
                    {g.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Dari tanggal" htmlFor="ord-dari">
              <Input
                id="ord-dari"
                type="date"
                value={search.dari ?? ""}
                onChange={(e) => ubah({ dari: e.target.value || undefined })}
              />
            </Field>
            <Field label="Sampai tanggal" htmlFor="ord-sampai">
              <Input
                id="ord-sampai"
                type="date"
                value={search.sampai ?? ""}
                onChange={(e) => ubah({ sampai: e.target.value || undefined })}
              />
            </Field>
            <div className={riwayat.tanda} role="group" aria-label="Penanda pesanan">
              <Chip pressed={Boolean(search.cnc)} onToggle={(v) => ubah({ cnc: v || undefined })}>
                Deposit
              </Chip>
              <Chip pressed={Boolean(search.email_gagal)} onToggle={(v) => ubah({ email_gagal: v || undefined })}>
                Email gagal
              </Chip>
              {adaFilter ? (
                <Button
                  type="button"
                  variant="ghost"
                  icon="x"
                  onClick={() => {
                    setCariKetik("");
                    ubah({ cari: undefined, cabang: undefined, status: undefined, verif: undefined, cnc: undefined, email_gagal: undefined, dari: undefined, sampai: undefined });
                  }}
                >
                  Reset filter
                </Button>
              ) : null}
            </div>
          </div>
        </form>

        {grup ? (
          <div className={riwayat.grup}>
            <div className={styles.row} style={{ justifyContent: "space-between" }}>
              <span className="caption">Ringkasan grup</span>
              <Badge tone="neutral">{`${ringkasan.length} grup`}</Badge>
            </div>
            <div className={styles.chips}>
              {ringkasan.map((g) => (
                <span key={g.kunci} className={styles.grupRingkas}>
                  <strong>{g.label || g.kunci}</strong>
                  <span className="muted small">
                    {g.jumlah} pesanan · <span className="tabular">{rupiah.format(g.total)}</span>
                  </span>
                </span>
              ))}
              {ringkasan.length === 0 ? <span className="muted small">Tidak ada data pada filter ini.</span> : null}
            </div>
          </div>
        ) : null}

        {galat ? <Notice tone="danger">{galat}</Notice> : null}
        {memuat && items.length === 0 ? (
          <SkeletonList rows={4} />
        ) : (
          <Table stack="wide" caption="Riwayat pemesanan seluruh cabang">
            <thead>
              <tr>
                <th scope="col">Nomor</th>
                <th scope="col">Tanggal</th>
                <th scope="col">Cabang</th>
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
              {items.map((p) => (
                <tr
                  key={p.id}
                  data-uji="baris-pesanan"
                  className={riwayat.baris}
                  onClick={(e) => {
                    if ((e.target as HTMLElement).closest("a")) return;
                    void navigate({ to: "/pesanan/$id", params: { id: p.id } });
                  }}
                >
                  <td>
                    <Link to="/pesanan/$id" params={{ id: p.id }} className={riwayat.nomor}>
                      {p.nomor || "Draft"}
                    </Link>
                  </td>
                  <td className="tabular muted">{tanggalSingkat(p.tanggal ?? p.created_at)}</td>
                  <td>{p.branch_nama}</td>
                  <td className="num tabular">{p.jumlah_item}</td>
                  <td className="num tabular">
                    <b>{rupiah.format(p.total)}</b>
                  </td>
                  <td>
                    <span className={riwayat.status}>
                      <Badge tone={statusPesanan(p).tone}>{statusPesanan(p).label}</Badge>
                      {p.email_gagal ? <Badge tone="danger">Email gagal</Badge> : null}
                      {p.is_cnc ? <Badge tone="cnc">Deposit</Badge> : null}
                      {p.is_tempo ? <Badge tone="info">Tempo</Badge> : null}
                      {p.is_sertifikat ? <Badge tone="neutral">Sertifikat</Badge> : null}
                      {p.versi > 0 ? <Badge tone="rev">{`R${p.versi}`}</Badge> : null}
                    </span>
                  </td>
                </tr>
              ))}
              {items.length === 0 && !memuat ? (
                <tr>
                  <td colSpan={6}>
                    <EmptyState icon="receipt">Belum ada pesanan untuk filter ini.</EmptyState>
                  </td>
                </tr>
              ) : null}
            </tbody>
          </Table>
        )}

        <div className={riwayat.pager}>
          <span className="muted small" data-uji="info-halaman">
            {`Halaman ${halaman} dari ${totalHalaman} · ${total} pesanan`}
          </span>
          <div className={riwayat.pagerTombol}>
            <Button
              variant="secondary"
              icon="caret-left"
              disabled={halaman <= 1}
              onClick={() => ubah({ halaman: Math.max(1, halaman - 1) }, false)}
            >
              Sebelumnya
            </Button>
            <Button
              variant="secondary"
              disabled={halaman >= totalHalaman}
              onClick={() => ubah({ halaman: halaman + 1 }, false)}
            >
              Berikutnya
            </Button>
          </div>
        </div>
      </Card>
    </>
  );
}

/**
 * statusPesanan meringkas status + verifikasi menjadi satu label operator,
 * seperti kolom Status admin_v2.html: Draft, Menunggu verifikasi, Perlu
 * review, atau Selesai.
 */
export function statusPesanan(p: Pick<PesananAdmin, "status" | "verif_status">): { label: string; tone: BadgeTone } {
  if (p.status === "draft") return { label: "Draft", tone: "draft" };
  if (p.status === "done") return { label: "Selesai", tone: "success" };
  if (p.status === "approved_unpaid") return { label: "Disetujui — belum lunas", tone: "warning" };
  if (p.verif_status === "perlu_review") return { label: "Perlu review", tone: "danger" };
  return { label: "Menunggu verifikasi", tone: "warning" };
}

/**
 * pDetail (admin) — /pesanan/{id}: header + data cabang, order line + serial,
 * bukti transfer (dengan zoom), timeline, catatan internal, dokumen, log
 * verifikasi, dan riwayat email (PRD AP-ORD-04..06, AP-ORD-08).
 *
 * Bukti dan email dibaca dari endpoint masing-masing (F1-13/F1-16) supaya satu
 * respons tetap kecil dan otorisasinya tetap di jalur yang sudah diuji.
 */
export function PesananDetailAdminPage() {
  const { id } = useParams({ strict: false }) as { id: string };
  const { data, memuat, galat, muatUlang } = useApi<PesananDetail>(`/admin/orders/${id}`);
  const { data: bukti, muatUlang: muatBukti } = useApi<BuktiTransfer[]>(`/admin/orders/${id}/proofs`);
  const { data: rekeningOrder, muatUlang: muatRekeningOrder } = useApi<RekeningOrder>(
    `/admin/orders/${id}/bank-accounts`,
    data?.status === "submitted",
  );
  const { data: emails, muatUlang: muatEmail } = useApi<EmailPesanan[]>(`/admin/orders/${id}/emails`);
  const menungguDokumen = Boolean(data && data.id === id
    && (data.status === "done" || data.status === "approved_unpaid")
    && !dokumenPesananSiap(data));
  const [koneksiDokumenTerputus, setKoneksiDokumenTerputus] = useState(false);
  // Satu koneksi SSE saat menunggu dokumen. Event awal dan koneksi ulang
  // menyinkronkan snapshot; tidak ada timer yang menanyakan status dokumen.
  useEffect(() => {
    setKoneksiDokumenTerputus(false);
    if (!menungguDokumen) return;
    if (typeof EventSource === "undefined") {
      setKoneksiDokumenTerputus(true);
      return;
    }
    const stream = new EventSource(`/api/v1/admin/orders/${encodeURIComponent(id)}/documents/events`);
    stream.onopen = () => setKoneksiDokumenTerputus(false);
    stream.onerror = () => setKoneksiDokumenTerputus(true);
    const sinkronkan = () => {
      setKoneksiDokumenTerputus(false);
      muatUlang();
      muatEmail();
    };
    stream.addEventListener("documents-changed", sinkronkan);
    return () => {
      stream.removeEventListener("documents-changed", sinkronkan);
      stream.close();
    };
  }, [id, menungguDokumen, muatUlang, muatEmail]);
  // Rincian deposit/settlement (C3/C4): sumber kebenaran alokasi aktif lintas
  // versi dan journal_version untuk koreksi.
  const { peran } = useSesi();
  const manajer = peran === "manager";
  const { data: pembayaran, muatUlang: muatBayar } = useApi<PembayaranPesanan | {
    deposit_approved: boolean;
    needs_settlement: boolean;
  }>(
    `/admin/orders/${id}/payment`,
    Boolean(data) && data?.status !== "draft" && !data?.is_tempo,
  );
  const bayar = pembayaran && "committed_deposit" in pembayaran ? pembayaran : null;
  const pembayaranManajer = pembayaran && "deposit_approved" in pembayaran ? pembayaran : null;
  const settlementManajer = manajer && Boolean(pembayaranManajer?.needs_settlement);
  const [tab, setTab] = useState<OrderTab>("rincian");
  useEffect(() => { setTab("rincian"); }, [id]);
  const [split, setSplit] = useState<Record<string, SplitBukti>>({});
  const [rincianManual, setRincianManual] = useState(false);
  const kunciVerif = useRef<string | null>(null);
  const [rencana, setRencana] = useState<RencanaReversal>({});
  const kunciRevisi = useRef<string | null>(null);
  const wajibRincian = Boolean(bayar && (bayar.committed_deposit > 0 || bayar.revision_payment_state));
  const pakaiRincian = wajibRincian || rincianManual;
  const rekeningDefaultVerif = rekeningOrder?.accounts?.length === 1 ? rekeningOrder.accounts[0]?.id ?? "" : "";

  const [catatan, setCatatan] = useState("");
  const [tersentuh, setTersentuh] = useState(false);
  const [sibukCatatan, setSibukCatatan] = useState(false);
  const [galatCatatan, setGalatCatatan] = useState<string | null>(null);
  const [zoom, setZoom] = useState<{ url: string; nama: string } | null>(null);
  const [berkasBukti, setBerkasBukti] = useState<File[]>([]);
  const [sibukBukti, setSibukBukti] = useState(false);
  const [galatBukti, setGalatBukti] = useState<string | null>(null);
  const [sibukEmail, setSibukEmail] = useState<string | null>(null);
  const [sibukDokumen, setSibukDokumen] = useState(false);
  const [sibukTempo, setSibukTempo] = useState(false);
  const [convertTempo, setConvertTempo] = useState(false);
  const { tampilkan } = useToast();
  const bolehVerif = bolehVerifikasi(peran);
  const bolehRev = bolehRevisi(peran);

  // Keadaan modal verifikasi pembayaran manual (F1-18, PRD §4.2 AP-ORD-07).
  const [verifBuka, setVerifBuka] = useState(false);
  const [keputusanVerif, setKeputusanVerif] = useState<KeputusanVerifikasi>("cocok");
  const [nominalVerif, setNominalVerif] = useState("");
  const [alasanVerif, setAlasanVerif] = useState<string>(PILIHAN_ALASAN[0]);
  const [catatanVerif, setCatatanVerif] = useState("");
  const [sibukVerif, setSibukVerif] = useState(false);
  const [galatVerif, setGalatVerif] = useState<string | null>(null);
  const [tujuanBukti, setTujuanBukti] = useState<Record<string, string>>({});
  const [sibukNilaiUlang, setSibukNilaiUlang] = useState(false);

  useEffect(() => {
    if (!verifBuka || rekeningOrder?.accounts?.length !== 1) return;
    const accountID = rekeningOrder.accounts[0]?.id;
    if (!accountID) return;
    setTujuanBukti((lama) => {
      const baru = { ...lama };
      for (const proof of bukti ?? []) {
        if (!baru[proof.id]) baru[proof.id] = accountID;
      }
      return baru;
    });
  }, [verifBuka, rekeningOrder, bukti]);

  // Keadaan modal revisi invoice Done (F2-25, PRD §4.3 AP-REV-01..05).
  const [revisiBuka, setRevisiBuka] = useState(false);
  const [alasanRevisi, setAlasanRevisi] = useState("");
  const [catatanRevisi, setCatatanRevisi] = useState("");
  const [barisRevisi, setBarisRevisi] = useState<BarisRevisi[]>([]);
  const [produkPilih, setProdukPilih] = useState("");
  const [sibukRevisi, setSibukRevisi] = useState(false);
  const [galatRevisi, setGalatRevisi] = useState<string | null>(null);
  const [galatField, setGalatField] = useState<Record<string, string>>({});
  const pesanGalatRevisi = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (revisiBuka && galatRevisi) pesanGalatRevisi.current?.focus();
  }, [revisiBuka, galatRevisi]);

  // Daftar produk + harga khusus cabang hanya diambil saat modal revisi dibuka
  // (matriks harga: sel tanpa harga = produk tidak dijual ke cabang itu).
  const { data: matriks, memuat: memuatMatriks, galat: galatMatriks, muatUlang: muatMatriks } = useApi<MatriksHarga>(
    `/admin/prices?branch_id=${data?.branch_id ?? ""}&aktif=true`,
    revisiBuka && Boolean(data?.branch_id),
  );

  // Catatan awal dari server hanya dipakai sampai pengguna mulai mengetik,
  // supaya muat ulang tidak menimpa ketikan yang belum disimpan.
  const nilaiCatatan = tersentuh ? catatan : (data?.note_admin ?? "");
  useEffect(() => {
    if (!tersentuh) setCatatan(data?.note_admin ?? "");
  }, [data?.note_admin, tersentuh]);

  const simpanCatatan = useCallback(
    async (e: FormEvent) => {
      e.preventDefault();
      setSibukCatatan(true);
      setGalatCatatan(null);
      try {
        await api.post(`/admin/orders/${id}/notes`, { catatan: nilaiCatatan.trim() });
        setTersentuh(false);
        muatUlang();
        tampilkan("Catatan internal tersimpan.");
      } catch (err) {
        setGalatCatatan(pesanGalat(err));
      } finally {
        setSibukCatatan(false);
      }
    },
    [id, nilaiCatatan, muatUlang, tampilkan],
  );

  const kirimUlang = useCallback(
    async (jenis: string) => {
      setSibukEmail(jenis);
      try {
        await api.post(`/admin/orders/${id}/emails/${jenis}/resend`, {});
        muatEmail();
        tampilkan("Email diantre ulang.");
      } catch (err) {
        tampilkan(pesanGalat(err));
      } finally {
        setSibukEmail(null);
      }
    },
    [id, muatEmail, tampilkan],
  );

  const bukaBukti = useCallback(async (b: BuktiTransfer) => {
    try {
      const dl = await api.get<{ url: string; nama_file: string }>(`/admin/orders/${id}/proofs/${b.id}/download`);
      setZoom({ url: dl.url, nama: dl.nama_file });
    } catch (err) {
      setZoom(null);
      throw err;
    }
  }, [id]);

  /** unggahBukti mengirim bukti tambahan sebagai admin tanpa mengubah pemilik pesanan. */
  const unggahBukti = useCallback(async (e: FormEvent) => {
    e.preventDefault();
    if (berkasBukti.length === 0) {
      setGalatBukti("Pilih minimal satu berkas bukti.");
      return;
    }
    setSibukBukti(true);
    setGalatBukti(null);
    try {
      const form = new FormData();
      for (const berkas of berkasBukti) form.append("file", berkas);
      await api.postForm<BuktiTransfer[]>(`/admin/orders/${id}/proofs`, form);
      setBerkasBukti([]);
      const input = document.getElementById("bukti-admin") as HTMLInputElement | null;
      if (input) input.value = "";
      muatBukti();
      muatUlang();
      tampilkan("Bukti tambahan berhasil diunggah atas nama cabang.");
    } catch (err) {
      setGalatBukti(pesanGalat(err));
    } finally {
      setSibukBukti(false);
    }
  }, [berkasBukti, id, muatBukti, muatUlang, tampilkan]);

  /**
   * unduhDokumen mengambil tautan presigned berumur pendek untuk satu dokumen
   * (invoice/surat jalan) lalu membukanya di tab baru. Kunci object storage
   * tidak pernah sampai ke browser (F1-17, SystemDesign.md §8); mencetak
   * dilakukan dari PDF yang terbuka.
   */
  const unduhDokumen = useCallback(
    async (d: DokumenPesanan) => {
      try {
        const dl = await api.get<{ url: string; nama_file: string }>(`/documents/${d.id}/download`);
        window.open(dl.url, "_blank", "noopener");
        tampilkan(`Unduhan ${dl.nama_file} disiapkan.`);
      } catch (err) {
        tampilkan(pesanGalat(err));
      }
    },
    [tampilkan],
  );

  /**
   * buatDokumen memicu render dokumen versi berjalan. Endpointnya idempoten:
   * dokumen yang sudah ada tidak dibuat ulang dan berkas versi lama tidak
   * tersentuh.
   */
  const buatDokumen = useCallback(async () => {
    setSibukDokumen(true);
    try {
      await api.post(`/admin/orders/${id}/documents`, {});
      muatUlang();
      tampilkan("Dokumen dibuat.");
    } catch (err) {
      tampilkan(pesanGalat(err));
    } finally {
      setSibukDokumen(false);
    }
  }, [id, muatUlang, tampilkan]);

  const setujuiTempo = useCallback(async () => {
    setSibukTempo(true);
    try {
      const result = await api.post<{tempo_due_date:string}>(`/admin/orders/${id}/approve-tempo`,{});
      tampilkan(`Pesanan Tempo disetujui. Jatuh tempo ${result.tempo_due_date}; dokumen sedang diterbitkan.`);
      muatUlang();muatEmail();
    } catch(err) { tampilkan(pesanGalat(err)); }
    finally { setSibukTempo(false); }
  },[id,muatUlang,muatEmail,tampilkan]);

  /** bukaVerifikasi menyiapkan modal verifikasi dari keadaan bersih. */
  const bukaVerifikasi = useCallback(() => {
    setKeputusanVerif("cocok");
    setNominalVerif("");
    setAlasanVerif(PILIHAN_ALASAN[0]);
    setCatatanVerif("");
    setGalatVerif(null);
    const defaultAccount = rekeningOrder?.accounts?.length === 1 ? rekeningOrder.accounts[0]?.id ?? "" : "";
    setTujuanBukti(Object.fromEntries((bukti ?? []).map((b) => [b.id, defaultAccount])));
    setSplit(
      Object.fromEntries((bukti ?? []).map((b) => [b.id, { approved: b.ocr_nominal ? String(b.ocr_nominal) : "", applied: "" }])),
    );
    setRincianManual(false);
    kunciVerif.current = null;
    setVerifBuka(true);
  }, [bukti, rekeningOrder]);

  const nilaiUlangRekening = useCallback(async () => {
    setSibukNilaiUlang(true);
    setGalatVerif(null);
    try {
      await api.post(`/admin/orders/${id}/verification/reevaluate-destination`, {});
      tampilkan("Penilaian ulang rekening telah diantrekan dari hasil OCR tersimpan.");
      muatUlang();
    } catch (err) {
      setGalatVerif(pesanVerifikasi(err));
    } finally {
      setSibukNilaiUlang(false);
    }
  }, [id, muatUlang, tampilkan]);

  /**
   * kirimVerifikasi mengirim keputusan verifikasi MANUAL ke
   * POST /api/v1/admin/orders/{id}/verify (PRD §4.2 AP-ORD-07, §5).
   *
   * `cocok` menyetujui → pesanan menjadi Done; dokumen + email lahir dari
   * worker setelahnya, jadi halaman ini cukup menyegarkan detail. `perlu_review`
   * hanya menandai sub-status verifikasi dan WAJIB punya alasan tertutup;
   * pesanan tetap Submitted.
   */
  const kirimVerifikasi = useCallback(async () => {
    if (keputusanVerif === "perlu_review" && alasanVerif === "") {
      setGalatVerif("Pilih alasan review terlebih dahulu.");
      return;
    }
    const proofDestinations = (bukti ?? [])
      .map((b) => ({
        payment_proof_id: b.id,
        bank_account_id:
          tujuanBukti[b.id] ?? (rekeningOrder?.accounts?.length === 1 ? rekeningOrder.accounts[0]?.id ?? "" : ""),
      }))
      .filter((d) => d.bank_account_id !== "");
    if (keputusanVerif === "cocok" && proofDestinations.length !== (bukti?.length ?? 0)) {
      setGalatVerif("Pilih rekening tujuan efektif untuk setiap bukti sebelum menyetujui.");
      return;
    }
    const terbaca = parseNominal(nominalVerif);
    if (keputusanVerif === "cocok" && settlementManajer) {
      const proofSplits = proofDestinations.map((tujuan) => {
        const nominal = parseNominal(split[tujuan.payment_proof_id]?.approved ?? "");
        return { ...tujuan, approved_nominal: nominal, applied_to_order: nominal };
      });
      if (proofSplits.some((bukti) => bukti.approved_nominal === null || bukti.approved_nominal <= 0)) {
        setGalatVerif("Isi nominal transfer yang terbaca pada setiap bukti.");
        return;
      }
      kunciVerif.current ??= buatIdempotencyKey();
      setSibukVerif(true);
      setGalatVerif(null);
      try {
        await api.post(`/admin/orders/${id}/verify`, {
          hasil: "cocok",
          expected_order_version: data?.versi,
          proof_splits: proofSplits,
          catatan: catatanVerif.trim(),
        }, { idempotencyKey: kunciVerif.current });
        kunciVerif.current = null;
        setVerifBuka(false);
        muatUlang();
        muatBayar();
        tampilkan("Pembayaran diverifikasi. Invoice dan surat jalan sedang dibuat.");
      } catch (err) {
        setGalatVerif(pesanVerifikasi(err));
        if (err instanceof ApiClientError && err.status === 409) {
          muatUlang();
          muatBayar();
        }
      } finally {
        setSibukVerif(false);
      }
      return;
    }
    if (keputusanVerif === "cocok" && pakaiRincian) {
      if (!bayar) {
        setGalatVerif("Rincian pembayaran belum termuat. Coba lagi.");
        return;
      }
      const tujuan = Object.fromEntries((bukti ?? []).map((b) => [b.id, tujuanBukti[b.id] ?? rekeningDefaultVerif]));
      const hasil = susunSettlement({
        versi: data?.versi ?? 0,
        pembayaran: bayar,
        bukti: bukti ?? [],
        tujuan,
        split,
        catatan: catatanVerif.trim(),
        totalTerbaca: terbaca,
      });
      if ("galat" in hasil) {
        setGalatVerif(hasil.galat);
        return;
      }
      kunciVerif.current ??= buatIdempotencyKey();
      setSibukVerif(true);
      setGalatVerif(null);
      try {
        await api.post(`/admin/orders/${id}/verify`, hasil.body, { idempotencyKey: kunciVerif.current });
        kunciVerif.current = null;
        setVerifBuka(false);
        muatUlang();
        muatBayar();
        tampilkan("Pembayaran campuran diverifikasi. Invoice & surat jalan sedang dibuat.");
      } catch (err) {
        setGalatVerif(pesanVerifikasi(err));
        if (err instanceof ApiClientError && err.status === 409) {
          kunciVerif.current = null;
          muatUlang();
          muatBayar();
        }
      } finally {
        setSibukVerif(false);
      }
      return;
    }
    setSibukVerif(true);
    setGalatVerif(null);
    try {
      await api.post(`/admin/orders/${id}/verify`, {
        hasil: keputusanVerif,
        ...(terbaca !== null ? { total_terbaca: terbaca } : {}),
        ...(keputusanVerif === "perlu_review" ? { alasan: alasanVerif } : {}),
        ...(catatanVerif.trim() !== "" ? { catatan: catatanVerif.trim() } : {}),
        proof_destinations: proofDestinations,
      });
      setVerifBuka(false);
      muatUlang();
      tampilkan(
        keputusanVerif === "cocok"
          ? "Pembayaran diverifikasi. Invoice & surat jalan sedang dibuat."
          : "Pesanan ditandai perlu review.",
      );
    } catch (err) {
      setGalatVerif(pesanVerifikasi(err));
      // Verifikasi paralel sudah menyelesaikan pesanan: segarkan supaya log
      // dan dokumen terbaru tampil di halaman ini.
      if (err instanceof ApiClientError && err.code === "ORDER_ALREADY_DONE") muatUlang();
      if (err instanceof ApiClientError && err.code === "BANK_ACCOUNT_NOT_ALLOWED") muatRekeningOrder();
    } finally {
      setSibukVerif(false);
    }
  }, [id, data?.versi, keputusanVerif, alasanVerif, nominalVerif, catatanVerif, bukti, tujuanBukti, rekeningOrder, rekeningDefaultVerif, pakaiRincian, settlementManajer, bayar, split, muatUlang, muatBayar, muatRekeningOrder, tampilkan]);

  /** Produk yang benar-benar dijual ke cabang pesanan ini (matriks harga cabang). */
  const produkRevisi = useMemo(() => {
    if (!matriks || !data) return [];
    const hargaPer = new Map<string, number>();
    for (const s of matriks.sel) {
      if (s.branch_id === data.branch_id) hargaPer.set(s.product_id, s.harga - (s.express ?? 0));
    }
    return matriks.produk
      .filter((p) => p.is_active && hargaPer.has(p.id) && (p.jenis === "sertifikat") === data.is_sertifikat)
      .map((p) => ({ id: p.id, nama: p.nama, harga: hargaPer.get(p.id) ?? 0 }));
  }, [matriks, data]);

  /**
   * bukaRevisi menyiapkan modal dari keadaan bersih: daftar baris FINAL dimulai
   * dari baris produk versi berjalan (baris biaya packaging tidak dapat diedit
   * klien dan ditambahkan server sendiri).
   */
  const bukaRevisi = useCallback(() => {
    setAlasanRevisi("");
    setCatatanRevisi("");
    setProdukPilih("");
    setGalatRevisi(null);
    setGalatField({});
    setBarisRevisi(
      (data?.lines ?? [])
        .filter((l) => l.jenis !== "packaging")
        .sort((a, b) => a.line_no - b.line_no)
        .map((l, i) => ({
          kunci: `lama-${l.line_no}-${i}`,
          line_no: l.line_no,
          nama: l.nama,
          nama_instansi: l.nama_instansi ?? "",
          keterangan: l.keterangan ?? "",
          serial_number: l.serial_number,
          qty: String(l.qty),
          harga: String(l.harga_satuan),
          service_fee: l.service_fee,
        })),
    );
    setRencana({});
    kunciRevisi.current = null;
    setRevisiBuka(true);
  }, [data?.lines]);

  const ubahBaris = useCallback((kunci: string, patch: Partial<BarisRevisi>) => {
    setBarisRevisi((kini) => kini.map((b) => (b.kunci === kunci ? { ...b, ...patch } : b)));
  }, []);

  const hapusBaris = useCallback((kunci: string) => {
    setBarisRevisi((kini) => kini.filter((b) => b.kunci !== kunci));
  }, []);

  // Penghitung monoton untuk kunci baris baru. Kunci TIDAK boleh diturunkan
  // dari panjang daftar: setelah sebuah baris dihapus lalu produk yang sama
  // ditambahkan lagi, kunci lama akan terpakai ulang (duplikat) sehingga
  // ubahBaris/hapusBaris ikut mengenai baris kembarannya.
  const urutanKunciBaris = useRef(0);

  const tambahBaris = useCallback(() => {
    const p = produkRevisi.find((x) => x.id === produkPilih);
    if (!p) return;
    urutanKunciBaris.current += 1;
    const kunci = `baru-${p.id}-${urutanKunciBaris.current}`;
    setBarisRevisi((kini) => [
      ...kini,
      {
        kunci,
        line_no: 0,
        product_id: p.id,
        nama: p.nama,
        nama_instansi: "",
        keterangan: "",
        qty: "1",
        harga: String(p.harga),
      },
    ]);
    setProdukPilih("");
  }, [produkRevisi, produkPilih]);

  /**
   * kirimRevisi mengirim daftar baris FINAL ke
   * POST /api/v1/admin/orders/{id}/revise (PRD §4.3 AP-REV-01, SystemDesign.md
   * §4.5). Alasan wajib; baris lama dikirim dengan `line_no`, baris baru dengan
   * `product_id`; total dihitung ulang server, jadi klien tidak pernah mengirim
   * total maupun versi. Server tetap otoritas izin (Manager hanya bila
   * `manager_boleh_revisi` aktif).
   */
  const kirimRevisi = useCallback(async () => {
    setGalatField({});
    if (alasanRevisi.trim() === "") {
      setGalatRevisi("Alasan revisi wajib diisi.");
      setGalatField({ alasan: "alasan revisi wajib diisi" });
      return;
    }
    if (barisRevisi.length === 0) {
      setGalatRevisi("Revisi butuh minimal satu baris produk.");
      return;
    }
    const lines: Record<string, unknown>[] = [];
    for (const b of barisRevisi) {
      const qty = uraiBilanganBulat(b.qty);
      const harga = uraiBilanganBulat(b.harga);
      if (qty === null || qty < 1) {
        setGalatRevisi(`Jumlah untuk "${b.nama}" harus bilangan bulat minimal 1.`);
        return;
      }
      if (harga === null) {
        setGalatRevisi(`Harga satuan untuk "${b.nama}" harus bilangan bulat, minimal Rp0.`);
        return;
      }
      if (b.line_no === 0 && !b.nama_instansi.trim()) {
        setGalatRevisi(`Nama Instansi baris "${b.nama}" wajib diisi.`);
        return;
      }
      lines.push(
        b.line_no > 0
          ? { line_no: b.line_no, qty, harga_satuan: harga, nama_instansi: b.nama_instansi.trim(), keterangan: b.keterangan.trim() }
          : { product_id: b.product_id, nama_instansi: b.nama_instansi.trim(), keterangan: b.keterangan.trim(), qty, harga_satuan: harga },
      );
    }
    const rencanaRev = susunRencanaReversal(rencana);
    if ("galat" in rencanaRev) {
      setGalatRevisi(rencanaRev.galat);
      return;
    }
    // Satu key mewakili satu niat revisi untuk seluruh mode pembayaran.
    // Pertahankan key ketika request gagal/putus agar retry manual menerima
    // replay transaksi yang sama, termasuk bila respons 200 pertama hilang.
    kunciRevisi.current ??= buatIdempotencyKey();
    setSibukRevisi(true);
    setGalatRevisi(null);
    try {
      await api.post(
        `/admin/orders/${id}/revise`,
        {
          alasan: alasanRevisi.trim(),
          ...(catatanRevisi.trim() !== "" ? { catatan: catatanRevisi.trim() } : {}),
          lines,
          ...(rencanaRev.plan.length > 0 ? { deposit_reversals: rencanaRev.plan } : {}),
        },
        { idempotencyKey: kunciRevisi.current },
      );
      kunciRevisi.current = null;
      muatBayar();
      setRevisiBuka(false);
      muatUlang();
      muatEmail();
      tampilkan(
        "Revisi tersimpan. Invoice dan surat jalan versi baru sedang dibuat. Email invoice dikirim ke cabang dan admin penerima; proses berjalan asinkron.",
      );
    } catch (err) {
      setGalatRevisi(pesanRevisi(err));
      if (err instanceof ApiClientError) {
        setGalatField(err.fields ?? {});
        // Fail-closed 409 (dan 400 keadaan) berarti server berpindah keadaan:
        // muat ulang detail + dokumen supaya status terkini terlihat, TANPA
        // mengubah versi lokal atau mencoba ulang sendiri.
        if (err.status === 409) {
          muatUlang();
          muatEmail();
        }
      }
    } finally {
      setSibukRevisi(false);
    }
  }, [id, alasanRevisi, catatanRevisi, barisRevisi, rencana, muatUlang, muatEmail, muatBayar, tampilkan]);

  const timeline = useMemo(() => data?.timeline ?? [], [data?.timeline]);

  if (memuat && !data) {
    return (
      <>
        <PageHead title="Detail pesanan" sub="Memuat…" />
        <Card>
          <SkeletonList rows={5} />
        </Card>
      </>
    );
  }
  if ((galat && !menungguDokumen) || !data) {
    return (
      <>
        <PageHead title="Detail pesanan" sub="Tidak ditemukan" />
        <Card>
          <Notice tone="danger">{galat ?? "Pesanan tidak ditemukan."}</Notice>
          <div className={styles.row} style={{ marginTop: 16 }}>
            <Link to="/pesanan" className={styles.tautanNomor}>
              Kembali ke riwayat pemesanan
            </Link>
          </div>
        </Card>
      </>
    );
  }

  // Selisih ditampilkan live dari angka yang diketik admin; server tetap
  // menghitung ulang dari kolom generated (angka klien tidak dipercaya).
  const nominalTerbaca = parseNominal(nominalVerif);
  const selisihVerif = (nominalTerbaca ?? 0) - data.total;
  const semuaOCRTersedia = (bukti?.length ?? 0) > 0 && (bukti ?? []).every((b) => Boolean(b.ocr_at));
  const logTerbaru = [...data.verifikasi].sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
  const rekeningPerluDinilaiUlang = data.pemeriksaan_ai?.status === "perlu_diperiksa_ulang";
  const rekeningDefault = rekeningOrder?.accounts?.length === 1 ? rekeningOrder.accounts[0]?.id ?? "" : "";
  const semuaTujuanTerpilih =
    (bukti?.length ?? 0) > 0 && (bukti ?? []).every((b) => Boolean(tujuanBukti[b.id] ?? rekeningDefault));
  const estimasi = revisiBuka && !data.is_sertifikat ? estimasiTotalRevisi(barisRevisi) : null;
  const selisih = estimasi !== null && Number.isSafeInteger(data.total) &&
    Number.isSafeInteger(estimasi - data.total) ? estimasi - data.total : null;
  const alokasiDeposit = bayar?.allocations ?? [];

  return (
    <>
      <div className={detail.page}>
      <header className={detail.header} data-motion="heading">
        <div className={detail.heading}>
          <nav aria-label="Breadcrumb" className={detail.breadcrumb}>
            <Link to="/pesanan" data-uji="tautan-kembali">Riwayat pemesanan</Link>
            <span aria-hidden="true"> / </span><span>Detail pesanan</span>
          </nav>
          <div className={detail.titleRow}>
            <h1>{data.nomor || "Draft " + data.id.slice(0, 8)}</h1>
            <Badge tone={TONE_STATUS[data.status] ?? "neutral"}>
              {data.status === "submitted" ? "Dikirim" : LABEL_STATUS[data.status] ?? data.status}
            </Badge>
            {data.versi > 0 ? <Badge tone="rev">{"Revisi R" + data.versi}</Badge> : null}
            {data.is_cnc ? <Badge tone="cnc">Deposit</Badge> : null}
            {data.is_tempo ? <Badge tone="info">Tempo</Badge> : null}
            {data.is_sertifikat ? <Badge tone="neutral">Sertifikat</Badge> : null}
            {data.email_gagal ? <Badge tone="danger">Email gagal</Badge> : null}
          </div>
          <p className="muted small">{data.branch_nama}</p>
        </div>
        <div className={detail.actions}>
          {data.status === "submitted" && !data.is_tempo && peran === "superadmin" && bayar && !bayar.revision_payment_state ? (
            <Button variant="secondary" disabled={bukti === null || rekeningOrder === null} onClick={() => setConvertTempo(true)}>
              Jadikan sisa pembayaran sebagai Tempo
            </Button>
          ) : null}
          {data.status === "submitted" && !data.is_tempo && bolehVerif ? <>
            <Button variant="secondary" className={detail.reviewAction} disabled={sibukVerif}
              onClick={() => { bukaVerifikasi(); setKeputusanVerif("perlu_review"); }}>Tinjau bukti</Button>
              <Button
                variant="primary"
                icon="check-circle"
                onClick={bukaVerifikasi}
                disabled={sibukVerif}
                data-uji="buka-verifikasi"
              >
                Verifikasi
              </Button>

          </> : null}
          {(data.status === "done" || data.status === "approved_unpaid") && bolehRev ? (
              <Button
                variant="secondary"
                icon="pencil-simple"
                onClick={bukaRevisi}
                data-uji="buka-revisi"
              >
                Revisi invoice
              </Button>
          ) : null}
        </div>
      </header>
      <div className={detail.content}>
        <section className={detail.summary} aria-label="Ringkasan pesanan">
          <dl className={detail.metrics}>
            <div><dt>Total pesanan</dt><dd className={detail.total}>{rupiah.format(data.total)}</dd></div>
            <div><dt>{data.status === "draft" ? "Dibuat" : "Tanggal pesanan"}</dt><dd>{tanggalSingkat(data.tanggal ?? data.created_at)}</dd></div>
            <div><dt>Jumlah unit</dt><dd>{data.jumlah_item} pcs</dd></div>
            {data.status !== "draft" ? (
              <div><dt>Status verifikasi</dt><dd>
                <Badge tone={TONE_VERIF[data.verif_status] ?? "neutral"}>
                  {LABEL_VERIF[data.verif_status] ?? data.verif_status}
                </Badge>
                {data.alasan_review ? <p className={detail.reviewReason}>{LABEL_ALASAN[data.alasan_review] ?? data.alasan_review}</p> : null}
              </dd></div>
            ) : null}
          </dl>
          {data.is_tempo && data.tempo_due_date ? (
            <p className={detail.due}>
              {rupiah.format(data.tempo_paid_amount ?? 0)} terbayar · Jatuh tempo {tanggalSingkat(data.tempo_due_date)}
            </p>
          ) : null}
          <a className={detail.paymentJump} href="#pembayaran-admin">Ke pembayaran dan bukti</a>
        </section>
        <OrderProgress order={data} />
        <div className={detail.columns}>
          <div className={detail.primary}>
            <div className={detail.tabCard} data-motion="surface">
              <OrderTabs value={tab} onChange={setTab} />
              <div role="tabpanel" id="order-panel-rincian" aria-labelledby="order-tab-rincian" hidden={tab !== "rincian"} tabIndex={0}>
                <div className={detail.items}><OrderItems lines={data.lines} showSerial /></div>
                <section className={detail.section}>
                  <CardHead title="Informasi cabang" />
                  <dl className={detail.contact}>
                    <div><dt>Kepala cabang</dt><dd>{data.branch_kepala || "Belum tercatat"}</dd></div>
                    <div><dt>Email cabang</dt><dd>{data.branch_email || "Belum tercatat"}</dd></div>
                  </dl>
                  {data.catatan ? <div className={detail.branchNote}>
                    <div className="muted small">Catatan cabang</div>
                    <p>{data.catatan}</p>
                  </div> : null}
                </section>


              </div>
              <div role="tabpanel" id="order-panel-dokumen" aria-labelledby="order-tab-dokumen" hidden={tab !== "dokumen"} tabIndex={0}>
          <section className={detail.section}>
            <CardHead
              title="Dokumen"
              tools={
                data.status === "done" || data.status === "approved_unpaid" ? (
                  <Button
                    variant="secondary"
                    icon="arrows-clockwise"
                    onClick={buatDokumen}
                    disabled={sibukDokumen}
                  >
                    {sibukDokumen ? "Memproses…" : "Buat dokumen"}
                  </Button>
                ) : undefined
              }
            />
            {menungguDokumen ? (
              <Notice tone={galat || koneksiDokumenTerputus ? "warning" : "info"}>
                <span role="status">{galat
                  ? "Status dokumen belum dapat dimuat. Muat ulang status untuk mencoba lagi."
                  : koneksiDokumenTerputus
                  ? "Koneksi realtime terputus. Sistem mencoba menyambungkan kembali; pembuatan dokumen tetap berjalan."
                  : "Invoice dan surat jalan sedang dibuat otomatis. Daftar dokumen akan langsung diperbarui saat dokumen siap."}</span>
                {galat || koneksiDokumenTerputus ? (
                  <Button variant="secondary" onClick={muatUlang}>Muat ulang status</Button>
                ) : null}
              </Notice>
            ) : null}
            {data.dokumen.length === 0 ? (menungguDokumen ? null : (
              <p className="muted small">Belum ada dokumen. Invoice &amp; surat jalan lahir setelah verifikasi.</p>
            )) : (
              <ul className={styles.daftarPolos}>
                {data.dokumen.map((d) => (
                  <li key={d.id} className={detail.document}>
                    <div>
                      <strong>{LABEL_DOKUMEN[d.jenis] ?? d.jenis}</strong>
                      <p className="muted small">{`Versi R${d.versi} · ${formatWaktu(d.created_at)}`}</p>
                    </div>
                    <Button variant="secondary" icon="download-simple" onClick={() => unduhDokumen(d)}>
                      Unduh
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </section>


              </div>
              <div role="tabpanel" id="order-panel-riwayat" aria-labelledby="order-tab-riwayat" hidden={tab !== "riwayat"} tabIndex={0}>
          <section className={detail.section}>
            <CardHead title="Riwayat pesanan" tools={<span className="muted small">{`${timeline.length} peristiwa`}</span>} />
            {timeline.length === 0 ? (
              <p className="muted small">Belum ada peristiwa.</p>
            ) : (
              <ol className={styles.timeline}>
                {timeline.map((e, i) => (
                  <li key={`${e.at}-${i}`}>
                    <span className="muted small">{formatWaktu(e.at)}</span>
                    <div>{e.teks}</div>
                  </li>
                ))}
              </ol>
            )}
          </section>

          <section className={detail.section}>
            <CardHead title="Log verifikasi" />
            {data.verifikasi.length === 0 ? (
              <p className="muted small">Belum ada verifikasi.</p>
            ) : (
              <Table stack="wide" caption="Log verifikasi pesanan">
                <thead>
                  <tr>
                    <th scope="col">Metode</th>
                    <th scope="col" className="num">
                      Total pesanan
                    </th>
                    <th scope="col" className="num">
                      Terbaca
                    </th>
                    <th scope="col" className="num">
                      Selisih
                    </th>
                    <th scope="col">Hasil</th>
                    <th scope="col">Oleh</th>
                  </tr>
                </thead>
                <tbody>
                  {data.verifikasi.map((v) => (
                    <tr key={v.id}>
                      <td>{v.metode}</td>
                      <td className="num tabular">{rupiah.format(v.total_pesanan)}</td>
                      <td className="num tabular">{rupiah.format(v.total_terbaca)}</td>
                      <td className="num tabular">{rupiah.format(v.selisih)}</td>
                      <td>
                        <Badge tone={TONE_VERIF[v.hasil] ?? "neutral"}>{LABEL_VERIF[v.hasil] ?? v.hasil}</Badge>
                        {v.alasan ? <div className="small muted">{LABEL_ALASAN[v.alasan] ?? v.alasan}</div> : null}
                      </td>
                      <td>
                        {v.admin_nama || "AI"}
                        <div className="muted small">{formatWaktu(v.created_at)}</div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </section>


              </div>
              <div role="tabpanel" id="order-panel-email" aria-labelledby="order-tab-email" hidden={tab !== "email"} tabIndex={0}>
          <section className={detail.section}>
            <CardHead title="Riwayat email" />
            {(emails ?? []).length === 0 ? (
              <p className="muted small">Belum ada email untuk pesanan ini.</p>
            ) : (
              <ul className={styles.daftarPolos}>
                {(emails ?? []).map((e) => (
                  <li key={e.id}>
                    <div className={styles.row} style={{ justifyContent: "space-between" }}>
                      <span>{LABEL_EMAIL[e.jenis] ?? e.jenis}</span>
                      <Badge tone={TONE_EMAIL[e.status] ?? "neutral"}>{e.status}</Badge>
                    </div>
                    <div className="muted small">{`${e.to_addr.join(", ")} · percobaan ${e.attempts}`}</div>
                    {e.last_error ? <div className="small" style={{ color: "var(--danger-fg)" }}>{e.last_error}</div> : null}
                    {e.status === "failed" && e.jenis !== "reset_password" && e.jenis !== "undangan_admin" ? (
                      <Button
                        variant="ghost"
                        disabled={sibukEmail === e.jenis}
                        onClick={() => void kirimUlang(e.jenis)}
                      >
                        {sibukEmail === e.jenis ? "Mengirim…" : "Kirim ulang"}
                      </Button>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </section>

              </div>
            </div>
          </div>
          <aside className={detail.secondary} id="pembayaran-admin" aria-label="Pembayaran dan bukti" tabIndex={-1}>
          {manajer && pembayaranManajer?.deposit_approved ? (
            <Card>
              <div className={detail.depositApproved}>
                <span>Deposit disetujui</span>
                <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                  <path d="m5 12 4 4L19 6" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </div>
            </Card>
          ) : null}
          {!manajer && bayar ? (
            <PanelPembayaranAdmin
              orderId={id}
              pembayaran={bayar}
              bolehAlokasi={!data.is_tempo}
              onBerubah={() => {
                muatBayar();
                muatUlang();
              }}
            />
          ) : null}
          <Card>
            <CardHead title="Bukti transfer" tools={<Badge tone="neutral">{`${(bukti ?? []).length} berkas`}</Badge>} />
            {(bukti ?? []).length === 0 ? (
              <p className="muted small">Belum ada bukti transfer.</p>
            ) : (
              <ul className={detail.proofs}>
                {(bukti ?? []).map((b) => (
                  <li key={b.id}>
                    <div>
                      <div className={detail.proofName}>{b.nama_file}</div>
                      {b.ocr_at ? <div className={detail.proofOCR}>
                        <span>{b.ocr_bank || "Bank belum terbaca"} · hasil OCR</span>
                        <strong>{b.ocr_nominal == null ? "Nominal belum terbaca" : rupiah.format(b.ocr_nominal)}</strong>
                        <span>Rekening tujuan ••••{b.ocr_rek_akhir || "—"} · {b.ocr_tanggal || "Tanggal belum terbaca"}</span>
                        <span>Keyakinan {Math.round((b.ocr_confidence ?? 0) * 100)}%</span>
                      </div> : null}
                      <div className="muted small">
                        {b.uploaded_by_kind === "admin"
                          ? `Diunggah admin: ${b.uploaded_by_nama || "—"}`
                          : "Diunggah cabang"}
                      </div>
                    </div>
                    <Button variant="ghost" icon="magnifying-glass-plus" onClick={() => void bukaBukti(b).catch((err) => tampilkan(pesanGalat(err)))}>
                      Zoom
                    </Button>
                  </li>
                ))}
              </ul>
            )}
            {data.status !== "draft" ? (
              <form onSubmit={(e) => void unggahBukti(e)} className={detail.proofForm}>
                {galatBukti ? <Notice tone="danger">{galatBukti}</Notice> : null}
                <Field label="Tambah bukti atas nama cabang" htmlFor="bukti-admin">
                  <Input
                    id="bukti-admin"
                    type="file"
                    accept="image/jpeg,image/png,application/pdf"
                    multiple
                    onChange={(e) => setBerkasBukti(Array.from(e.target.files ?? []))}
                  />
                </Field>
                <Button type="submit" variant="secondary" disabled={sibukBukti || berkasBukti.length === 0}>
                  {sibukBukti ? "Mengunggah…" : "Unggah bukti tambahan"}
                </Button>
              </form>
            ) : null}
          </Card>

          {data.status === "submitted" && !data.is_tempo ? (
            <Card className={data.pemeriksaan_ai?.status === "cocok" ? detail.aiMatch : detail.ai}>
              <CardHead title="Pemeriksaan bukti oleh AI" />
              <div className={styles.row} style={{ alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                <Badge tone={TONE_AI[data.pemeriksaan_ai?.status ?? "belum_diperiksa"]}>
                  {data.pemeriksaan_ai?.status === "belum_diperiksa" && rekeningOrder?.ai_active === false
                    ? "AI nonaktif — periksa manual"
                    : LABEL_AI[data.pemeriksaan_ai?.status ?? "belum_diperiksa"]}
                </Badge>
                {data.pemeriksaan_ai?.diperiksa_at ? (
                  <span className="muted small">{formatWaktu(data.pemeriksaan_ai.diperiksa_at)}</span>
                ) : null}
              </div>
              <p className="muted small" style={{ marginTop: 12 }}>
                Hasil AI adalah pemeriksaan awal bukti. Pesanan tetap menunggu verifikasi sampai admin menyetujui pembayaran.
              </p>
              {data.pemeriksaan_ai?.hasil ? (
                <div className={styles.metaGrid} style={{ marginTop: 12 }}>
                  <div><div className="muted small">Nominal terbaca</div><strong>{data.pemeriksaan_ai.total_terbaca == null ? "Tidak terbaca" : rupiah.format(data.pemeriksaan_ai.total_terbaca)}</strong></div>
                  <div><div className="muted small">Bukti diperiksa</div><strong>{data.pemeriksaan_ai.jumlah_bukti ?? 0}</strong></div>
                  <div><div className="muted small">Keyakinan terendah</div><strong>{Math.round((data.pemeriksaan_ai.keyakinan_terendah ?? 0) * 100)}%</strong></div>
                  {data.pemeriksaan_ai.alasan ? <div><div className="muted small">Perlu ditinjau</div><strong>{LABEL_ALASAN[data.pemeriksaan_ai.alasan] ?? data.pemeriksaan_ai.alasan}</strong></div> : null}
                </div>
              ) : null}
              {data.pemeriksaan_ai?.catatan ? <p className="small" style={{ marginTop: 12 }}>{data.pemeriksaan_ai.catatan}</p> : null}
              {rekeningPerluDinilaiUlang ? <Notice tone="warning">Hasil AI sebelumnya tidak lagi berlaku karena data bukti, pesanan, atau rekening berubah. Periksa ulang sebelum mengambil keputusan.</Notice> : null}
            </Card>
          ) : null}
          <Card>
            <CardHead title="Catatan internal" />
            <p className="muted small" style={{ marginBottom: 8 }}>
              Hanya terlihat admin Pusat; portal cabang tidak pernah menerimanya.
            </p>
            <form onSubmit={(e) => void simpanCatatan(e)}>
              {galatCatatan ? <Notice tone="danger">{galatCatatan}</Notice> : null}
              <Field label="Note admin" htmlFor="catatan-internal">
                <Textarea
                  id="catatan-internal"
                  value={nilaiCatatan}
                  maxLength={2000}
                  placeholder="Catatan internal untuk tim Pusat"
                  onChange={(e) => {
                    setTersentuh(true);
                    setCatatan(e.target.value);
                  }}
                />
              </Field>
              <Button type="submit" variant="secondary" disabled={sibukCatatan || nilaiCatatan.trim() === ""}>
                {sibukCatatan ? "Menyimpan…" : "Simpan catatan"}
              </Button>
            </form>
          </Card>

          {data.status === "submitted" && data.is_tempo && bolehVerif ? <Card>
            <CardHead title="Persetujuan Tempo" />
            <p>Setelah disetujui, dokumen diterbitkan dan sisa pembayaran tercatat di Tagihan Tempo.</p>
            <Button variant="primary" block disabled={sibukTempo} onClick={()=>void setujuiTempo()}>{sibukTempo?"Memproses…":"Setujui (tempo)"}</Button>
          </Card> : null}
          {data.status === "submitted" && !data.is_tempo && bolehVerif ? (
            <Card>
              <CardHead title="Verifikasi pembayaran" />
              {rekeningPerluDinilaiUlang ? (
                <Notice tone="warning">Rekening perlu dinilai ulang karena kebijakan cabang telah berubah.</Notice>
              ) : null}
              {(rekeningOrder?.accounts?.length ?? 0) === 0 ? (
                <Notice tone="danger">
                  Cabang tidak mempunyai rekening efektif. Approval ditolak; minta Superadmin memperbaiki assignment.
                </Notice>
              ) : null}
              <p className="muted small" style={{ marginBottom: 8 }}>
                Setelah disetujui, pesanan menjadi Selesai dan invoice &amp; surat jalan dibuat lalu
                dikirim otomatis.
              </p>
              <div className={styles.row} style={{ justifyContent: "space-between" }}>
                <span className="muted small">Total pesanan</span>
                <strong className="tabular">{rupiah.format(data.total)}</strong>
              </div>
              <Button
                variant="secondary"
                block
                onClick={() => void nilaiUlangRekening()}
                disabled={sibukNilaiUlang || rekeningOrder?.ai_active !== true || !semuaOCRTersedia}
              >
                {sibukNilaiUlang ? "Mengantrekan…" : "Nilai ulang rekening"}
              </Button>
              {rekeningOrder?.ai_active === false ? (
                <p className="muted small">Nilai ulang tidak tersedia karena AI/OCR sedang dinonaktifkan.</p>
              ) : !semuaOCRTersedia ? (
                <p className="muted small">Nilai ulang tersedia setelah seluruh bukti mempunyai hasil OCR tersimpan.</p>
              ) : null}
              {galatVerif && !verifBuka ? <Notice tone="danger">{galatVerif}</Notice> : null}
            </Card>
          ) : null}

          </aside>
        </div>
      </div>
      </div>

      <Modal
        open={zoom !== null}
        title={zoom?.nama ?? "Bukti transfer"}
        onClose={() => setZoom(null)}
        wide
        footer={
          <Button variant="secondary" onClick={() => setZoom(null)}>
            Tutup
          </Button>
        }
      >
        {zoom ? (
          zoom.url && /\.(png|jpe?g)$/i.test(zoom.nama) ? (
            <img src={zoom.url} alt={`Pratinjau ${zoom.nama}`} style={{ maxWidth: "100%", borderRadius: 12 }} />
          ) : (
            <p className="small">
              Pratinjau PDF tidak ditampilkan di modal. Buka tautan berikut:
              <br />
              <a href={zoom.url} target="_blank" rel="noreferrer">
                {zoom.nama}
              </a>
            </p>
          )
        ) : null}
      </Modal>

      {convertTempo && bayar ? <TempoConversion orderID={id} total={data.total} deposit={bayar.committed_deposit}
        proofs={bukti ?? []} accounts={rekeningOrder?.accounts ?? []} onClose={() => setConvertTempo(false)}
        onSaved={() => { setConvertTempo(false); muatUlang(); muatEmail(); tampilkan("Sisa pembayaran tercatat di Tagihan Tempo."); }} /> : null}
      <Modal
        open={verifBuka}
        title="Verifikasi pembayaran"
        onClose={() => {
          if (!sibukVerif) setVerifBuka(false);
        }}
        footer={
          <>
            <Button variant="secondary" onClick={() => setVerifBuka(false)} disabled={sibukVerif}>
              Batal
            </Button>
            <Button
              variant={keputusanVerif === "cocok" ? "primary" : "secondary"}
              onClick={() => void kirimVerifikasi()}
              disabled={
                sibukVerif ||
                (keputusanVerif === "cocok" &&
                  ((pakaiRincian || settlementManajer)
                    ? (bukti?.length ?? 0) > 0 && !semuaTujuanTerpilih
                    : !semuaTujuanTerpilih || (rekeningOrder?.accounts?.length ?? 0) === 0))
              }
              data-uji="kirim-verifikasi"
            >
              {sibukVerif
                ? "Mengirim…"
                : keputusanVerif === "cocok"
                  ? "Setujui & selesaikan"
                  : "Tandai perlu review"}
            </Button>
          </>
        }
      >
        <p className="muted small">
          {data.nomor ? `Pesanan ${data.nomor} · ` : ""}
          {data.branch_nama}
        </p>
        <div className={styles.row} style={{ justifyContent: "space-between", margin: "8px 0" }}>
          <span className="muted small">Total pesanan</span>
          <strong className="tabular" data-uji="total-verifikasi">
            {rupiah.format(data.total)}
          </strong>
        </div>
        {(bukti?.length ?? 0) === 0 && (wajibRincian || settlementManajer) ? (
          <Notice tone="info">Pesanan dibayar dari saldo deposit cabang; tidak ada bukti transfer untuk dipetakan.</Notice>
        ) : (bukti?.length ?? 0) === 0 ? (
          <Notice tone="danger">Pesanan belum mempunyai bukti pembayaran untuk dipetakan.</Notice>
        ) : (
          <Table stack="narrow" caption="Tujuan rekening per bukti">
            <thead>
              <tr>
                <th scope="col">Bukti / OCR</th>
                <th scope="col">Hasil allowlist terakhir</th>
                <th scope="col">Rekening efektif</th>
              </tr>
            </thead>
            <tbody>
              {(bukti ?? []).map((b) => {
                const hasil = logTerbaru?.destination_results?.find((d) => d.payment_proof_id === b.id);
                return (
                  <tr key={b.id}>
                    <td>
                      <b>{b.nama_file}</b>
                      <div className="muted small">
                        {b.ocr_at
                          ? `${b.ocr_bank || "Bank tak terbaca"} · digit akhir ${b.ocr_rek_akhir || "—"} · keyakinan ${Math.round((b.ocr_confidence ?? 0) * 100)}%`
                          : "Belum ada hasil OCR"}
                      </div>
                    </td>
                    <td>{labelStatusRekening(hasil?.status)}</td>
                    <td>
                      <Select
                        aria-label={`Rekening tujuan ${b.nama_file}`}
                        value={tujuanBukti[b.id] ?? rekeningDefault}
                        onChange={(e) => setTujuanBukti((lama) => ({ ...lama, [b.id]: e.target.value }))}
                      >
                        <option value="">Pilih rekening</option>
                        {(rekeningOrder?.accounts ?? []).map((r) => (
                          <option key={r.id} value={r.id}>
                            {`${r.bank} · ${r.display_nomor} · ${r.nama_pemilik}`}
                          </option>
                        ))}
                      </Select>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
        {keputusanVerif === "cocok" && settlementManajer ? (
          <section aria-label="Nominal bukti transfer">
            {(bukti ?? []).map((b, indeks) => (
              <Field key={b.id} label={`Nominal transfer · ${b.nama_file}`} htmlFor={`nominal-transfer-${indeks}`}>
                <Input
                  id={`nominal-transfer-${indeks}`}
                  inputMode="numeric"
                  value={split[b.id]?.approved ?? ""}
                  onChange={(e) => setSplit((lama) => ({ ...lama, [b.id]: { approved: e.target.value, applied: "" } }))}
                />
              </Field>
            ))}
          </section>
        ) : null}
        {keputusanVerif === "cocok" && !manajer && bayar ? (
          pakaiRincian ? (
            <RincianSettlement
              pembayaran={bayar}
              bukti={bukti ?? []}
              split={split}
              onSplit={(proofId, patch) =>
                setSplit((lama) => ({ ...lama, [proofId]: { ...(lama[proofId] ?? { approved: "", applied: "" }), ...patch } }))
              }
              superadmin={peran === "superadmin"}
            />
          ) : (
            <Button variant="secondary" onClick={() => setRincianManual(true)} data-uji="rincian-per-bukti">
              Rincian per bukti (lebih bayar ke deposit)
            </Button>
          )
        ) : null}
        <Field
          label="Keputusan"
          htmlFor="verif-keputusan"
          hint="Setujui menyelesaikan pesanan dan mengirim invoice/surat jalan. Perlu review menandai sub-status; pesanan tetap Submitted."
        >
          <Select
            id="verif-keputusan"
            value={keputusanVerif}
            onChange={(e) => setKeputusanVerif(e.target.value as KeputusanVerifikasi)}
          >
            <option value="cocok">Setujui (pesanan selesai)</option>
            <option value="perlu_review">Tandai perlu review</option>
          </Select>
        </Field>
        {!(keputusanVerif === "cocok" && settlementManajer) ? <>
        <Field
          label="Nominal di bukti transfer"
          htmlFor="verif-nominal"
          hint="Kosongkan bila bukti tidak terbaca atau pesanan dibayar penuh dari deposit. Selisih = nominal terbaca − total pesanan."
        >
          <Input
            id="verif-nominal"
            inputMode="numeric"
            placeholder="Contoh: 200000"
            value={nominalVerif}
            onChange={(e) => setNominalVerif(e.target.value)}
          />
        </Field>
        <div className={styles.row} style={{ justifyContent: "space-between", margin: "4px 0 12px" }}>
          <span className="muted small">Selisih</span>
          <span
            className="tabular"
            data-uji="selisih-verifikasi"
            style={selisihVerif === 0 ? undefined : { color: "var(--danger-fg)" }}
          >
            {nominalTerbaca === null ? "—" : rupiah.format(selisihVerif)}
          </span>
        </div>
        </> : null}
        {keputusanVerif === "perlu_review" ? (
          <Field label="Alasan review" htmlFor="verif-alasan">
            <Select id="verif-alasan" value={alasanVerif} onChange={(e) => setAlasanVerif(e.target.value)}>
              {PILIHAN_ALASAN.map((a) => (
                <option key={a} value={a}>
                  {LABEL_ALASAN[a]}
                </option>
              ))}
            </Select>
          </Field>
        ) : null}
        <Field
          label="Catatan verifikasi"
          htmlFor="verif-catatan"
          hint="Opsional. Ikut tercatat di log verifikasi dan timeline pesanan."
        >
          <Textarea
            id="verif-catatan"
            maxLength={2000}
            placeholder="Contoh: selisih ditutup transfer susulan"
            value={catatanVerif}
            onChange={(e) => setCatatanVerif(e.target.value)}
          />
        </Field>
        {galatVerif ? <Notice tone="danger">{galatVerif}</Notice> : null}
      </Modal>

      <Modal
        open={revisiBuka}
        title="Revisi invoice"
        onClose={() => {
          if (!sibukRevisi) setRevisiBuka(false);
        }}
        wide
        footer={
          <>
            <Button variant="secondary" onClick={() => setRevisiBuka(false)} disabled={sibukRevisi}>
              Batal
            </Button>
            <Button
              variant="primary"
              onClick={() => void kirimRevisi()}
              disabled={sibukRevisi}
              data-uji="kirim-revisi"
            >
              {sibukRevisi ? "Menyimpan…" : "Simpan revisi"}
            </Button>
          </>
        }
      >
        {galatRevisi ? <div ref={pesanGalatRevisi} tabIndex={-1} className={revisi.error}><Notice tone="danger">{galatRevisi}</Notice></div> : null}
        <section className={revisi.summary} aria-label="Ringkasan revisi">
          <div className={revisi.summaryHead}>
            <div>
              <strong>{data.nomor ? `Pesanan ${data.nomor}` : "Pesanan"}</strong>
              <p>{data.branch_nama}</p>
            </div>
            <span className={revisi.version}>{`Versi R${data.versi} ke R${data.versi + 1}`}</span>
          </div>
          <dl className={revisi.totals}>
            <div><dt>Total saat ini</dt><dd>{rupiah.format(data.total)}</dd></div>
            {data.is_sertifikat ? null : <>
              <div><dt>Estimasi total baru</dt><dd>{estimasi === null ? "Belum tersedia" : rupiah.format(estimasi)}</dd></div>
              <div><dt>Selisih estimasi</dt><dd>{selisih === null ? "Belum tersedia" : `${selisih > 0 ? "+" : ""}${rupiah.format(selisih)}`}</dd></div>
            </>}
          </dl>
          <p>{data.is_sertifikat
            ? "Harga Sertifikat Rp0. Biaya packaging ditambahkan otomatis saat revisi disimpan."
            : "Estimasi mengikuti jumlah, harga, dan biaya layanan yang tampil. Total final dihitung saat revisi disimpan."}</p>
        </section>

        <section className={revisi.section} aria-labelledby="revisi-item">
          <header className={revisi.sectionHead}>
            <h3 id="revisi-item">Item invoice baru</h3>
            <p>Edit, tambah, atau hapus item. Hanya item dalam daftar ini yang masuk ke invoice baru.</p>
          </header>
          {barisRevisi.length === 0 ? (
            <p className={revisi.empty}>Daftar item kosong. Tambahkan minimal satu produk untuk menyimpan revisi.</p>
          ) : (
            <ul className={revisi.items} role="list">
              {barisRevisi.map((b, index) => {
                const fieldID = `revisi-item-${b.kunci}`;
                return (
                  <li key={b.kunci} className={revisi.item}>
                    <header className={revisi.itemHead}>
                      <div>
                        <div className={revisi.itemTitle}>
                          <strong>{b.nama}</strong>
                          {b.line_no === 0 ? <Badge tone="rev">Baru</Badge> : null}
                        </div>
                        {b.serial_number ? <p>{`Serial ${b.serial_number}`}</p> : null}
                      </div>
                      <Button variant="ghost" className={revisi.remove} aria-label={`Hapus ${b.nama}`}
                        onClick={() => hapusBaris(b.kunci)} disabled={sibukRevisi}>
                        Hapus
                      </Button>
                    </header>
                    <div className={revisi.fields}>
                      <Field label="Nama Instansi" htmlFor={`${fieldID}-instansi`} className={revisi.instansi}>
                        <Input id={`${fieldID}-instansi`} aria-label={`Nama Instansi ${b.nama} baris ${index + 1}`}
                          maxLength={160} value={b.nama_instansi} disabled={sibukRevisi}
                          onChange={(e) => ubahBaris(b.kunci, { nama_instansi: e.target.value })} />
                      </Field>
                      <Field label="Jumlah (pcs)" htmlFor={`${fieldID}-qty`}>
                        <Input id={`${fieldID}-qty`} aria-label={`Jumlah (pcs) ${b.nama}`}
                          inputMode="numeric" value={b.qty} disabled={sibukRevisi}
                          onChange={(e) => ubahBaris(b.kunci, { qty: e.target.value })} />
                      </Field>
                      <Field label="Harga satuan (Rp)" htmlFor={`${fieldID}-harga`}>
                        <Input id={`${fieldID}-harga`} aria-label={`Harga satuan (Rp) ${b.nama}`}
                          inputMode="numeric" value={b.harga} disabled={sibukRevisi} readOnly={data.is_sertifikat}
                          onChange={(e) => ubahBaris(b.kunci, { harga: e.target.value })} />
                      </Field>
                      <Field label="Keterangan (opsional)" htmlFor={`${fieldID}-ket`} className={revisi.itemNote}>
                        <Input id={`${fieldID}-ket`} aria-label={`Keterangan (opsional) ${b.nama}`}
                          maxLength={250} value={b.keterangan} disabled={sibukRevisi}
                          onChange={(e) => ubahBaris(b.kunci, { keterangan: e.target.value })} />
                      </Field>
                    </div>
                    {b.service_fee ? <p>{`Biaya layanan per baris ${rupiah.format(b.service_fee)}`}</p> : null}
                  </li>
                );
              })}
            </ul>
          )}
          {galatField.lines || galatField.pesanan ? (
            <Notice tone="danger">{galatField.lines ?? galatField.pesanan}</Notice>
          ) : null}
          <div className={revisi.add}>
            <Field label="Tambah produk" htmlFor="revisi-produk">
              <Select id="revisi-produk" value={produkPilih} onChange={(e) => setProdukPilih(e.target.value)}
                disabled={sibukRevisi || memuatMatriks || Boolean(galatMatriks) || produkRevisi.length === 0}>
                <option value="">Pilih produk cabang</option>
                {produkRevisi.map((p) => <option key={p.id} value={p.id}>{`${p.nama} · ${rupiah.format(p.harga)}`}</option>)}
              </Select>
            </Field>
            <Button variant="secondary" icon="plus" onClick={tambahBaris}
              disabled={sibukRevisi || memuatMatriks || Boolean(galatMatriks) || produkPilih === ""}>
              Tambah baris
            </Button>
          </div>
          {memuatMatriks ? <p role="status">Memuat produk cabang…</p> : galatMatriks ? (
            <div className={revisi.productError}>
              <p role="status">Produk cabang gagal dimuat. {galatMatriks}</p>
              <Button variant="secondary" onClick={muatMatriks} disabled={sibukRevisi}>Muat ulang produk</Button>
            </div>
          ) : produkRevisi.length === 0 ? <p>Tidak ada produk dengan harga aktif untuk cabang ini.</p> : (
            <p>Item yang ditambahkan mendapat nomor serial baru. Item yang dipertahankan tetap memakai nomor serialnya.</p>
          )}
        </section>

        {!manajer && alokasiDeposit.some((alokasi) => alokasi.active_amount > 0) ? (
          <section className={revisi.section} aria-labelledby="revisi-deposit">
            <h3 id="revisi-deposit">Pengembalian Deposit</h3>
            <IsianRencanaReversal
              alokasi={alokasiDeposit}
              rencana={rencana}
              disabled={sibukRevisi}
              onRencana={(alokasiId, patch) =>
                setRencana((lama) => ({ ...lama, [alokasiId]: { ...(lama[alokasiId] ?? { nominal: "", alasan: "" }), ...patch } }))
              }
            />
          </section>
        ) : null}

        <section className={revisi.section} aria-labelledby="revisi-perubahan">
          <h3 id="revisi-perubahan">Alasan dan catatan</h3>
          <Field label="Alasan revisi" htmlFor="revisi-alasan"
            hint="Wajib diisi. Alasan tersimpan di riwayat pesanan dan log audit." error={galatField.alasan}>
            <Textarea id="revisi-alasan" maxLength={500} rows={2} placeholder="Contoh: harga satuan perlu dikoreksi"
              value={alasanRevisi} disabled={sibukRevisi} onChange={(e) => setAlasanRevisi(e.target.value)} />
          </Field>
          <Field label="Catatan revisi (opsional)" htmlFor="revisi-catatan">
            <Textarea id="revisi-catatan" maxLength={2000} rows={2} value={catatanRevisi} disabled={sibukRevisi}
              onChange={(e) => setCatatanRevisi(e.target.value)} />
          </Field>
          <p>Setelah disimpan, invoice baru dibuat dengan nomor yang sama. PDF versi sebelumnya tetap tersedia di tab Dokumen.</p>
        </section>
      </Modal>
    </>
  );
}
