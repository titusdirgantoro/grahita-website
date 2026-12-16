import { useState } from "react";
import { api, ApiClientError } from "@grahita/api-client";
import {
  Badge, Button, ButtonLink, Card, CardHead, Field, Input, Modal, Notice, PageHead,
  SkeletonList, Table, Textarea, useToast,
} from "@grahita/ui";

import { useApi } from "../useApi";
import { useSesi } from "../session";
import { angkaDari } from "./deposit";
import styles from "./tagihan.module.css";

const uang = new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 });
const angka = new Intl.NumberFormat("id-ID");
const tanggal = new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeZone: "Asia/Jakarta" });
const bulan = new Intl.DateTimeFormat("id-ID", { month: "short", year: "numeric", timeZone: "Asia/Jakarta" });
const waktu = new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" });

interface Saldo {
  branch_id: string;
  branch_name: string;
  period_month: string;
  due_date: string;
  total: number;
  paid: number;
  remaining: number;
  status: string;
}

interface Ringkasan {
  total_receivable: number;
  overdue: number;
  age_0_30: number;
  age_31_60: number;
  age_over_60: number;
  pending_proof: number;
  items: Saldo[];
}

interface Pelunasan {
  id: string;
  branch_name: string;
  declared_amount: number;
  deposit_amount?: number;
  bank: string;
  account_number: string;
  filename: string;
  status: string;
  submitted_at: string;
}

interface Surat {
  id: string;
  branch_id: string;
  period_month: string;
  version: number;
  total: number;
  status: string;
  ready: boolean;
}

type GalatTindakan = { id: string; pesan: string };

function pesan(err: unknown) {
  return err instanceof ApiClientError ? err.message : "Terjadi kesalahan. Coba lagi.";
}

function statusLabel(status: string) {
  const label = status.replaceAll("_", " ");
  return label.charAt(0).toUpperCase() + label.slice(1);
}

function formatBulan(periode: string) {
  return bulan.format(new Date(`${periode.slice(0, 7)}-01T00:00:00Z`));
}

function nominalDari(teks: string) {
  const nilai = teks.trim();
  return /^(\d+|\d{1,3}(\.\d{3})+)$/.test(nilai) ? angkaDari(nilai) : null;
}

export function TagihanAdminPage() {
  const { peran } = useSesi();
  const { tampilkan } = useToast();
  const ringkasan = useApi<Ringkasan>("/admin/tempo/overview");
  const pelunasan = useApi<Pelunasan[]>("/admin/tempo/repayments");
  const surat = useApi<Surat[]>("/admin/tempo/statements");
  const [nominal, setNominal] = useState<Record<string, string>>({});
  const [penolakan, setPenolakan] = useState<Pelunasan | null>(null);
  const [alasan, setAlasan] = useState("");
  const [sibuk, setSibuk] = useState<string | null>(null);
  const [membuka, setMembuka] = useState<string | null>(null);
  const [galatNominal, setGalatNominal] = useState<string | null>(null);
  const [galatVerifikasi, setGalatVerifikasi] = useState<GalatTindakan | null>(null);
  const [galatTolak, setGalatTolak] = useState<string | null>(null);
  const [galatDokumen, setGalatDokumen] = useState<GalatTindakan | null>(null);
  const antrean = (pelunasan.data ?? []).filter((row) => row.status === "pending");

  function ubahNominal(id: string, value: string) {
    setNominal((prev) => ({ ...prev, [id]: value }));
    if (galatNominal === id) setGalatNominal(null);
  }

  async function buka(id: string, path: string) {
    setMembuka(id);
    setGalatDokumen(null);
    try {
      const { url } = await api.get<{ url: string }>(path);
      window.open(url, "_blank", "noopener,noreferrer");
    } catch (err) {
      setGalatDokumen({ id, pesan: pesan(err) });
    } finally {
      setMembuka(null);
    }
  }

  async function putuskan(row: Pelunasan, decision: "verify" | "reject") {
    if (sibuk) return;
    const amount = decision === "verify" ? nominalDari(nominal[row.id] ?? String(row.declared_amount)) : 0;
    if (decision === "verify" && (!amount || amount < 1)) {
      setGalatNominal(row.id);
      return;
    }
    if (decision === "reject" && !alasan.trim()) {
      setGalatTolak("Alasan penolakan wajib diisi.");
      return;
    }

    setSibuk(row.id);
    setGalatVerifikasi(null);
    setGalatTolak(null);
    try {
      await api.post(`/admin/tempo/repayments/${row.id}/decision`, {
        decision, amount, reason: decision === "reject" ? alasan.trim() : "",
      });
      tampilkan(decision === "verify" ? "Pelunasan diverifikasi dan dialokasikan." : "Bukti pelunasan ditolak.");
      setPenolakan(null);
      setNominal((prev) => {
        const next = { ...prev };
        delete next[row.id];
        return next;
      });
      pelunasan.muatUlang();
      ringkasan.muatUlang();
      surat.muatUlang();
    } catch (err) {
      if (decision === "reject") setGalatTolak(pesan(err));
      else setGalatVerifikasi({ id: row.id, pesan: pesan(err) });
    } finally {
      setSibuk(null);
    }
  }

  return (
    <>
      <PageHead
        title="Tagihan cabang"
        sub="Pantau piutang Tempo dan periksa bukti pelunasan."
        actions={peran === "superadmin" ? (
          <ButtonLink className={styles.button} href="/api/v1/admin/tempo/export">
            Ekspor laporan piutang
          </ButtonLink>
        ) : undefined}
      />
      <div className={styles.sections}>
        <Card as="section" className={styles.panel}>
          <CardHead title="Ringkasan piutang" />
          {ringkasan.memuat ? <SkeletonList rows={2} /> : ringkasan.galat ? (
            <Notice tone="danger">{ringkasan.galat}</Notice>
          ) : ringkasan.data ? (
            <>
              <dl className={styles.metrics}>
                <div><dt>Total piutang</dt><dd>{uang.format(ringkasan.data.total_receivable)}</dd></div>
                <div>
                  <dt>Lewat jatuh tempo</dt>
                  <dd className={ringkasan.data.overdue > 0 ? styles.overdue : undefined}>{uang.format(ringkasan.data.overdue)}</dd>
                </div>
                <div><dt>Nominal bukti menunggu verifikasi</dt><dd>{uang.format(ringkasan.data.pending_proof)}</dd></div>
              </dl>
              <div className={styles.aging}>
                <h3>Umur piutang sejak jatuh tempo</h3>
                <dl>
                  <div><dt>0–30 hari</dt><dd>{uang.format(ringkasan.data.age_0_30)}</dd></div>
                  <div><dt>31–60 hari</dt><dd>{uang.format(ringkasan.data.age_31_60)}</dd></div>
                  <div><dt>Lebih dari 60 hari</dt><dd>{uang.format(ringkasan.data.age_over_60)}</dd></div>
                </dl>
              </div>
            </>
          ) : null}
        </Card>

        <Card as="section" className={styles.panel}>
          <CardHead title="Antrean verifikasi pelunasan" />
          {pelunasan.memuat ? <SkeletonList rows={2} /> : pelunasan.galat ? (
            <Notice tone="danger">{pelunasan.galat}</Notice>
          ) : !antrean.length ? (
            <p className={styles.empty}>Belum ada bukti yang menunggu verifikasi.</p>
          ) : (
            <ul className={styles.queue}>
              {antrean.map((row) => (
                <li key={row.id} className={styles.receipt}>
                  <div className={styles.receiptDetails}>
                    <h3>{row.branch_name}</h3>
                    <time className={styles.muted} dateTime={row.submitted_at}>
                      {waktu.format(new Date(row.submitted_at))} WIB
                    </time>
                    <dl className={styles.receiptFacts}>
                      <div><dt>Nominal pada bukti</dt><dd className={styles.amount}>{uang.format(row.declared_amount)}</dd></div>
                      {(row.deposit_amount ?? 0) > 0 ? (
                        <div><dt>Deposit dicadangkan</dt><dd>{uang.format(row.deposit_amount ?? 0)}</dd></div>
                      ) : null}
                      <div><dt>Rekening tujuan</dt><dd>{row.bank} {row.account_number}</dd></div>
                    </dl>
                    <div className={styles.proof}>
                      <Button
                        className={styles.button}
                        disabled={membuka !== null}
                        onClick={() => void buka(row.id, `/admin/tempo/repayments/${row.id}/proof`)}
                      >
                        {membuka === row.id ? "Membuka…" : "Lihat bukti"}
                      </Button>
                      <span className={styles.muted}>{row.filename}</span>
                    </div>
                    {galatDokumen?.id === row.id ? <Notice tone="danger">{galatDokumen.pesan}</Notice> : null}
                  </div>
                  {peran === "superadmin" ? <div className={styles.review}>
                    <Field
                      label="Nominal terverifikasi (Rp)"
                      htmlFor={`nominal-${row.id}`}
                      error={galatNominal === row.id ? "Masukkan nominal Rupiah bulat lebih dari nol." : undefined}
                    >
                      <Input
                        id={`nominal-${row.id}`}
                        inputMode="numeric"
                        inputClassName={styles.moneyInput}
                        readOnly={sibuk !== null}
                        value={nominal[row.id] ?? angka.format(row.declared_amount)}
                        onChange={(event) => ubahNominal(row.id, event.target.value)}
                        onBlur={(event) => {
                          const valid = nominalDari(event.target.value);
                          if (valid !== null) ubahNominal(row.id, angka.format(valid));
                        }}
                      />
                    </Field>
                    {galatVerifikasi?.id === row.id ? <Notice tone="danger">{galatVerifikasi.pesan}</Notice> : null}
                    <div className={styles.actions}>
                      <Button className={styles.button} variant="primary" disabled={sibuk !== null} onClick={() => void putuskan(row, "verify")}>
                        {sibuk === row.id ? "Memproses…" : "Verifikasi dan alokasikan"}
                      </Button>
                      <Button
                        className={styles.button}
                        variant="danger-ghost"
                        disabled={sibuk !== null}
                        onClick={() => { setPenolakan(row); setAlasan(""); setGalatTolak(null); }}
                      >
                        Tolak bukti
                      </Button>
                    </div>
                  </div> : null}
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card as="section" className={styles.panel}>
          <CardHead title="Piutang per cabang dan periode" />
          {ringkasan.memuat ? <SkeletonList rows={2} /> : ringkasan.galat ? (
            <Notice tone="danger">{ringkasan.galat}</Notice>
          ) : !ringkasan.data?.items.length ? (
            <p className={styles.empty}>Belum ada piutang Tempo.</p>
          ) : (
            <Table stack="wide" caption="Piutang Tempo" className={styles.ledger}>
              <thead><tr>
                <th scope="col">Cabang</th><th scope="col">Periode</th><th scope="col">Jatuh tempo</th>
                <th scope="col" className="num">Total</th><th scope="col" className="num">Terbayar</th>
                <th scope="col" className="num">Sisa</th><th scope="col">Status</th>
              </tr></thead>
              <tbody>
                {ringkasan.data.items.map((row) => (
                  <tr key={`${row.branch_id}-${row.period_month}-${row.due_date}`}>
                    <td>{row.branch_name}</td>
                    <td>{formatBulan(row.period_month)}</td>
                    <td><time dateTime={row.due_date}>{tanggal.format(new Date(row.due_date))}</time></td>
                    <td className="num">{uang.format(row.total)}</td>
                    <td className="num">{uang.format(row.paid)}</td>
                    <td className="num"><strong>{uang.format(row.remaining)}</strong></td>
                    <td>
                      <Badge tone={row.status === "lewat_jatuh_tempo" ? "danger" : row.status === "lunas" ? "success" : "neutral"}>
                        {statusLabel(row.status)}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>

        <Card as="section" className={styles.panel}>
          <CardHead title="Surat Tagihan" />
          {surat.memuat ? <SkeletonList rows={2} /> : surat.galat ? (
            <Notice tone="danger">{surat.galat}</Notice>
          ) : !surat.data?.length ? (
            <p className={styles.empty}>Belum ada surat tagihan terbit.</p>
          ) : (
            <Table stack="narrow" caption="Surat tagihan cabang" className={styles.ledger}>
              <thead><tr><th scope="col">Cabang</th><th scope="col">Periode</th><th scope="col">Versi</th>
                <th scope="col" className="num">Total</th><th scope="col">Status</th><th scope="col">Dokumen</th></tr></thead>
              <tbody>
                {surat.data.map((row) => (
                  <tr key={row.id}>
                    <td>{ringkasan.data?.items.find((saldo) => saldo.branch_id === row.branch_id)?.branch_name ?? row.branch_id}</td>
                    <td>{formatBulan(row.period_month)}</td>
                    <td>{row.version}</td>
                    <td className="num">{uang.format(row.total)}</td>
                    <td>{statusLabel(row.status)}</td>
                    <td>
                      <Button className={styles.button} disabled={!row.ready || membuka !== null} onClick={() => void buka(row.id, `/admin/tempo/statements/${row.id}/download`)}>
                        {membuka === row.id ? "Membuka…" : "Unduh PDF"}
                      </Button>
                      {galatDokumen?.id === row.id ? <Notice tone="danger">{galatDokumen.pesan}</Notice> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>
      </div>

      {penolakan ? (
        <Modal
          open
          title="Tolak bukti pelunasan"
          onClose={() => { if (!sibuk) setPenolakan(null); }}
          footer={(
            <div className={styles.actions}>
              <Button className={styles.button} disabled={sibuk !== null} onClick={() => setPenolakan(null)}>Batal</Button>
              <Button className={styles.button} variant="danger-ghost" disabled={sibuk !== null} onClick={() => void putuskan(penolakan, "reject")}>
                {sibuk ? "Memproses…" : "Tolak bukti"}
              </Button>
            </div>
          )}
        >
          <div className={styles.rejectForm}>
            <p><strong>{penolakan.branch_name}</strong> · {uang.format(penolakan.declared_amount)}</p>
            <Field label="Alasan penolakan" htmlFor="alasan-pelunasan" error={galatTolak ?? undefined}>
              <Textarea id="alasan-pelunasan" rows={3} readOnly={sibuk !== null} value={alasan} onChange={(event) => { setAlasan(event.target.value); setGalatTolak(null); }} />
            </Field>
          </div>
        </Modal>
      ) : null}
    </>
  );
}
