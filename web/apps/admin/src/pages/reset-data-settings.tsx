import { useEffect, useRef, useState, type FormEvent } from "react";

import { ApiClientError, api } from "@grahita/api-client";
import { Button, Card, CardHead, Field, Form, Input, Modal, Notice, Select } from "@grahita/ui";

import { useSesi } from "../session";

const cakupan = {
  transactions: {
    label: "Transaksi",
    detail: "Menghapus pesanan, pembayaran, saldo dan mutasi Deposit, piutang Tempo, invoice, Surat Jalan, dan laporan transaksi.",
  },
  master: {
    label: "Master data",
    detail: "Menghapus cabang beserta akun cabang, produk, tarif, rekening, dan riwayat impor master. Gunakan saat transaksi sudah kosong.",
  },
  all: {
    label: "Master data dan transaksi",
    detail: "Menghapus transaksi dan master data seluruh cabang, termasuk saldo, tagihan, dokumen, laporan, dan akun cabang.",
  },
};

type Cakupan = keyof typeof cakupan;
type Verifikasi = { id: string; scope: Cakupan; expires_at: string };

const path = "/admin/settings/data-reset";
const jamWIB = new Intl.DateTimeFormat("id-ID", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" });

export function ResetDataSettings() {
  const { pengguna } = useSesi();
  const [terbuka, setTerbuka] = useState(false);
  const [pilihan, setPilihan] = useState<Cakupan | "">("");
  const [verifikasi, setVerifikasi] = useState<Verifikasi | null>(null);
  const [kode, setKode] = useState("");
  const [galat, setGalat] = useState("");
  const [hasil, setHasil] = useState<Cakupan | null>(null);
  const [sibuk, setSibuk] = useState(false);
  const masukanKode = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (verifikasi) masukanKode.current?.focus();
  }, [verifikasi]);

  function tutup() {
    if (sibuk) return;
    setTerbuka(false);
    setPilihan("");
    setVerifikasi(null);
    setKode("");
    setGalat("");
  }

  const kodeLengkap = /^[23456789A-HJ-NP-Z]{12}$/i.test(kode.trim().replaceAll("-", ""));

  async function kirim(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sibuk || !pilihan || (verifikasi && !kodeLengkap)) return;

    setSibuk(true);
    setGalat("");
    try {
      if (verifikasi) {
        const hasilReset = await api.post<{ scope: Cakupan }>(`${path}/confirm`, { id: verifikasi.id, code: kode });
        setHasil(hasilReset.scope);
        setTerbuka(false);
        setPilihan("");
        setVerifikasi(null);
        setKode("");
      } else {
        setVerifikasi(await api.post<Verifikasi>(`${path}/code`, { scope: pilihan }));
      }
    } catch (error) {
      setGalat(error instanceof ApiClientError ? error.message : "Status permintaan belum diketahui. Coba lagi.");
    } finally {
      setSibuk(false);
    }
  }

  return (
    <Card>
      <CardHead title="Reset data" />
      <p className="muted small">Hapus master data atau transaksi seluruh cabang dengan kode verifikasi email.</p>
      {hasil ? <Notice tone="success">Reset selesai untuk {cakupan[hasil].label.toLowerCase()}.</Notice> : null}
      <Button variant="danger-ghost" onClick={() => { setHasil(null); setTerbuka(true); }}>Buka reset data</Button>
      <Modal open={terbuka} title="Reset data" onClose={tutup} footer={<>
        <Button disabled={sibuk} onClick={tutup}>Batal</Button>
        <Button
          form="form-reset-data"
          type="submit"
          variant={verifikasi ? "danger-ghost" : "primary"}
          disabled={sibuk || !pilihan || (verifikasi !== null && !kodeLengkap)}
        >
          {verifikasi ? (sibuk ? "Menghapus data…" : "Hapus data") : (sibuk ? "Mengirim kode…" : "Kirim kode verifikasi")}
        </Button>
      </>}>
        <Form id="form-reset-data" onSubmit={(event) => void kirim(event)}>
          {verifikasi ? <>
            <p>Kode dikirim ke <strong>{pengguna?.email}</strong> dan berlaku sampai {jamWIB.format(new Date(verifikasi.expires_at))} WIB.</p>
            <Field label="Kode verifikasi" htmlFor="reset-data-code" hint="Masukkan 12 karakter dari email.">
              <Input ref={masukanKode} id="reset-data-code" value={kode} maxLength={16} autoComplete="one-time-code"
                autoCapitalize="characters" spellCheck={false} readOnly={sibuk} onChange={(event) => setKode(event.target.value)} />
            </Field>
            <Notice tone="warning"><strong>{cakupan[verifikasi.scope].label} akan dihapus permanen.</strong> {cakupan[verifikasi.scope].detail}</Notice>
            <Button disabled={sibuk} onClick={() => { setVerifikasi(null); setKode(""); setGalat(""); }}>Ubah pilihan atau minta kode baru</Button>
          </> : <>
            <Field label="Data yang akan dihapus" htmlFor="reset-data-scope">
              <Select id="reset-data-scope" value={pilihan} disabled={sibuk} onChange={(event) => setPilihan(event.target.value as Cakupan | "")}>
                <option value="">Pilih cakupan reset</option>
                {Object.entries(cakupan).map(([id, opsi]) => <option key={id} value={id}>{opsi.label}</option>)}
              </Select>
            </Field>
            {pilihan ? <Notice tone="warning">{cakupan[pilihan].detail} Penghapusan di portal bersifat permanen.</Notice> : null}
            <p className="muted small">File di penyimpanan dan cadangan mengikuti retensi yang berlaku. Kode dikirim ke email Superadmin yang sedang masuk.</p>
          </>}
          {galat ? <Notice tone="danger">{galat}</Notice> : null}
        </Form>
      </Modal>
    </Card>
  );
}
