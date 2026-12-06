import { useEffect, useRef, useState, type FormEvent, type ReactElement } from "react";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";

import { ApiClientError, api } from "@grahita/api-client";
import {
  Badge,
  Button,
  Card,
  CardHead,
  EmptyState,
  Field,
  Input,
  Notice,
  SkeletonList,
  Table,
} from "@grahita/ui";

import { useApi } from "../useApi";
import styles from "./branch-workspace.module.css";

/**
 * Riwayat invoice di menu Pesanan (PRD §3.8, §3.10 CP-ORD-10).
 *
 * Daftar riwayat invoice cabang SESI dari GET /api/v1/invoices: nomor,
 * tanggal, total, versi (versi lama tetap tampil setelah revisi), dan tombol
 * unduh PDF.
 *
 * Unduhan TIDAK memakai URL berkas langsung: klik tombol meminta presigned URL
 * berumur pendek dari `GET /api/v1/documents/{id}/download` lalu membukanya —
 * kunci object storage tidak pernah sampai ke klien (F1-17, SystemDesign.md §8).
 * Tombol unduh hanya aktif bila server menandai `dapat_diunduh`; invoice yang
 * belum disetujui (masih Submitted) atau yang dokumennya belum dirender tampil
 * tanpa PDF, dan API memang menjawab 404 untuk dokumen yang tidak ada.
 *
 * Filter periode disimpan di URL search param (`?dari=&sampai=`) supaya bisa
 * di-bookmark dan di-share (SystemDesign.md §7.2).
 */

export interface Invoice {
  order_id: string;
  nomor: string;
  tanggal?: string;
  status: "submitted" | "approved_unpaid" | "done";
  versi: number;
  is_cnc: boolean;
  is_tempo?: boolean;
  total: number;
  jumlah_item: number;
  dokumen_id?: string;
  versi_dokumen: number | null;
  ukuran_byte: number;
  terbaru: boolean;
  dapat_diunduh: boolean;
}

/** TautanDokumen adalah presigned URL berumur pendek dari domain dokumen. */
export interface TautanDokumen {
  url: string;
  expires_in: number;
  nama_file: string;
  mime_type: string;
}

const rupiah = new Intl.NumberFormat("id-ID", {
  style: "currency",
  currency: "IDR",
  maximumFractionDigits: 0,
});

/** tanggalWIB menampilkan tanggal bisnis (YYYY-MM-DD) tanpa menggeser harinya. */
function tanggalWIB(tanggal?: string): string {
  if (!tanggal) return "—";
  const t = new Date(`${tanggal}T00:00:00`);
  if (Number.isNaN(t.getTime())) return tanggal;
  return t.toLocaleDateString("id-ID", { day: "2-digit", month: "short", year: "numeric" });
}

function galatPesan(err: unknown): string {
  if (err instanceof ApiClientError) return err.message;
  return "Tidak bisa menyelesaikan permintaan. Coba lagi.";
}

/** sukuQuery menyusun string query dari filter periode yang terisi. */
export function sukuQuery(dari?: string, sampai?: string): string {
  const p = new URLSearchParams();
  if (dari) p.set("dari", dari);
  if (sampai) p.set("sampai", sampai);
  const s = p.toString();
  return s ? `?${s}` : "";
}

/** labelVersi menjelaskan satu baris dokumen invoice (asli/revisi/versi lama). */
function labelVersi(inv: Invoice): ReactElement {
  if (inv.versi_dokumen === null) {
    return <span className="muted">Belum terbit</span>;
  }
  return (
    <>
      {inv.versi_dokumen === 0 ? (
        <span className="muted small">Asli</span>
      ) : (
        <Badge tone="rev">Revisi {inv.versi_dokumen}</Badge>
      )}
      {!inv.terbaru ? <span className="muted small"> versi lama</span> : null}
    </>
  );
}

function useUnduhInvoice() {
  const [galatUnduh, setGalatUnduh] = useState<string | null>(null);
  const [mengunduh, setMengunduh] = useState<string | null>(null);

  async function unduh(id: string) {
    setGalatUnduh(null);
    setMengunduh(id);
    try {
      const tautan = await api.get<TautanDokumen>(`/documents/${id}/download`);
      window.open(tautan.url, "_blank", "noopener,noreferrer");
    } catch (err) {
      setGalatUnduh(galatPesan(err));
    } finally {
      setMengunduh(null);
    }
  }

  return { galatUnduh, mengunduh, unduh };
}

export function RiwayatInvoice({ dari, sampai }: { dari?: string; sampai?: string }) {
  const navigate = useNavigate();
  const [dDari, setDDari] = useState(dari ?? "");
  const [dSampai, setDSampai] = useState(sampai ?? "");
  const { galatUnduh, mengunduh, unduh } = useUnduhInvoice();
  const query = sukuQuery(dari, sampai);
  const { data, memuat, galat } = useApi<Invoice[]>(`/invoices${query}`);

  function terapkan(e: FormEvent) {
    e.preventDefault();
    void navigate({
      to: "/pesanan",
      search: (sekarang) => ({ ...sekarang, tab: "invoice", dari: dDari || undefined, sampai: dSampai || undefined }),
    });
  }

  function reset() {
    setDDari("");
    setDSampai("");
    void navigate({ to: "/pesanan", search: (sekarang) => ({ ...sekarang, tab: "invoice", dari: undefined, sampai: undefined }) });
  }

  const jumlahDokumen = (data ?? []).filter((i) => i.dapat_diunduh).length;

  return (
      <div className={styles.stack}>
        <Card as="section" className={styles.panel}>
          <CardHead title="Filter periode" />
          <form className={styles.filters} onSubmit={terapkan}>
            <Field label="Dari tanggal" htmlFor="inv-dari">
              <Input
                id="inv-dari"
                type="date"
                value={dDari}
                onChange={(e) => setDDari(e.target.value)}
              />
            </Field>
            <Field label="Sampai tanggal" htmlFor="inv-sampai">
              <Input
                id="inv-sampai"
                type="date"
                value={dSampai}
                onChange={(e) => setDSampai(e.target.value)}
              />
            </Field>
            <div className={styles.actions}>
              <Button className={styles.control} type="submit" variant="primary">
                Terapkan
              </Button>
              <Button className={styles.control} type="button" variant="ghost" onClick={reset}>
                Reset
              </Button>
            </div>
          </form>
        </Card>

        {galatUnduh ? <Notice tone="danger">{galatUnduh}</Notice> : null}

        <Card as="section" className={styles.panel}>
          <CardHead
            title="Daftar invoice"
            tools={
              !memuat && !galat && data ? (
                <span className={styles.footnote}>
                  {jumlahDokumen} dari {data.length} invoice siap diunduh
                </span>
              ) : undefined
            }
          />
          {memuat ? (
            <SkeletonList rows={3} />
          ) : galat ? (
            <Notice tone="danger">{galat}</Notice>
          ) : !data || data.length === 0 ? (
            <EmptyState icon="file-text">
              Belum ada invoice pada periode ini. Invoice muncul setelah pesanan disetujui
              dan dokumen diterbitkan.
            </EmptyState>
          ) : (
              <Table stack="narrow" caption="Riwayat invoice cabang" className={styles.table}>
                <thead>
                  <tr>
                    <th scope="col">Nomor invoice</th>
                    <th scope="col">Tanggal</th>
                    <th scope="col" className="num">
                      Total
                    </th>
                    <th scope="col">Versi</th>
                    <th scope="col">Status</th>
                    <th scope="col" className="num">
                      Dokumen
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {data.map((inv) => (
                    <tr key={`${inv.order_id}-${inv.versi_dokumen ?? "belum"}`}>
                      <td>
                        <div className={styles.identity}>
                          <Link to="/pesanan/$id" params={{ id: inv.order_id }} hash="invoice" className={styles.textLink}>
                            {inv.nomor}
                          </Link>
                          {inv.is_cnc ? <Badge tone="cnc">Deposit</Badge> : null}
                          {inv.is_tempo ? <Badge tone="info">Tempo</Badge> : null}
                        </div>
                      </td>
                      <td className="tabular muted">{tanggalWIB(inv.tanggal)}</td>
                      <td className="num">
                        <b>{rupiah.format(inv.total)}</b>
                      </td>
                      <td>{labelVersi(inv)}</td>
                      <td>
                        <Badge tone={inv.status === "done" ? "success" : "warning"}>
                          {inv.status === "done" ? "Selesai" : inv.status === "approved_unpaid" ? "Disetujui, belum lunas" : "Menunggu verifikasi"}
                        </Badge>
                      </td>
                      <td className="num">
                        {inv.dapat_diunduh && inv.dokumen_id ? (
                          <Button
                            variant="secondary"
                            className={styles.control}
                            disabled={!!mengunduh}
                            onClick={() => inv.dokumen_id && void unduh(inv.dokumen_id)}
                          >
                            {mengunduh === inv.dokumen_id ? "Membuka…" : "Unduh"}
                          </Button>
                        ) : (
                          <Button
                            variant="secondary"
                            className={styles.control}
                            disabled
                            title="Invoice belum tersedia. Tunggu persetujuan pesanan dan penerbitan dokumen."
                          >
                            Belum tersedia
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </Table>
          )}
        </Card>
      </div>
  );
}

interface DokumenInvoice {
  id: string;
  versi: number;
}

export function InvoicePesanan({ id, nomor, tanggal, total, versi, siap }: {
  id: string;
  nomor?: string;
  tanggal?: string;
  total: number;
  versi: number;
  siap: boolean;
}) {
  const { data, memuat, galat, muatUlang } = useApi<DokumenInvoice[]>(`/orders/${id}/documents`, siap);
  const { galatUnduh, mengunduh, unduh } = useUnduhInvoice();
  const hash = useRouterState({ select: (state) => state.location.hash });
  const bagian = useRef<HTMLDivElement>(null);
  const dokumen = [...(data ?? [])].sort((a, b) => b.versi - a.versi);

  useEffect(() => {
    if (hash === "invoice") bagian.current?.scrollIntoView?.();
  }, [hash]);

  return (
    <div id="invoice" ref={bagian} tabIndex={-1} className={styles.invoicePanel}>
    <Card as="section" className={styles.panel}>
      <CardHead title="Invoice" />
      {!siap ? (
        <p className={styles.footnote}>Invoice akan tersedia setelah pesanan disetujui dan dokumen terbit.</p>
      ) : (
        <div className={styles.stack}>
          <dl className={styles.metrics}>
            <div><dt>Nomor invoice</dt><dd>{nomor}</dd></div>
            <div><dt>Tanggal</dt><dd>{tanggalWIB(tanggal)}</dd></div>
            <div><dt>Total terbaru</dt><dd>{rupiah.format(total)}</dd></div>
          </dl>
          {galatUnduh ? <Notice tone="danger">{galatUnduh}</Notice> : null}
          {memuat ? <SkeletonList rows={2} /> : null}
          {galat ? <Notice tone="danger">{galat}</Notice> : null}
          {!memuat && !galat && !dokumen.some((d) => d.versi === versi) ? (
            <div className={styles.actions}>
              <p className={styles.footnote}>PDF invoice terbaru sedang disiapkan.</p>
              <Button variant="ghost" className={styles.control} onClick={muatUlang}>Muat ulang</Button>
            </div>
          ) : null}
          {galat ? <div><Button variant="ghost" className={styles.control} onClick={muatUlang}>Coba lagi</Button></div> : null}
          {dokumen.length > 0 ? (
            <ul className={styles.invoiceVersions} aria-label="Versi invoice">
              {dokumen.map((d) => {
                const label = d.versi === 0 ? "Asli" : `Revisi ${d.versi}`;
                return (
                  <li key={d.id}>
                    <span>{label}{d.versi === versi ? <Badge tone="success">Terbaru</Badge> : null}</span>
                    <Button variant="secondary" className={styles.control} disabled={!!mengunduh}
                      aria-label={`Unduh PDF invoice ${label.toLowerCase()}`} onClick={() => void unduh(d.id)}>
                      {mengunduh === d.id ? "Membuka…" : "Unduh PDF"}
                    </Button>
                  </li>
                );
              })}
            </ul>
          ) : null}
        </div>
      )}
    </Card>
    </div>
  );
}
