import { useState, type FormEvent } from "react";

import { API_BASE, ApiClientError, api } from "@grahita/api-client";
import { Badge, Button, Card, EmptyState, Field, Input, Modal, Notice, PageHead, Select, SkeletonList, Table, type BadgeTone } from "@grahita/ui";

import { useSesi } from "../session";
import { useApi } from "../useApi";
import { PratinjauBukti } from "./proof-preview";
import styles from "./reporting.module.css";

type Filter = { dari: string; sampai: string; cabang: string };

type Transfer = {
  id: string;
  transfer_date?: string;
  branch: string;
  source: string;
  reference?: string;
  bank?: string;
  account_number?: string;
  account_owner?: string;
  amount?: number;
  amount_source?: "ocr" | "verified" | "corrected";
  status: string;
  file_name: string;
  revision: number;
  date_corrected: boolean;
};

type TransferSnapshot = { transfer_date?: string; amount?: number; revision: number };
type TransferChange = { id: string; at: string; actor_nama: string; before: TransferSnapshot; after: TransferSnapshot };
type TransferChanges = { items: TransferChange[]; next_before?: number };

const awal: Filter = { dari: "", sampai: "", cabang: "" };
const path = "/admin/transfer-history";
const uang = new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 });
const waktuWIB = new Intl.DateTimeFormat("id-ID", { dateStyle: "long", timeStyle: "short", timeZone: "Asia/Jakarta" });
const labelSumber = { ocr: "AI/OCR", verified: "Verifikasi", corrected: "Koreksi" };
const jenis: Record<string, string> = {
  order_payment: "Pesanan",
  deposit_topup: "Top-up Deposit",
  tempo_repayment: "Pelunasan Tempo",
};
const status: Record<string, { label: string; tone: BadgeTone }> = {
  verified: { label: "Terverifikasi", tone: "success" },
  rejected: { label: "Ditolak", tone: "danger" },
  needs_review: { label: "Perlu review", tone: "warning" },
  reversed: { label: "Dikoreksi", tone: "warning" },
};

function TransferEdit({ row, onClose, onSaved }: { row: Transfer; onClose: () => void; onSaved: () => void }) {
  const [tanggal, setTanggal] = useState(row.transfer_date ?? "");
  const [nominal, setNominal] = useState(row.amount?.toString() ?? "");
  const [sibuk, setSibuk] = useState(false);
  const [galat, setGalat] = useState("");
  const ubahTanggal = tanggal !== (row.transfer_date ?? "");
  const ubahNominal = nominal !== (row.amount?.toString() ?? "");

  async function simpan(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sibuk || (!ubahTanggal && !ubahNominal)) return;
    setGalat("");
    setSibuk(true);
    try {
      await api.patch(`${path}/${encodeURIComponent(row.id)}`, {
        revision: row.revision,
        ...(ubahTanggal && { transfer_date: tanggal }),
        ...(ubahNominal && { amount: Number(nominal) }),
      });
      onSaved();
    } catch (err) {
      setGalat(err instanceof ApiClientError ? err.message : "Koreksi transfer gagal disimpan.");
    } finally {
      setSibuk(false);
    }
  }

  return (
    <Modal open title="Edit transfer" onClose={() => { if (!sibuk) onClose(); }} footer={<>
      <Button variant="secondary" disabled={sibuk} onClick={onClose}>Batal</Button>
      <Button type="submit" form="form-koreksi-transfer" disabled={sibuk || (!ubahTanggal && !ubahNominal)}>
        {sibuk ? "Menyimpan…" : "Simpan koreksi"}
      </Button>
    </>}>
      <form id="form-koreksi-transfer" className={styles.stack} onSubmit={(event) => void simpan(event)}>
        <p className="muted small">{row.branch} · {row.file_name}</p>
        <Field label="Tanggal transfer" htmlFor="koreksi-tanggal">
          <Input id="koreksi-tanggal" type="date" min="0001-01-01" max="9999-12-31" required={ubahTanggal}
            value={tanggal} disabled={sibuk} onChange={(event) => setTanggal(event.target.value)} />
        </Field>
        <Field label="Nominal transfer (Rp)" htmlFor="koreksi-nominal">
          <Input id="koreksi-nominal" inputMode="numeric" pattern="[1-9][0-9]{0,14}" required={ubahNominal}
            value={nominal} disabled={sibuk} onChange={(event) => setNominal(event.target.value)} />
        </Field>
        <p className="muted small">Koreksi berlaku untuk Riwayat Transfer dan ekspor Excel. Nilai sebelumnya tersimpan di Riwayat perubahan.</p>
        {galat ? <Notice tone="danger">{galat}</Notice> : null}
      </form>
    </Modal>
  );
}

function TransferAudit({ row, onClose }: { row: Transfer; onClose: () => void }) {
  const [cursors, setCursors] = useState([0]);
  const current = cursors[cursors.length - 1];
  const history = useApi<TransferChanges>(`${path}/${encodeURIComponent(row.id)}/changes${current ? `?before=${current}` : ""}`);
  const next = history.data?.next_before;

  return (
    <Modal open wide title="Riwayat perubahan" onClose={onClose} footer={<Button onClick={onClose}>Tutup</Button>}>
      <p className="muted small">{row.branch} · {row.file_name}</p>
      {history.memuat ? <SkeletonList rows={3} /> : history.galat ? <Notice tone="danger">{history.galat}</Notice> :
        history.data?.items.length ? (
          <ol className={styles.changeList}>
            {history.data.items.map((change) => (
              <li key={change.id}>
                <strong>{change.actor_nama || "Superadmin"}</strong>
                <div className="muted small"><time dateTime={change.at}>{waktuWIB.format(new Date(change.at))} WIB</time></div>
                {change.before.transfer_date !== change.after.transfer_date ? <div>
                  Tanggal <s>{change.before.transfer_date ?? "—"}</s> → {change.after.transfer_date}
                </div> : null}
                {change.before.amount !== change.after.amount ? <div>
                  Nominal <s>{change.before.amount === undefined ? "—" : uang.format(change.before.amount)}</s> → {change.after.amount === undefined ? "—" : uang.format(change.after.amount)}
                </div> : null}
              </li>
            ))}
          </ol>
        ) : <p>Belum ada koreksi untuk bukti ini.</p>}
      {current || next ? <div className={styles.pagination}>
        <Button variant="secondary" disabled={!current || history.memuat} onClick={() => setCursors(cursors.slice(0, -1))}>Lebih baru</Button>
        <Button variant="secondary" disabled={!next || history.memuat || !!history.galat} onClick={() => { if (next) setCursors([...cursors, next]); }}>Lebih lama</Button>
      </div> : null}
    </Modal>
  );
}

export function TransferHistoryPage() {
  const { peran } = useSesi();
  const aktif = peran === "superadmin";
  const [form, setForm] = useState(awal);
  const [filter, setFilter] = useState(awal);
  const [halaman, setHalaman] = useState(1);
  const [preview, setPreview] = useState<Transfer | null>(null);
  const [edit, setEdit] = useState<Transfer | null>(null);
  const [history, setHistory] = useState<Transfer | null>(null);
  const [saved, setSaved] = useState(false);
  const [ekspor, setEkspor] = useState(false);
  const [galatEkspor, setGalatEkspor] = useState(false);
  const query = new URLSearchParams(Object.entries(filter).filter(([, value]) => value !== ""));
  const cabang = useApi<{ id: string; nama: string }[]>("/admin/branch-options", aktif);
  const rows = useApi<{ items: Transfer[]; has_more: boolean }>(
    `${path}?${new URLSearchParams([...query, ["halaman", String(halaman)]]).toString()}`,
    aktif,
  );

  function terapkan(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFilter(form);
    setHalaman(1);
  }

  async function unduh() {
    setEkspor(true);
    setGalatEkspor(false);
    try {
      const response = await fetch(`${API_BASE}${path}/export?${query}`, { credentials: "same-origin", cache: "no-store" });
      if (!response.ok) throw new Error("Ekspor gagal");
      const url = URL.createObjectURL(await response.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = "riwayat-transfer.xlsx";
      document.body.append(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setGalatEkspor(true);
    } finally {
      setEkspor(false);
    }
  }

  if (!aktif) return null;

  return (
    <>
      <PageHead title="Riwayat Transfer" sub="Bukti pesanan, top-up Deposit, dan pelunasan Tempo" />
      <div className={styles.stack}>
        <Card>
          <form className={styles.filters} onSubmit={terapkan}>
            <Field label="Dari tanggal transfer" htmlFor="transfer-dari">
              <Input id="transfer-dari" type="date" value={form.dari} max={form.sampai || undefined}
                onChange={(e) => setForm({ ...form, dari: e.target.value })} />
            </Field>
            <Field label="Sampai tanggal transfer" htmlFor="transfer-sampai">
              <Input id="transfer-sampai" type="date" value={form.sampai} min={form.dari || undefined}
                onChange={(e) => setForm({ ...form, sampai: e.target.value })} />
            </Field>
            <Field label="Cabang" htmlFor="transfer-cabang">
              <Select id="transfer-cabang" value={form.cabang} onChange={(e) => setForm({ ...form, cabang: e.target.value })}>
                <option value="">Semua cabang</option>
                {(cabang.data ?? []).map((b) => <option key={b.id} value={b.id}>{b.nama}</option>)}
              </Select>
            </Field>
            <Button type="submit" variant="secondary">Terapkan filter</Button>
          </form>
          <p className="muted small">Bukti tanpa tanggal transfer tampil saat filter tanggal dikosongkan.</p>
          {cabang.galat ? <Notice tone="danger">{cabang.galat}</Notice> : null}
        </Card>
        <Card>
          <div className={styles.toolbar}>
            <strong>Daftar bukti transfer</strong>
            <Button icon="download-simple" variant="secondary" disabled={ekspor} onClick={() => void unduh()}>
              {ekspor ? "Menyiapkan Excel…" : "Ekspor Excel"}
            </Button>
          </div>
          {galatEkspor ? <Notice tone="danger">Ekspor belum berhasil. Coba lagi atau gunakan rentang tanggal yang lebih singkat.</Notice> : null}
          {saved ? <Notice tone="success">Koreksi transfer disimpan dan dicatat di riwayat perubahan.</Notice> : null}
          {rows.galat ? <Notice tone="danger">{rows.galat}</Notice> : null}
          {rows.memuat ? <SkeletonList rows={5} /> : rows.data?.items.length ? (
            <Table stack="wide" caption="Daftar bukti transfer">
              <thead><tr>
                <th scope="col">Tanggal Transfer</th>
                <th scope="col">Cabang</th>
                <th scope="col">Sumber</th>
                <th scope="col">Nomor Rekening Tujuan</th>
                <th scope="col">Atas Nama Rekening Tujuan</th>
                <th scope="col" className="num">Jumlah Nominal</th>
                <th scope="col">Status</th>
                <th scope="col">Tindakan</th>
              </tr></thead>
              <tbody>
                {rows.data.items.map((row) => {
                  const state = status[row.status] ?? { label: "Menunggu verifikasi", tone: "neutral" };
                  return <tr key={row.id}>
                    <td>{row.transfer_date ?? "—"}{row.date_corrected ? <div className="muted small">Koreksi</div> : null}</td>
                    <td>{row.branch}</td>
                    <td>{jenis[row.source] ?? row.source}{row.reference ? <div className="muted small">{row.reference}</div> : null}</td>
                    <td className="tabular">{row.account_number ?? "—"}{row.bank ? <div className="muted small">{row.bank}</div> : null}</td>
                    <td>{row.account_owner ?? "—"}</td>
                    <td className="num tabular">
                      {row.amount === undefined ? "—" : uang.format(row.amount)}
                      {row.amount_source ? <div className="muted small">{labelSumber[row.amount_source]}</div> : null}
                    </td>
                    <td><Badge tone={state.tone}>{state.label}</Badge></td>
                    <td><div className={styles.rowActions}>
                      <Button variant="secondary" onClick={() => setPreview(row)} aria-label={`Lihat bukti ${row.file_name}`}>Lihat bukti</Button>
                      <Button variant="secondary" onClick={() => { setSaved(false); setEdit(row); }} aria-label={`Edit transfer ${row.file_name}`}>Edit</Button>
                      {row.revision > 0 ? <Button variant="ghost" onClick={() => setHistory(row)} aria-label={`Riwayat perubahan ${row.file_name}`}>Riwayat perubahan</Button> : null}
                    </div></td>
                  </tr>;
                })}
              </tbody>
            </Table>
          ) : !rows.galat ? <EmptyState icon="receipt">Belum ada bukti transfer untuk filter ini.</EmptyState> : null}
          <div className={styles.pagination}>
            <span>Halaman {halaman}</span>
            <Button variant="secondary" disabled={halaman <= 1 || rows.memuat} onClick={() => setHalaman(halaman - 1)}>Sebelumnya</Button>
            <Button variant="secondary" disabled={!rows.data?.has_more || rows.memuat} onClick={() => setHalaman(halaman + 1)}>Berikutnya</Button>
          </div>
        </Card>
      </div>
      {preview ? (
        <PratinjauBukti key={preview.id} path={`${path}/${encodeURIComponent(preview.id)}/preview`}
          title="Pratinjau bukti transfer" caption={`${preview.branch} · ${preview.file_name}`} onClose={() => setPreview(null)} />
      ) : null}
      {edit ? <TransferEdit row={edit} onClose={() => { setEdit(null); rows.muatUlang(); }}
        onSaved={() => { setEdit(null); setSaved(true); rows.muatUlang(); }} /> : null}
      {history ? <TransferAudit row={history} onClose={() => setHistory(null)} /> : null}
    </>
  );
}
