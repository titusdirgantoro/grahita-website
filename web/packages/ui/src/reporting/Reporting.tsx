import { useEffect, useMemo, useState, type FormEvent } from "react";

import { Button } from "../components/Button";
import { Card } from "../components/Card";
import { EmptyState } from "../components/EmptyState";
import { Field, Input, Select } from "../components/Field";
import { Notice } from "../components/Notice";
import { PageHead } from "../components/PageHead";
import { SkeletonList } from "../components/Skeleton";

import styles from "./Reporting.module.css";

interface FilterLaporan {
  dari: string;
  sampai: string;
  cabang: string;
  status: string;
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

interface PekerjaanEkspor {
  id: string;
  status: "queued" | "proses" | "selesai" | "gagal";
  nama_file?: string;
  jumlah_baris: number;
  pesan?: string;
}

const kosong: FilterLaporan = { dari: "", sampai: "", cabang: "", status: "" };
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
  const [form, setForm] = useState<FilterLaporan>(kosong);
  const [filter, setFilter] = useState<FilterLaporan>(kosong);
  const [halaman, setHalaman] = useState(1);
  const [pekerjaan, setPekerjaan] = useState<PekerjaanEkspor | null>(null);
  const [sibukEkspor, setSibukEkspor] = useState(false);
  const [galatEkspor, setGalatEkspor] = useState<string | null>(null);

  const path = useMemo(() => {
    const q = new URLSearchParams({ halaman: String(halaman), per_halaman: "25" });
    if (filter.dari) q.set("dari", filter.dari);
    if (filter.sampai) q.set("sampai", filter.sampai);
    if (filter.cabang) q.set("cabang", filter.cabang);
    if (filter.status) q.set("status", filter.status);
    return `${endpoint}/order-lines?${q.toString()}`;
  }, [endpoint, filter, halaman]);
  const laporan = useRequest<HalamanLaporan>(path, true);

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

  const jumlahHalaman = Math.max(1, Math.ceil((laporan.data?.total ?? 0) / (laporan.data?.per_halaman || 25)));

  return (
    <>
      <PageHead title="Reporting" sub="Satu baris per item pesanan, termasuk nama instansinya" />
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
            <Field label="Status" htmlFor="laporan-status">
              <Select id="laporan-status" value={form.status}
                onChange={(e) => setForm((lama) => ({ ...lama, status: e.target.value }))}>
                <option value="">Semua status</option>
                <option value="submitted">Dikirim</option>
                <option value="approved_unpaid">Disetujui, belum lunas</option>
                <option value="done">Selesai</option>
              </Select>
            </Field>
            <Button type="submit" variant="secondary">Terapkan filter</Button>
          </form>
        </Card>
        <Card>
          <div className={styles.toolbar}>
            <div>
              <strong>{laporan.data?.total ?? 0} baris</strong>
              <span className={styles.muted}> · Total {uang.format(laporan.data?.total_subtotal ?? 0)}</span>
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
          {laporan.galat ? <Notice tone="danger">{laporan.galat}</Notice> : null}
          {laporan.memuat ? <SkeletonList rows={5} /> : laporan.data?.items.length ? (
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead><tr>
                  <th scope="col" className={styles.num}>No</th><th scope="col">Tanggal Pemesanan</th><th scope="col">Serial Number</th>
                  <th scope="col">Nama Instansi</th><th scope="col">Cabang</th>
                  <th scope="col" className={styles.num}>Jml Pcs</th><th scope="col">Produk</th>
                  <th scope="col" className={styles.num}>Harga/Pcs</th>
                  <th scope="col" className={styles.num}>Produksi</th><th scope="col" className={styles.num}>PI</th>
                  <th scope="col" className={styles.num}>Expres</th><th scope="col" className={styles.num}>Bea SPV</th>
                  <th scope="col" className={styles.num}>Total Tagihan</th><th scope="col">Ket</th><th scope="col" className={styles.num}>Neraca Saldo</th>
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
            <Button variant="secondary" disabled={halaman <= 1 || laporan.memuat} onClick={() => setHalaman((n) => n - 1)}>Sebelumnya</Button>
            <Button variant="secondary" disabled={halaman >= jumlahHalaman || laporan.memuat} onClick={() => setHalaman((n) => n + 1)}>Berikutnya</Button>
          </div>
        </Card>
      </div>
    </>
  );
}
