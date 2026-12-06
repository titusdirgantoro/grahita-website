import { useRef, useState, type FormEvent } from "react";
import { Link } from "@tanstack/react-router";
import { api, ApiClientError, buatIdempotencyKey } from "@grahita/api-client";
import { Badge, Button, Card, CardHead, EmptyState, Field, Input, Notice, PageHead, Select, SkeletonList, Table } from "@grahita/ui";

import { useApi } from "../useApi";
import styles from "./branch-workspace.module.css";

const uang = new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 });
const hari = new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeZone: "Asia/Jakarta" });
const bulan = new Intl.DateTimeFormat("id-ID", { month: "short", year: "numeric", timeZone: "Asia/Jakarta" });
const waktu = new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" });

interface Saldo { period_month: string; due_date: string; total: number; paid: number; remaining: number; status: string }
interface Ringkasan { total_receivable: number; overdue: number; age_0_30: number; age_31_60: number; age_over_60: number; hold_active: boolean; pending_proof: number; pending_deposit?: number; deposit_available?: number; items: Saldo[] }
interface Surat { id: string; period_month: string; version: number; total: number; status: string; ready: boolean }
interface Pelunasan { id: string; declared_amount: number; verified_amount?: number; deposit_amount?: number; deposit_applied?: number; status: string; submitted_at: string; rejection_reason?: string }
type CaraBayar = "transfer" | "deposit" | "gabungan";
interface Rekening { id: string; bank: string; nama_pemilik: string; nomor: string }

const label: Record<string, string> = {
  berjalan: "Berjalan", menunggu_bayar: "Menunggu bayar", lewat_jatuh_tempo: "Lewat jatuh tempo",
  lunas: "Lunas", versi_lama: "Versi lama", pending: "Menunggu verifikasi", verified: "Terverifikasi", rejected: "Ditolak",
};

function pesan(err: unknown) {
  return err instanceof ApiClientError ? err.message : "Terjadi kesalahan. Coba lagi.";
}

function periode(s: string) {
  return bulan.format(new Date(`${s.slice(0, 7)}-01T00:00:00Z`));
}

export function TagihanPage() {
  const ringkasan = useApi<Ringkasan>("/tempo/overview");
  const surat = useApi<Surat[]>("/tempo/statements");
  const pelunasan = useApi<Pelunasan[]>("/tempo/repayments");
  const rekening = useApi<Rekening[]>("/bank-accounts");
  const [cara, setCara] = useState<CaraBayar>("transfer");
  const [nominalDeposit, setNominalDeposit] = useState("");
  const [nominal, setNominal] = useState("");
  const [rekeningID, setRekeningID] = useState("");
  const [berkas, setBerkas] = useState<File | null>(null);
  const [sibuk, setSibuk] = useState(false);
  const [galat, setGalat] = useState<string | null>(null);
  const [sukses, setSukses] = useState<string | null>(null);
  const [membuka, setMembuka] = useState<string | null>(null);
  const [galatDokumen, setGalatDokumen] = useState<{ path: string; message: string } | null>(null);
  const inputBukti = useRef<HTMLInputElement>(null);
  const kunci = useRef<string | null>(null);
  const pakaiDeposit = cara !== "transfer";
  const pakaiTransfer = cara !== "deposit";
  const saldoDeposit = ringkasan.data?.deposit_available ?? 0;
  const maksimalDeposit = Math.min(saldoDeposit, ringkasan.data?.total_receivable ?? 0);

  function ubahForm() {
    kunci.current = null;
    setGalat(null);
    setSukses(null);
  }

  async function buka(path: string) {
    setMembuka(path);
    setGalatDokumen(null);
    try {
      const { url } = await api.get<{ url: string }>(path);
      window.open(url, "_blank", "noopener,noreferrer");
    } catch (err) {
      setGalatDokumen({ path, message: pesan(err) });
    } finally {
      setMembuka(null);
    }
  }

  async function kirim(e: FormEvent) {
    e.preventDefault();
    if (sibuk) return;
    setSukses(null);
    const amount = pakaiTransfer ? Number(nominal) : 0;
    const deposit = pakaiDeposit ? Number(nominalDeposit) : 0;
    if (pakaiTransfer && (!/^\d+$/.test(nominal.trim()) || !Number.isSafeInteger(amount) || amount <= 0 || !rekeningID || !berkas)) {
      setGalat("Isi nominal Rupiah, pilih rekening tujuan, dan lampirkan bukti.");
      return;
    }
    if (pakaiDeposit && (!/^\d+$/.test(nominalDeposit.trim()) || !Number.isSafeInteger(deposit) || deposit <= 0 || deposit > maksimalDeposit)) {
      setGalat(`Masukkan nominal Deposit sampai ${uang.format(maksimalDeposit)}.`);
      return;
    }
    const body = new FormData();
    body.append("amount", String(amount));
    if (pakaiTransfer && berkas) {
      body.append("bank_account_id", rekeningID);
      body.append("file", berkas);
    }
    if (pakaiDeposit) body.append("deposit_amount", String(deposit));
    const idempotencyKey = kunci.current ??= buatIdempotencyKey();
    setSibuk(true);
    setGalat(null);
    try {
      const hasil = await api.postForm<Pelunasan>("/tempo/repayments", body, { idempotencyKey });
      kunci.current = null;
      setNominal("");
      setNominalDeposit("");
      setBerkas(null);
      if (inputBukti.current) inputBukti.current.value = "";
      setSukses(pakaiDeposit && (!pakaiTransfer || hasil?.status === "verified")
        ? "Pembayaran dengan Deposit sudah dicatat."
        : "Bukti pelunasan diterima dan menunggu verifikasi admin.");
      ringkasan.muatUlang();
      pelunasan.muatUlang();
    } catch (err) {
      setGalat(pesan(err));
      if (err instanceof ApiClientError && err.status === 409) {
        ringkasan.muatUlang();
        pelunasan.muatUlang();
      }
    } finally {
      setSibuk(false);
    }
  }

  return (
    <>
      <PageHead title="Tagihan" sub="Cek sisa tagihan Tempo, unduh surat tagihan, dan lakukan pembayaran." />
      <div className={styles.stack}>
        {!ringkasan.memuat && !ringkasan.galat && ringkasan.data?.hold_active ? (
          <Notice tone="warning">Pilihan Tempo ditahan karena tagihan lewat jatuh tempo sebesar {uang.format(ringkasan.data.overdue)}.
            Bayar tunggakan dengan Deposit atau ajukan pelunasan yang menutup seluruh tunggakan untuk diperiksa.</Notice>
        ) : null}
        <div className={styles.split}>
          <Card as="section" className={styles.panel}>
            <CardHead title="Ringkasan tagihan" />
            {ringkasan.memuat ? <SkeletonList rows={2} /> : ringkasan.galat ? <Notice tone="danger">{ringkasan.galat}</Notice> : ringkasan.data ? (
              <>
                <dl className={styles.metrics}>
                  <div className={styles.keyAmount}><dt>Sisa tagihan</dt><dd>{uang.format(ringkasan.data.total_receivable)}</dd></div>
                  <div><dt>Lewat jatuh tempo</dt><dd className={ringkasan.data.overdue > 0 ? styles.overdue : undefined}>{uang.format(ringkasan.data.overdue)}</dd></div>
                </dl>
                {ringkasan.data.pending_proof > 0 ? (
                  <p className={styles.footnote}>Bukti menunggu verifikasi: <strong>{uang.format(ringkasan.data.pending_proof)}</strong></p>
                ) : null}
                {(ringkasan.data.pending_deposit ?? 0) > 0 ? (
                  <p className={styles.footnote}>Deposit dicadangkan: <strong>{uang.format(ringkasan.data.pending_deposit ?? 0)}</strong></p>
                ) : null}
                <div className={styles.agingGroup}>
                  <h3>Umur piutang sejak jatuh tempo</h3>
                  <dl className={styles.aging}>
                    <div><dt>0–30 hari</dt><dd>{uang.format(ringkasan.data.age_0_30)}</dd></div>
                    <div><dt>31–60 hari</dt><dd>{uang.format(ringkasan.data.age_31_60)}</dd></div>
                    <div><dt>Lebih dari 60 hari</dt><dd>{uang.format(ringkasan.data.age_over_60)}</dd></div>
                  </dl>
                </div>
              </>
            ) : null}
          </Card>
          <Card as="section" className={styles.panel}>
            <CardHead title="Bayar tagihan" />
            <p className={styles.footnote}>Pembayaran masuk ke invoice terlama. Kelebihan transfer masuk Deposit setelah diverifikasi Superadmin.</p>
              <form onSubmit={(e) => void kirim(e)} className={styles.form}>
                <Field label="Cara bayar" htmlFor="tempo-mode">
                  <Select id="tempo-mode" value={cara} disabled={sibuk} onChange={(e) => {
                    ubahForm(); setCara(e.target.value as CaraBayar); setBerkas(null);
                    if (inputBukti.current) inputBukti.current.value = "";
                  }}>
                    <option value="transfer">Transfer</option>
                    <option value="deposit">Deposit</option>
                    <option value="gabungan">Deposit + Transfer</option>
                  </Select>
                </Field>
                {pakaiDeposit ? (
                  <Field label="Nominal dari Deposit (Rp)" htmlFor="tempo-deposit"
                    hint={`Saldo tersedia ${uang.format(saldoDeposit)}. Maksimal untuk tagihan ini ${uang.format(maksimalDeposit)}.`}>
                    <Input id="tempo-deposit" inputMode="numeric" value={nominalDeposit} readOnly={sibuk}
                      onChange={(e) => { ubahForm(); setNominalDeposit(e.target.value); }} />
                  </Field>
                ) : null}
                {cara === "gabungan" ? <p className={styles.footnote}>Deposit dicadangkan sampai transfer diperiksa. Bagian yang tidak terpakai kembali ke saldo tersedia.</p> : null}
                {pakaiTransfer && (rekening.memuat ? <SkeletonList rows={2} /> : rekening.galat ? <Notice tone="danger">{rekening.galat}</Notice> : !rekening.data?.length ? (
                  <Notice tone="warning">Rekening tujuan belum tersedia. Hubungi admin sebelum melakukan transfer.</Notice>
                ) : <>
                <div className={styles.filters}>
                  <Field label="Nominal yang ditransfer (Rp)" htmlFor="tempo-amount"><Input id="tempo-amount" inputMode="numeric" value={nominal} readOnly={sibuk} onChange={(e) => { ubahForm(); setNominal(e.target.value); }} /></Field>
                  <Field label="Rekening tujuan" htmlFor="tempo-bank">
                    <Select id="tempo-bank" value={rekeningID} disabled={sibuk} onChange={(e) => { ubahForm(); setRekeningID(e.target.value); }} required>
                      <option value="">Pilih rekening</option>
                      {rekening.data.map((r) => <option key={r.id} value={r.id}>{r.bank} · {r.nomor} · {r.nama_pemilik}</option>)}
                    </Select>
                  </Field>
                </div>
                <Field label="Bukti transfer" hint="JPG, PNG, atau PDF. Maksimal 10 MB." htmlFor="tempo-file">
                  <Input ref={inputBukti} id="tempo-file" type="file" disabled={sibuk} accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf" onChange={(e) => { ubahForm(); setBerkas(e.target.files?.[0] ?? null); }} />
                </Field>
                </>)}
                {galat ? <Notice tone="danger">{galat}</Notice> : null}
                {sukses ? <Notice tone="success">{sukses}</Notice> : null}
                <Button className={styles.control} variant="primary" type="submit"
                  disabled={sibuk || (pakaiTransfer && !rekening.data?.length) || (pakaiDeposit && maksimalDeposit <= 0)}>
                  {sibuk ? "Memproses…" : cara === "deposit" ? "Bayar dengan Deposit" : cara === "gabungan" ? "Ajukan pelunasan" : "Kirim bukti pelunasan"}
                </Button>
              </form>
          </Card>
        </div>

        <Card as="section" className={styles.panel}>
          <CardHead title="Tagihan per periode" />
          {ringkasan.memuat ? <SkeletonList rows={2} /> : ringkasan.galat ? <Notice tone="danger">{ringkasan.galat}</Notice> : !ringkasan.data?.items.length ? (
            <EmptyState icon="file-text">Belum ada tagihan Tempo.</EmptyState>
          ) : (
            <Table stack="narrow" caption="Daftar tagihan Tempo" className={styles.table}>
              <thead><tr><th scope="col">Periode</th><th scope="col">Jatuh tempo</th><th scope="col" className="num">Total</th>
                <th scope="col" className="num">Terbayar</th><th scope="col" className="num">Sisa</th><th scope="col">Status</th></tr></thead>
              <tbody>{ringkasan.data.items.map((row) => (
                <tr key={`${row.period_month}-${row.due_date}`}>
                  <td>{periode(row.period_month)}</td><td><time dateTime={row.due_date}>{hari.format(new Date(row.due_date))}</time></td>
                  <td className="num">{uang.format(row.total)}</td><td className="num">{uang.format(row.paid)}</td>
                  <td className="num"><strong>{uang.format(row.remaining)}</strong></td>
                  <td><Badge tone={row.status === "lewat_jatuh_tempo" ? "danger" : row.status === "lunas" ? "success" : "neutral"}>{label[row.status] ?? row.status}</Badge></td>
                </tr>
              ))}</tbody>
            </Table>
          )}
        </Card>

        <Card as="section" className={styles.panel}>
          <CardHead title="Surat Tagihan" tools={<Link to="/pesanan" search={{ tab: "invoice" }} className={styles.textLink}>Riwayat invoice</Link>} />
          {surat.memuat ? <SkeletonList rows={2} /> : surat.galat ? <Notice tone="danger">{surat.galat}</Notice> : !surat.data?.length ? (
            <p className={styles.footnote}>Surat Tagihan terbit tanggal 1 bulan berikutnya.</p>
          ) : (
            <Table stack="narrow" caption="Surat tagihan" className={styles.table}>
              <thead><tr><th scope="col">Periode</th><th scope="col">Versi</th><th scope="col" className="num">Total</th><th scope="col">Status</th><th scope="col">Dokumen</th></tr></thead>
              <tbody>{surat.data.map((s) => {
                const path = `/tempo/statements/${s.id}/download`;
                return <tr key={s.id}><td>{periode(s.period_month)}</td><td>{s.version}</td><td className="num">{uang.format(s.total)}</td>
                  <td>{label[s.status] ?? s.status}</td><td>
                    <Button className={styles.control} disabled={!s.ready || membuka !== null} onClick={() => void buka(path)}>
                      {membuka === path ? "Membuka…" : "Unduh PDF"}
                    </Button>
                    {galatDokumen?.path === path ? <Notice tone="danger">{galatDokumen.message}</Notice> : null}
                  </td></tr>;
              })}</tbody>
            </Table>
          )}
        </Card>

        <Card as="section" className={styles.panel}>
          <CardHead title="Riwayat pelunasan" />
          {pelunasan.memuat ? <SkeletonList rows={2} /> : pelunasan.galat ? <Notice tone="danger">{pelunasan.galat}</Notice> : !pelunasan.data?.length ? (
            <EmptyState icon="file-text">Belum ada bukti pelunasan.</EmptyState>
          ) : (
            <Table stack="narrow" caption="Riwayat bukti pelunasan" className={styles.table}>
              <thead><tr><th scope="col">Tanggal</th><th scope="col" className="num">Nominal</th><th scope="col">Status</th><th scope="col">Bukti</th></tr></thead>
              <tbody>{pelunasan.data.map((p) => {
                const path = `/tempo/repayments/${p.id}/proof`;
                return <tr key={p.id}><td><time dateTime={p.submitted_at}>{waktu.format(new Date(p.submitted_at))} WIB</time></td>
                  <td className="num">
                    {p.declared_amount > 0 ? <div>Transfer {uang.format(p.verified_amount ?? p.declared_amount)}</div> : null}
                    {p.status === "verified" && (p.deposit_applied ?? 0) > 0 ? <div>Deposit {uang.format(p.deposit_applied ?? 0)}</div> : null}
                    {p.status === "pending" && (p.deposit_amount ?? 0) > 0 ? <div>Deposit dicadangkan {uang.format(p.deposit_amount ?? 0)}</div> : null}
                  </td>
                  <td>
                    <Badge tone={p.status === "verified" ? "success" : p.status === "rejected" ? "danger" : "warning"}>{label[p.status] ?? p.status}</Badge>
                    {p.rejection_reason ? <p className={styles.footnote}>{p.rejection_reason}</p> : null}
                  </td>
                  <td>
                    {p.declared_amount > 0 ? <Button className={styles.control} disabled={membuka !== null} onClick={() => void buka(path)}>
                      {membuka === path ? "Membuka…" : "Lihat bukti"}
                    </Button> : <span className={styles.footnote}>Saldo Deposit</span>}
                    {galatDokumen?.path === path ? <Notice tone="danger">{galatDokumen.message}</Notice> : null}
                  </td></tr>;
              })}</tbody>
            </Table>
          )}
        </Card>
      </div>
    </>
  );
}
