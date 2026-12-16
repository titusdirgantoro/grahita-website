import { useEffect, useMemo, useState, type FormEvent } from "react";

import { Button } from "../components/Button";
import { Card } from "../components/Card";
import { EmptyState } from "../components/EmptyState";
import { Field, Input, Select } from "../components/Field";
import { Notice } from "../components/Notice";
import { PageHead } from "../components/PageHead";
import { Segmented } from "../components/Segmented";
import { SkeletonList } from "../components/Skeleton";
import type { ProductCategory } from "../results/Results";

import styles from "./Reporting.module.css";

interface FilterLaporan {
  dari: string;
  sampai: string;
  cabang: string;
  status: string;
  category_id: string;
}

interface BarisLaporan {
  tanggal: string;
  nomor: string;
  versi: number;
  cabang: string;
  line_no: number;
  produk: string;
  nama_instansi: string;
  serial_number: string;
  qty: number;
  harga_dasar?: number;
  produksi?: number;
  pi?: number;
  express?: number;
  bea_spv?: number;
  subtotal: number;
  neraca_saldo: number;
  keterangan?: string;
  status: string;
}

interface HalamanLaporan {
  items: BarisLaporan[];
  total: number;
  total_subtotal: number;
  halaman: number;
  per_halaman: number;
}

interface Saldo {
  saldo_awal: number;
  saldo_akhir: number;
}

interface Mutasi {
  akun: "deposit" | "tempo";
  tanggal: string;
  cabang: string;
  jenis: string;
  mutasi: number;
  saldo: number;
}

interface Neraca {
  deposit: Saldo;
  tempo: Saldo;
  items: Mutasi[];
  total: number;
}

interface PekerjaanEkspor {
  id: string;
  status: "queued" | "proses" | "selesai" | "gagal";
  nama_file?: string;
  jumlah_baris: number;
  pesan?: string;
}

const kosong: FilterLaporan = { dari: "", sampai: "", cabang: "", status: "", category_id: "" };
const uang = new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 });

function pesan(err: unknown) {
  return err instanceof Error ? err.message : "Permintaan belum berhasil. Coba lagi.";
}

interface ReportingProps {
  endpoint: string;
  api: {
    get<T>(path: string): Promise<T>;
    post<T>(path: string, body: unknown): Promise<T>;
  };
  useRequest<T>(path: string, enabled: boolean): { data: T | null; memuat: boolean; galat: string | null };
  branches?: { id: string; nama: string }[];
  fixedBranch?: string;
}

export function Reporting({ endpoint, api, useRequest, branches, fixedBranch }: ReportingProps) {
  const [view, setView] = useState<"items" | "ledger">("items");
  const [form, setForm] = useState<FilterLaporan>(kosong);
  const [filter, setFilter] = useState<FilterLaporan>(kosong);
  const [halaman, setHalaman] = useState(1);
  const [pekerjaan, setPekerjaan] = useState<PekerjaanEkspor | null>(null);
  const [sibukEkspor, setSibukEkspor] = useState(false);
  const [galatEkspor, setGalatEkspor] = useState<string | null>(null);

  const query = useMemo(() => {
    const q = new URLSearchParams({ halaman: String(halaman), per_halaman: "25" });
    if (filter.dari) q.set("dari", filter.dari);
    if (filter.sampai) q.set("sampai", filter.sampai);
    if (filter.cabang) q.set("cabang", filter.cabang);
    if (filter.status) q.set("status", filter.status);
    if (filter.category_id) q.set("category_id", filter.category_id);
    return q.toString();
  }, [filter, halaman]);
  const laporan = useRequest<HalamanLaporan>(`${endpoint}/order-lines?${query}`, view === "items");
  const ledger = useRequest<Neraca>(`${endpoint}/ledger?${query}`, view === "ledger");
  const categories = useRequest<ProductCategory[]>("/product-categories", true);

  useEffect(() => {
    if (!pekerjaan || pekerjaan.status === "selesai" || pekerjaan.status === "gagal") return;
    let hidup = true;
    const timer = window.setTimeout(() => {
      void api.get<PekerjaanEkspor>(`${endpoint}/export/${pekerjaan.id}`)
        .then((hasil) => { if (hidup) setPekerjaan(hasil); })
        .catch((err: unknown) => {
          if (hidup) {
            setGalatEkspor(pesan(err));
            setPekerjaan(null);
          }
        });
    }, 2000);
    return () => { hidup = false; window.clearTimeout(timer); };
  }, [api, endpoint, pekerjaan]);

  function terapkan(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setHalaman(1);
    setFilter({ ...form });
    setPekerjaan(null);
    setGalatEkspor(null);
  }

  async function mulaiEkspor() {
    setSibukEkspor(true);
    setGalatEkspor(null);
    try {
      const hasil = await api.post<PekerjaanEkspor>(`${endpoint}/export`, {
        dari: filter.dari,
        sampai: filter.sampai,
        cabang: filter.cabang ? [filter.cabang] : [],
        status: filter.status,
        ...(filter.category_id ? { category_id: filter.category_id } : {}),
      });
      setPekerjaan(hasil);
    } catch (err) {
      setGalatEkspor(pesan(err));
    } finally {
      setSibukEkspor(false);
    }
  }

  async function unduhEkspor() {
    if (!pekerjaan) return;
    setGalatEkspor(null);
    try {
      const hasil = await api.get<{ url: string }>(`${endpoint}/export/${pekerjaan.id}/download`);
      window.open(hasil.url, "_blank", "noopener,noreferrer");
    } catch (err) {
      setGalatEkspor(pesan(err));
    }
  }

  const active = view === "ledger" ? ledger : laporan;
  const jumlahHalaman = Math.max(1, Math.ceil((active.data?.total ?? 0) / (view === "ledger" ? 25 : laporan.data?.per_halaman || 25)));

  return (
    <>
      <PageHead title="Reporting" actions={<Segmented label="Jenis laporan" value={view}
        options={[{ value: "items", label: "Item pesanan" }, { value: "ledger", label: "Neraca saldo" }]}
        onChange={(next) => { setView(next); setHalaman(1); }} />} />
      <div className={styles.stack}>
        <Card>
          <form className={styles.filters} onSubmit={terapkan}>
            <Field label="Dari tanggal" htmlFor="laporan-dari">
              <Input id="laporan-dari" type="date" value={form.dari} max={form.sampai || undefined}
                onChange={(e) => setForm((lama) => ({ ...lama, dari: e.target.value }))} />
            </Field>
            <Field label="Sampai tanggal" htmlFor="laporan-sampai">
              <Input id="laporan-sampai" type="date" value={form.sampai} min={form.dari || undefined}
                onChange={(e) => setForm((lama) => ({ ...lama, sampai: e.target.value }))} />
            </Field>
            <Field label="Cabang" htmlFor="laporan-cabang">
              {fixedBranch !== undefined ? <Input id="laporan-cabang" value={fixedBranch} readOnly /> :
              <Select id="laporan-cabang" value={form.cabang}
                onChange={(e) => setForm((lama) => ({ ...lama, cabang: e.target.value }))}>
                <option value="">Semua cabang</option>
                {(branches ?? []).map((c) => <option key={c.id} value={c.id}>{c.nama}</option>)}
              </Select>}
            </Field>
            {view === "items" ? <Field label="Status" htmlFor="laporan-status">
              <Select id="laporan-status" value={form.status}
                onChange={(e) => setForm((lama) => ({ ...lama, status: e.target.value }))}>
                <option value="">Semua status</option>
                <option value="submitted">Dikirim</option>
                <option value="approved_unpaid">Disetujui, belum lunas</option>
                <option value="done">Selesai</option>
              </Select>
            </Field> : null}
            {view === "items" ? <Field label="Kategori produk" htmlFor="laporan-kategori" error={categories.galat}>
              <Select id="laporan-kategori" value={form.category_id} disabled={categories.memuat || !!categories.galat}
                onChange={(e) => setForm((lama) => ({ ...lama, category_id: e.target.value }))}>
                <option value="">Semua kategori</option>
                {(categories.data ?? []).map((row) => <option key={row.id} value={row.id}>{row.nama}</option>)}
              </Select>
            </Field> : null}
            <Button type="submit" variant="secondary">Terapkan filter</Button>
          </form>
        </Card>
        <Card>
          <div className={styles.toolbar}>
            <div>
              {active.data ? <strong>{active.data.total} {view === "ledger" ? "mutasi" : "baris"}</strong> : null}
              {view === "items" && laporan.data ? <span className={styles.muted}> · Total {uang.format(laporan.data.total_subtotal)}</span> : null}
            </div>
            <Button variant="secondary" icon="download-simple" onClick={() => void mulaiEkspor()}
              disabled={sibukEkspor || pekerjaan?.status === "queued" || pekerjaan?.status === "proses"}>
              {sibukEkspor ? "Menyiapkan…" : "Ekspor Excel"}
            </Button>
          </div>
          {galatEkspor ? <Notice tone="danger">{galatEkspor}</Notice> : null}
          {pekerjaan?.status === "queued" || pekerjaan?.status === "proses"
            ? <Notice tone="info">Ekspor sedang diproses. Berkas akan tersedia di sini.</Notice> : null}
          {pekerjaan?.status === "gagal" ? <Notice tone="danger">{pekerjaan.pesan || "Ekspor gagal."}</Notice> : null}
          {pekerjaan?.status === "selesai" ? (
            <div className={styles.download}>
              <span>{pekerjaan.jumlah_baris} baris siap diunduh.</span>
              <Button variant="primary" icon="download-simple" onClick={() => void unduhEkspor()}>Unduh Excel</Button>
            </div>
          ) : null}
          {active.galat ? <Notice tone="danger">{active.galat}</Notice> : null}
          {active.memuat ? <SkeletonList rows={5} /> : active.galat ? null : view === "ledger" ? (
            ledger.data ? <LedgerSummary data={ledger.data} /> : null
          ) : laporan.data?.items.length ? (
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead><tr>
                  <th scope="col" className={styles.num}>No</th><th scope="col">Tanggal Pemesanan</th><th scope="col">Serial Number</th>
                  <th scope="col">Nama Instansi</th><th scope="col">Cabang</th>
                  <th scope="col" className={styles.num}>Jml Pcs</th><th scope="col">Produk</th>
                  <th scope="col" className={styles.num}>Harga/Pcs</th>
                  <th scope="col" className={styles.num}>Produksi</th><th scope="col" className={styles.num}>PI</th>
                  <th scope="col" className={styles.num}>Expres</th><th scope="col" className={styles.num}>Bea SPV</th>
                  <th scope="col" className={styles.num}>Total Tagihan</th><th scope="col">Ket</th><th scope="col" className={styles.num}>Akumulasi penjualan</th>
                </tr></thead>
                <tbody>{laporan.data.items.map((baris) => (
                  <tr key={`${baris.nomor}-${baris.versi}-${baris.line_no}`}>
                    <td className={styles.num}>{baris.line_no}</td><td>{baris.tanggal || "—"}</td><td>{baris.serial_number || "—"}</td>
                    <td>{baris.nama_instansi || "—"}</td><td>{baris.cabang}</td>
                    <td className={styles.num}>{baris.qty}</td><td>{baris.produk}</td>
                    <td className={styles.num}>{uang.format(baris.harga_dasar ?? 0)}</td>
                    <td className={styles.num}>{uang.format(baris.produksi ?? baris.subtotal)}</td>
                    <td className={styles.num}>{baris.pi ? uang.format(baris.pi) : "—"}</td>
                    <td className={styles.num}>{baris.express ? uang.format(baris.express) : "—"}</td>
                    <td className={styles.num}>{baris.bea_spv ? uang.format(baris.bea_spv) : "—"}</td>
                    <td className={styles.num}>{uang.format(baris.subtotal)}</td><td>{baris.keterangan || "—"}</td><td className={styles.num}>{uang.format(baris.neraca_saldo ?? 0)}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          ) : <EmptyState icon="chart-line">Belum ada baris laporan untuk filter ini.</EmptyState>}
          <div className={styles.pagination}>
            <span>Halaman {halaman} dari {jumlahHalaman}</span>
            <Button variant="secondary" disabled={halaman <= 1 || active.memuat} onClick={() => setHalaman((n) => n - 1)}>Sebelumnya</Button>
            <Button variant="secondary" disabled={halaman >= jumlahHalaman || active.memuat} onClick={() => setHalaman((n) => n + 1)}>Berikutnya</Button>
          </div>
        </Card>
      </div>
    </>
  );
}

function LedgerSummary({ data }: { data: Neraca }) {
  return (
    <div className={styles.stack}>
      <div className={styles.balances}>
        {([["Saldo Deposit", data.deposit], ["Piutang Tempo", data.tempo]] as const).map(([label, row]) => (
          <section className={styles.balance} key={label}>
            <h2>{label}</h2>
            <dl>
              <div><dt>Saldo awal</dt><dd>{uang.format(row.saldo_awal)}</dd></div>
              <div><dt>Saldo akhir</dt><dd>{uang.format(row.saldo_akhir)}</dd></div>
            </dl>
          </section>
        ))}
      </div>
      {data.items.length ? <ul className={styles.movements}>
        {data.items.map((row, index) => (
          <li key={`${row.akun}-${row.tanggal}-${row.cabang}-${index}`}>
            <div><strong>{row.jenis}</strong><br /><span className={styles.muted}>{row.tanggal} · {row.cabang} · {row.akun === "deposit" ? "Deposit" : "Tempo"}</span></div>
            <div><strong>{row.mutasi > 0 ? "+" : ""}{uang.format(row.mutasi)}</strong><br /><span className={styles.muted}>Saldo {uang.format(row.saldo)}</span></div>
          </li>
        ))}
      </ul> : <EmptyState icon="wallet">Tidak ada mutasi pada periode ini.</EmptyState>}
    </div>
  );
}
