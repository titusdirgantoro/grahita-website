import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { ApiClientError, api } from "@grahita/api-client";
import {
  Badge,
  Button,
  Card,
  CardHead,
  EmptyState,
  Field,
  Form,
  Input,
  Modal,
  Notice,
  PageHead,
  Segmented,
  Select,
  SkeletonList,
  SwitchRow,
  useToast,
  type ProductCategory,
} from "@grahita/ui";

import styles from "./admin-pages.module.css";
import { BarAlat, GridKartu, KartuMaster, kartuMasterStyles } from "./kartu-master";
import { hitungTarif, persenKeRasio, rasioKePersen } from "./tarif";
import { useSesi } from "../session";
import { useApi } from "../useApi";

/** Produk pada master katalog (PRD §4.5 AP-KAT-01). */
export interface Produk {
  id: string;
  kode?: string;
  category_id?: string;
  nama: string;
  jenis: "reguler" | "sertifikat";
  deskripsi?: string;
  harga_default: number;
  urutan: number;
  is_active: boolean;
}

/** Kolom cabang pada matriks harga. */
interface KolomCabang {
  id: string;
  nama: string;
  is_active: boolean;
}

/**
 * Satu sel matriks yang berisi harga (sel kosong = tidak dijual). `harga`
 * adalah tarif final hitungan server dari HJM, PI (rasio desimal), dan SPV;
 * sel harga lama tanpa rincian berkomponen null dengan sumber "legacy".
 */
interface SelHarga {
  branch_id: string;
  product_id: string;
  harga: number;
  hjm: number | null;
  p1: string | null;
  express: number | null;
  spv: number | null;
  sumber: "import" | "manual" | "legacy";
}

/** Sel yang sedang dibuka di editor tarif. */
interface EditSel {
  produk: Produk;
  cabang: KolomCabang;
  sel: SelHarga | null;
}

interface Matriks {
  produk: Produk[];
  cabang: KolomCabang[];
  sel: SelHarga[];
}

interface FormProduk {
  id?: string;
  sumber?: Produk;
  kode: string;
  category_id: string;
  nama: string;
  jenis: "reguler" | "sertifikat";
  harga_default: string;
  urutan: string;
  is_active: boolean;
}

const PRODUK_BARU: FormProduk = {
  kode: "",
  category_id: "",
  nama: "",
  jenis: "reguler",
  harga_default: "0",
  urutan: "0",
  is_active: true,
};

const rupiah = new Intl.NumberFormat("id-ID", {
  style: "currency",
  currency: "IDR",
  maximumFractionDigits: 0,
});

const bilangan = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 0 });

function pesanGalat(err: unknown): string {
  if (err instanceof ApiClientError) return err.message;
  return "Terjadi kesalahan. Coba lagi.";
}

/** angka mengubah masukan longgar pada form produk menjadi bilangan bulat harga. */
function angka(raw: string): number | null {
  const bersih = raw.replace(/[^0-9]/g, "");
  if (bersih === "") return null;
  return Number.parseInt(bersih, 10);
}

/**
 * angkaTarif hanya menerima bilangan bulat non-negatif. Editor tarif tidak
 * boleh mengubah diam-diam `-1` menjadi `1` atau `1.5` menjadi `15`, karena
 * angka itu langsung memengaruhi harga jual cabang.
 */
function angkaTarif(raw: string): number | null {
  const teks = raw.trim();
  if (!/^\d+$/.test(teks)) return null;
  const nilai = Number(teks);
  return Number.isSafeInteger(nilai) ? nilai : null;
}

/**
 * KatalogPage — /katalog (Manager & Superadmin): tab Produk untuk CRUD master
 * produk dan tab Matriks harga untuk grid Produk × Cabang (PRD §4.5).
 *
 * Aturan yang tampak di UI tetapi ditegakkan server:
 *  - sel kosong = produk tidak dijual ke cabang itu (tidak muncul di portal
 *    cabang dan tidak bisa dipesan),
 *  - harga sel selalu dihitung server dari HJM + HJM×PI + SPV; admin hanya
 *    mengisi komponennya,
 *  - produk Sertifikat selalu berharga 0 (harga default maupun harga cabang),
 *  - harga default bukan cadangan katalog: ia hanya nilai awal saat mengisi
 *    sel matriks.
 */
export function KatalogPage({ categoryId }: { categoryId?: string } = {}) {
  const { peran } = useSesi();
  const canPrice = peran === "superadmin";
  const [tab, setTab] = useState<"produk" | "matriks">("produk");
  return (
    <>
      <PageHead
        title="Katalog product"
        sub="Produk dan matriks harga per cabang"
        actions={
          <Segmented
            label="Tampilan katalog"
            options={[
              { value: "produk", label: "Produk" },
              { value: "matriks", label: "Matriks harga" },
            ]}
            value={tab}
            onChange={setTab}
          />
        }
      />
      {tab === "produk" ? <TabProduk canPrice={canPrice} initialCategory={categoryId} /> : <TabMatriks canPrice={canPrice} />}
    </>
  );
}

/** TabProduk menampilkan master produk beserta CRUD-nya. */
export function TabProduk({ canPrice = true, initialCategory = "" }: { canPrice?: boolean; initialCategory?: string } = {}) {
  const { tampilkan } = useToast();
  const categories = useApi<ProductCategory[]>("/product-categories");
  const [rows, setRows] = useState<Produk[] | null>(null);
  const [memuat, setMemuat] = useState(true);
  const [galat, setGalat] = useState<string | null>(null);
  const [sibuk, setSibuk] = useState("");
  const [form, setForm] = useState<FormProduk | null>(null);
  const [galatForm, setGalatForm] = useState<string | null>(null);
  const [errorFields, setErrorFields] = useState<Record<string, string>>({});
  const kodeInput = useRef<HTMLInputElement>(null);
  const sumberDuplikat = form?.sumber;

  useEffect(() => {
    if (sumberDuplikat) kodeInput.current?.focus();
  }, [sumberDuplikat]);

  const [q, setQ] = useState("");
  const [category, setCategory] = useState(initialCategory);
  const [jenis, setJenis] = useState("");
  const [aktif, setAktif] = useState("");

  const query = useMemo(() => {
    const p = new URLSearchParams();
    if (q.trim()) p.set("q", q.trim());
    if (category) p.set("category_id", category);
    if (jenis) p.set("jenis", jenis);
    if (aktif) p.set("aktif", aktif);
    const s = p.toString();
    return s ? `?${s}` : "";
  }, [q, jenis, aktif, category]);

  const muat = useCallback(async () => {
    setMemuat(true);
    try {
      setRows(await api.get<Produk[]>(`/admin/products${query}`));
      setGalat(null);
    } catch (err) {
      setGalat(pesanGalat(err));
    } finally {
      setMemuat(false);
    }
  }, [query]);

  useEffect(() => {
    void muat();
  }, [muat]);

  async function simpan() {
    if (!form) return;
    setGalatForm(null);
    setErrorFields({});
    const kode = form.kode.trim();
    if (form.sumber) {
      if (!kode) {
        setErrorFields({ kode: "Isi kode produk untuk salinan ini." });
        return;
      }
      if (form.category_id === (form.sumber.category_id ?? "") &&
          kode.toUpperCase() === form.sumber.kode?.trim().toUpperCase()) {
        setErrorFields({ kode: "Gunakan kode lain atau pilih kategori lain." });
        return;
      }
    }

    setSibuk("form");
    const muatan = {
      kode,
      ...(form.category_id || formRow?.category_id ? { category_id: form.category_id } : {}),
      nama: form.nama.trim(),
      jenis: form.jenis,
      ...(form.sumber?.deskripsi ? { deskripsi: form.sumber.deskripsi } : {}),
      ...(canPrice ? { harga_default: angka(form.harga_default) ?? 0 } : {}),
      urutan: angka(form.urutan) ?? 0,
      is_active: form.is_active,
    };
    try {
      if (form.id) {
        await api.put(`/admin/products/${form.id}`, muatan);
        tampilkan(`Produk ${muatan.nama} disimpan`);
      } else {
        await api.post("/admin/products", muatan);
        tampilkan(`Produk ${muatan.nama} ${form.sumber ? "diduplikat" : "ditambahkan"}`);
      }
      setForm(null);
      await muat();
    } catch (err) {
      if (err instanceof ApiClientError && err.code === "KODE_TAKEN") {
        setErrorFields({ kode: "Kode ini sudah dipakai dalam kategori yang dipilih." });
      } else {
        setGalatForm(pesanGalat(err));
        if (err instanceof ApiClientError) setErrorFields(err.mapFields);
      }
    } finally {
      setSibuk("");
    }
  }

  async function hapus(row: Produk) {
    setSibuk(row.id);
    try {
      await api.delete(`/admin/products/${row.id}`);
      tampilkan(`Produk ${row.nama} dihapus`);
      await muat();
    } catch (err) {
      setGalat(pesanGalat(err));
    } finally {
      setSibuk("");
    }
  }

  function bukaFormProduk(p: Produk, duplikat = false) {
    setGalatForm(null);
    setErrorFields({});
    setForm({
      ...(duplikat ? { sumber: p } : { id: p.id }),
      kode: p.kode ?? "",
      category_id: p.category_id ?? "",
      nama: p.nama,
      jenis: p.jenis,
      harga_default: duplikat && !canPrice ? "0" : String(p.harga_default),
      urutan: String(p.urutan),
      is_active: p.is_active,
    });
  }

  const formRow = form?.id ? (rows ?? []).find((r) => r.id === form.id) ?? null : null;

  return (
    <>
      <BarAlat info={rows ? `${rows.length} produk ditampilkan` : undefined}>
        <Input
          aria-label="Cari produk"
          placeholder="Cari nama atau kode"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <Select aria-label="Jenis produk" value={jenis} onChange={(e) => setJenis(e.target.value)}>
          <option value="">Semua jenis</option>
          <option value="reguler">Reguler</option>
          <option value="sertifikat">Sertifikat</option>
        </Select>
        <Select aria-label="Status produk" value={aktif} onChange={(e) => setAktif(e.target.value)}>
          <option value="">Semua status</option>
          <option value="true">Aktif</option>
          <option value="false">Nonaktif</option>
        </Select>
        <Select aria-label="Kategori produk" value={category} onChange={(e) => setCategory(e.target.value)} disabled={categories.memuat || !!categories.galat}>
          <option value="">Semua kategori</option>
          {(categories.data ?? []).map((item) => <option key={item.id} value={item.id}>{item.nama}</option>)}
        </Select>
        <Button
          variant="primary"
          icon="plus"
          onClick={() => {
            setGalatForm(null);
            setErrorFields({});
            setForm({ ...PRODUK_BARU, category_id: category });
          }}
        >
          Tambah produk
        </Button>
      </BarAlat>
      {galat ? (
        <div style={{ marginBottom: 12 }}>
          <Notice tone="danger">{galat}</Notice>
        </div>
      ) : null}
      {memuat ? (
        <Card>
          <SkeletonList rows={3} />
        </Card>
      ) : !rows || rows.length === 0 ? (
        <Card>
          <EmptyState icon="tag">Belum ada produk yang cocok dengan filter.</EmptyState>
        </Card>
      ) : (
        <GridKartu label="Daftar produk">
          {rows.map((p) => (
            <KartuMaster
              key={p.id}
              judul={p.nama}
              redup={!p.is_active}
              onBuka={() => bukaFormProduk(p)}
              status={<Badge tone={p.is_active ? "success" : "neutral"}>{p.is_active ? "Aktif" : "Nonaktif"}</Badge>}
              sub={[p.kode ? `Kode ${p.kode}` : "Tanpa kode", categories.data?.find((item) => item.id === p.category_id)?.nama].filter(Boolean).join(" · ")}
              kaki={
                <>
                  {p.jenis === "sertifikat" ? <Badge tone="info">Sertifikat</Badge> : <Badge tone="neutral">Reguler</Badge>}
                  <span className="muted small">{`Urutan ${p.urutan}`}</span>
                </>
              }
            >
              <span className={kartuMasterStyles.angka}>{rupiah.format(p.jenis === "sertifikat" ? 0 : p.harga_default)}</span>
              <span className="muted small">{p.jenis === "sertifikat" ? "Tanpa harga jual" : "Harga default"}</span>
              {p.deskripsi ? <span className={kartuMasterStyles.klip}>{p.deskripsi}</span> : null}
            </KartuMaster>
          ))}
        </GridKartu>
      )}
      <p className="muted small" style={{ marginTop: 12 }}>
        Klik kartu untuk melihat dan mengubah detail produk. Harga jual per cabang diatur di tab Matriks
        harga. Produk nonaktif tidak muncul di portal cabang. Produk yang sudah dipakai di pesanan
        atau Upload Hasil hanya bisa dinonaktifkan.
      </p>

      <Modal
        open={form !== null}
        title={form?.sumber ? "Duplikat produk" : form?.id ? "Detail produk" : "Tambah produk"}
        onClose={() => setForm(null)}
        footer={
          <>
            {formRow ? (
              <div className={kartuMasterStyles.footKiri}>
                <Button
                  variant="secondary"
                  icon="copy"
                  disabled={sibuk === "form"}
                  onClick={() => bukaFormProduk(formRow, true)}
                >
                  Duplikat
                </Button>
                {canPrice ? (
                  <Button
                    variant="danger-ghost"
                    icon="trash"
                    disabled={sibuk === "form" || sibuk === formRow.id}
                    onClick={() => {
                      if (!window.confirm(`Hapus produk ${formRow.nama} beserta variannya? Tindakan ini tidak bisa dibatalkan.`)) return;
                      setForm(null);
                      void hapus(formRow);
                    }}
                  >
                    Hapus
                  </Button>
                ) : null}
              </div>
            ) : null}
            <Button variant="secondary" onClick={() => setForm(null)}>
              Batal
            </Button>
            <Button
              variant="primary"
              disabled={sibuk === "form" || !form?.nama}
              onClick={() => void simpan()}
            >
              Simpan
            </Button>
          </>
        }
      >
        {form ? (
          <Form>
            {galatForm ? <Notice tone="danger">{galatForm}</Notice> : null}
            <Field label="Nama produk" htmlFor="kat-nama" error={errorFields.nama || errorFields.katalog}>
              <Input id="kat-nama" value={form.nama} onChange={(e) => setForm({ ...form, nama: e.target.value })} />
            </Field>
            <Field label="Kode produk" htmlFor="kat-kode" hint="Kode harus unik dalam kategori yang sama." error={errorFields.kode}>
              <Input
                ref={kodeInput}
                id="kat-kode"
                value={form.kode}
                maxLength={40}
                aria-required={!!form.sumber}
                onChange={(e) => {
                  setForm({ ...form, kode: e.target.value });
                  setErrorFields(({ kode: _kode, ...lainnya }) => lainnya);
                }}
              />
            </Field>
            <Field label="Kategori produk" htmlFor="kat-kategori" error={categories.galat ?? errorFields.category_id}>
              <Select id="kat-kategori" value={form.category_id} onChange={(e) => {
                setForm({ ...form, category_id: e.target.value });
                setErrorFields(({ kode: _kode, ...lainnya }) => lainnya);
              }}
                disabled={categories.memuat || !!categories.galat}>
                <option value="">Tanpa kategori</option>
                {(categories.data ?? []).map((item) => <option key={item.id} value={item.id}>{item.nama}</option>)}
              </Select>
            </Field>
            <Field label="Jenis" htmlFor="kat-jenis">
              <Select
                id="kat-jenis"
                value={form.jenis}
                disabled={!canPrice && !!form.id}
                onChange={(e) => {
                  const j = e.target.value as FormProduk["jenis"];
                  setForm({ ...form, jenis: j, harga_default: j === "sertifikat" ? "0" : form.harga_default });
                }}
              >
                <option value="reguler">Reguler</option>
                <option value="sertifikat">Sertifikat</option>
              </Select>
            </Field>

            <Field
              label="Harga default"
              htmlFor="kat-harga"
              hint={
                form.jenis === "sertifikat"
                  ? "Produk Sertifikat selalu berharga 0."
                  : "Bukan cadangan katalog: harga jual ditentukan matriks per cabang."
              }
              error={errorFields.harga_default}
            >
              <Input
                id="kat-harga"
                inputMode="numeric"
                disabled={form.jenis === "sertifikat" || !canPrice}
                value={form.harga_default}
                onChange={(e) => setForm({ ...form, harga_default: e.target.value })}
              />
            </Field>
            <Field label="Urutan tampil" htmlFor="kat-urutan" error={errorFields.urutan}>
              <Input
                id="kat-urutan"
                inputMode="numeric"
                value={form.urutan}
                onChange={(e) => setForm({ ...form, urutan: e.target.value })}
              />
            </Field>
            <SwitchRow
              checked={form.is_active}
              onChange={(v) => setForm({ ...form, is_active: v })}
              label="Aktif"
              hint="Hanya produk aktif dengan harga cabang yang bisa dipesan."
            />
          </Form>
        ) : null}
      </Modal>
    </>
  );
}

/** rincianSel meringkas komponen sel sebagai "HJM · PI · SPV". */
function rincianSel(sel: SelHarga): string {
  if (sel.hjm === null || sel.p1 === null || sel.spv === null) return "Tanpa rincian";
  return `${bilangan.format(sel.hjm)} · ${rasioKePersen(sel.p1)}% · ${bilangan.format(sel.spv)}`;
}

/** TabMatriks menampilkan grid Produk × Cabang; tiap sel dibuka di editor tarif. */
export function TabMatriks({ canPrice = true }: { canPrice?: boolean } = {}) {
  const { tampilkan } = useToast();
  const [data, setData] = useState<Matriks | null>(null);
  const [memuat, setMemuat] = useState(true);
  const [galat, setGalat] = useState<string | null>(null);
  const [sibuk, setSibuk] = useState("");
  const [q, setQ] = useState("");
  const [branchQ, setBranchQ] = useState("");
  const [sumber, setSumber] = useState("");
  const [tujuan, setTujuan] = useState("");
  const [edit, setEdit] = useState<EditSel | null>(null);

  const query = useMemo(() => {
    const p = new URLSearchParams({ aktif: "true" });
    if (q.trim()) p.set("q", q.trim());
    if (branchQ.trim()) p.set("branch_q", branchQ.trim());
    return `?${p.toString()}`;
  }, [q, branchQ]);

  const muat = useCallback(async () => {
    setMemuat(true);
    try {
      setData(await api.get<Matriks>(`/admin/prices${query}`));
      setGalat(null);
    } catch (err) {
      setGalat(pesanGalat(err));
    } finally {
      setMemuat(false);
    }
  }, [query]);

  useEffect(() => {
    void muat();
  }, [muat]);

  /**
   * simpanSel mengirim komponen satu sel lewat batch edit (komponen null =
   * tidak dijual), lalu memuat ulang matriks agar sel menampilkan tarif dan
   * rincian yang dihitung server.
   */
  async function simpanSel(target: EditSel, komponen: { hjm: number; p1: string; express: number; spv: number } | null) {
    setSibuk(`${target.cabang.id}:${target.produk.id}`);
    try {
      await api.put("/admin/prices", {
        items: [
          komponen
            ? { branch_id: target.cabang.id, product_id: target.produk.id, ...komponen }
            : { branch_id: target.cabang.id, product_id: target.produk.id, hjm: null },
        ],
      });
      setEdit(null);
      tampilkan(
        komponen === null
          ? `${target.produk.nama} tidak dijual ke ${target.cabang.nama}`
          : `Tarif ${target.produk.nama} untuk ${target.cabang.nama} disimpan`,
      );
      await muat();
      return null;
    } catch (err) {
      return pesanGalat(err);
    } finally {
      setSibuk("");
    }
  }

  async function salin() {
    if (!sumber || !tujuan) return;
    setSibuk("salin");
    setGalat(null);
    try {
      const muatan =
        tujuan === "semua" ? { from_branch_id: sumber, semua: true } : { from_branch_id: sumber, to_branch_ids: [tujuan] };
      const hasil = await api.post<{ jumlah: number; salinan: { branch_id: string }[] }>("/admin/prices/copy", muatan);
      tampilkan(`Harga disalin ke ${hasil.salinan.length} cabang (${hasil.jumlah} produk)`);
      await muat();
    } catch (err) {
      setGalat(pesanGalat(err));
    } finally {
      setSibuk("");
    }
  }

  const selDari = (cabang: string, produk: string): SelHarga | null =>
    data?.sel.find((s) => s.branch_id === cabang && s.product_id === produk) ?? null;

  return (
    <Card>
      <CardHead
        title="Matriks harga"
        tools={
          <div className={styles.row}>
            <Input
              aria-label="Cari produk"
              placeholder="Cari produk"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
            <Input
              aria-label="Cari cabang"
              placeholder="Cari cabang"
              value={branchQ}
              onChange={(e) => setBranchQ(e.target.value)}
            />
          </div>
        }
      />
      {galat ? (
        <div style={{ marginBottom: 12 }}>
          <Notice tone="danger">{galat}</Notice>
        </div>
      ) : null}
      <p className="muted small" style={{ marginBottom: 12 }}>
        Setiap sel berisi tarif per item = <strong>HJM + (HJM × PI) + SPV</strong>, dihitung server dan
        dibulatkan ke rupiah terdekat. Baris kecil di bawah tarif menunjukkan HJM, PI, dan SPV.
        {canPrice ? " Pilih sel untuk mengubah tarifnya." : ""}
      </p>
      {memuat ? (
        <SkeletonList rows={4} />
      ) : !data || data.produk.length === 0 ? (
        <EmptyState icon="squares-four">Belum ada produk aktif yang cocok dengan filter.</EmptyState>
      ) : data.cabang.length === 0 ? (
        <EmptyState icon="squares-four">Belum ada cabang yang cocok dengan pencarian.</EmptyState>
      ) : (
        <div className={styles.matrixWrap}>
          <table className={styles.matrix} aria-label="Matriks harga produk per cabang">
            <thead>
              <tr>
                <th scope="col">Produk</th>
                {data.cabang.map((c) => (
                  <th scope="col" key={c.id} className={c.is_active ? undefined : styles.offCol}>
                    {c.nama}
                    {!c.is_active ? <span className="muted small"> (nonaktif)</span> : null}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.produk.map((p) => (
                <tr key={p.id}>
                  <th scope="row">
                    <div className={styles.row}>
                      <span>{p.nama}</span>
                      {p.jenis === "sertifikat" ? <Badge tone="info">Sertifikat</Badge> : null}
                    </div>
                  </th>
                  {data.cabang.map((c) => {
                    const sel = selDari(c.id, p.id);
                    return (
                      <td key={c.id}>
                        {!canPrice ? (
                          <span className={styles.selRincian}>{sel ? `${rupiah.format(sel.harga - (sel.express ?? 0))} · ${rincianSel(sel)}` : "Tidak dijual"}</span>
                        ) : <button
                          type="button"
                          className={sel ? styles.selTarif : `${styles.selTarif} ${styles.selKosong}`}
                          aria-label={`Tarif ${p.nama} untuk ${c.nama}`}
                          title={sel ? `HJM · PI · SPV: ${rincianSel(sel)}` : "Tidak dijual ke cabang ini"}
                          disabled={sibuk === `${c.id}:${p.id}`}
                          onClick={() => setEdit({ produk: p, cabang: c, sel })}
                        >
                          {sel ? (
                            <>
                              <span className={styles.selHarga}>{rupiah.format(sel.harga - (sel.express ?? 0))}</span>
                              <span className={styles.selRincian}>{rincianSel(sel)}</span>
                            </>
                          ) : (
                            <span className={styles.selRincian}>Tidak dijual</span>
                          )}
                        </button>}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="muted small" style={{ marginTop: 12 }}>
        Sel <strong>Tidak dijual</strong> berarti produk tidak tampil di portal cabang dan tidak bisa
        dipesan. Setiap perubahan tersimpan sebagai versi tarif baru dan tercatat di audit log.
      </p>

      {canPrice ? <><div className={styles.salinBar}>
        <Field label="Salin harga dari" htmlFor="kat-sumber">
          <Select id="kat-sumber" value={sumber} onChange={(e) => setSumber(e.target.value)}>
            <option value="">Pilih cabang sumber</option>
            {(data?.cabang ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.nama}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Ke" htmlFor="kat-tujuan">
          <Select id="kat-tujuan" value={tujuan} onChange={(e) => setTujuan(e.target.value)}>
            <option value="">Pilih tujuan</option>
            <option value="semua">Semua cabang lain</option>
            {(data?.cabang ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.nama}
              </option>
            ))}
          </Select>
        </Field>
        <Button variant="primary" disabled={!sumber || !tujuan || sibuk === "salin"} onClick={() => void salin()}>
          Salin harga
        </Button>
      </div>
      <p className="muted small">
        Salin harga <strong>menggantikan</strong> matriks cabang tujuan dengan isi cabang sumber, termasuk HJM,
        PI dan SPV-nya.
      </p></> : null}

      {edit ? (
        <EditorTarif
          key={`${edit.cabang.id}:${edit.produk.id}`}
          edit={edit}
          sibuk={sibuk === `${edit.cabang.id}:${edit.produk.id}`}
          onTutup={() => setEdit(null)}
          onSimpan={(komponen) => simpanSel(edit, komponen)}
        />
      ) : null}
    </Card>
  );
}

/**
 * EditorTarif mengubah komponen satu sel: HJM dan SPV dalam Rupiah, PI dalam
 * persen. Tarif final di pratinjau dihitung dengan rumus yang sama seperti
 * server; yang tersimpan tetap hasil hitungan server.
 */
function EditorTarif({
  edit,
  sibuk,
  onTutup,
  onSimpan,
}: {
  edit: EditSel;
  sibuk: boolean;
  onTutup: () => void;
  onSimpan: (komponen: { hjm: number; p1: string; express: number; spv: number } | null) => Promise<string | null>;
}) {
  const { produk, cabang, sel } = edit;
  const sertifikat = produk.jenis === "sertifikat";
  const tanpaRincian = sel !== null && (sel.hjm === null || sel.p1 === null || sel.spv === null);
  const [hjm, setHjm] = useState(
    sertifikat ? "0" : sel ? String(sel.hjm ?? sel.harga) : produk.harga_default ? String(produk.harga_default) : "",
  );
  const [p1, setPI] = useState(sel?.p1 ? rasioKePersen(sel.p1) : "0");
  const [spv, setSpv] = useState(sel?.spv !== null && sel?.spv !== undefined ? String(sel.spv) : "0");
  const [galat, setGalat] = useState<string | null>(null);
  const [disentuh, setDisentuh] = useState({ hjm: false, spv: false });

  const nilaiHjm = angkaTarif(hjm);
  const nilaiSpv = spv.trim() === "" ? 0 : angkaTarif(spv);
  const rasio = persenKeRasio(p1);
  const final = nilaiHjm !== null && nilaiSpv !== null && rasio !== null ? hitungTarif(nilaiHjm, rasio, nilaiSpv) : null;
  const galatHjm = disentuh.hjm && nilaiHjm === null ? "HJM harus bilangan bulat 0 atau lebih." : undefined;
  const galatSpv = disentuh.spv && nilaiSpv === null ? "SPV harus bilangan bulat 0 atau lebih." : undefined;

  async function simpan() {
    if (nilaiHjm === null) {
      setDisentuh((lama) => ({ ...lama, hjm: true }));
      setGalat("Periksa kembali komponen tarif yang belum valid.");
      return;
    }
    if (nilaiSpv === null) {
      setDisentuh((lama) => ({ ...lama, spv: true }));
      setGalat("Periksa kembali komponen tarif yang belum valid.");
      return;
    }
    if (rasio === null) {
      setGalat("PI harus persen 0–100, maksimal empat angka di belakang koma.");
      return;
    }
    setGalat(await onSimpan({ hjm: nilaiHjm, p1: rasio, express: sel?.express ?? 0, spv: nilaiSpv }));
  }

  async function tidakDijual() {
    setGalat(await onSimpan(null));
  }

  return (
    <Modal
      open
      title={`Tarif ${produk.nama}`}
      onClose={onTutup}
      footer={
        <>
          {sel ? (
            <Button variant="danger-ghost" disabled={sibuk} onClick={() => void tidakDijual()}>
              Tidak dijual
            </Button>
          ) : null}
          <Button variant="secondary" onClick={onTutup}>
            Batal
          </Button>
          <Button variant="primary" disabled={sibuk || final === null} onClick={() => void simpan()}>
            {sibuk ? "Menyimpan…" : "Simpan"}
          </Button>
        </>
      }
    >
      <Form
        onSubmit={(e) => {
          e.preventDefault();
          void simpan();
        }}
      >
        <p className="muted small">{cabang.nama}</p>
        {galat ? <Notice tone="danger">{galat}</Notice> : null}
        {sertifikat ? (
          <Notice tone="info">Produk Sertifikat selalu berharga 0; biaya packaging ditambahkan per pesanan.</Notice>
        ) : null}
        {tanpaRincian ? (
          <Notice tone="info">
            Harga lama ini belum punya rincian. Isian awal memakai HJM = harga sekarang; sesuaikan PI dan SPV
            lalu simpan.
          </Notice>
        ) : null}
        <div className={styles.tarifGrid}>
          <Field label="HJM (Rp)" htmlFor="tarif-hjm" hint="Harga jual dasar per item" error={galatHjm}>
            <Input
              id="tarif-hjm"
              inputMode="numeric"
              value={hjm}
              disabled={sertifikat}
              onChange={(e) => setHjm(e.target.value)}
              onBlur={() => setDisentuh((lama) => ({ ...lama, hjm: true }))}
            />
          </Field>
          <Field label="PI (%)" htmlFor="tarif-p1" hint="Persentase dari HJM">
            <Input
              id="tarif-p1"
              inputMode="decimal"
              value={p1}
              disabled={sertifikat}
              onChange={(e) => setPI(e.target.value)}
            />
          </Field>
          <Field label="SPV (Rp)" htmlFor="tarif-spv" hint="Biaya supervisi per item" error={galatSpv}>
            <Input
              id="tarif-spv"
              inputMode="numeric"
              value={spv}
              disabled={sertifikat}
              onChange={(e) => setSpv(e.target.value)}
              onBlur={() => setDisentuh((lama) => ({ ...lama, spv: true }))}
            />
          </Field>
        </div>
        <div className={styles.tarifPratinjau} aria-live="polite">
          <span className="muted small">Tarif per item</span>
          <strong className="tabular" data-testid="pratinjau-tarif">
            {final === null ? "—" : rupiah.format(final)}
          </strong>
          <span className="muted small">HJM + (HJM × PI) + SPV, dibulatkan ke rupiah terdekat</span>
        </div>
      </Form>
    </Modal>
  );
}
