import { useState, type FormEvent, type ReactNode } from "react";
import { useNavigate } from "@tanstack/react-router";

import { ApiClientError, api } from "@grahita/api-client";
import {
  Badge,
  Button,
  Card,
  CardHead,
  ChangePasswordForm,
  Field,
  Form,
  Input,
  Logo,
  Notice,
  PageHead,
  PushPreferences,
  labelPeran,
} from "@grahita/ui";

import { useSesi } from "../session";
import styles from "./admin-pages.module.css";

export interface Cabang {
  id: string;
  kode?: string;
  nama: string;
  nama_kepala: string;
  jabatan_kepala?: string;
  email: string;
  identity_status?: "identity_incomplete" | "ready" | "registered";
  telepon?: string;
  is_cnc: boolean;
  is_tempo?: boolean;
  allow_transfer?: boolean;
  tanggal_bayar?: number;
  tempo_monthly_limit?: number;
  tahan_bila_telat?: boolean;
  pajak_in?: boolean;
  is_active: boolean;
  bank_allowlist_version?: number;
  effective_bank_account_count?: number;
  /** 8 karakter pertama token registrasi aktif (bila ada) — PRD §4.4. */
  token_prefix?: string;
  token_expires_at?: string;
}

/** PenjagaSuperadmin menolak halaman Superadmin untuk Manager (guard rute). */
export function PenjagaSuperadmin({ children }: { children: ReactNode }) {
  const { peran } = useSesi();
  if (peran !== "superadmin") {
    return (
      <>
        <PageHead title="Tidak berwenang" sub="Halaman ini khusus Superadmin" />
        <Card>
          <Notice tone="warning">
            Akun Anda berperan Manager. Menu Superadmin disembunyikan dan halamannya menolak akses.
            Hubungi Superadmin bila membutuhkan akses ini.
          </Notice>
          <div className={styles.row} style={{ marginTop: 16 }}>
            <Button variant="secondary" icon="arrow-left">
              Kembali ke dashboard
            </Button>
          </div>
        </Card>
      </>
    );
  }
  return <>{children}</>;
}

/**
 * pProfil (admin) — /profil: identitas + ganti password (PRD §4.10).
 *
 * Sumber data adalah GET /auth/me lewat konteks sesi (nama, email, role).
 * Nama bisa diubah pemiliknya sendiri lewat PUT /auth/me; EMAIL dan ROLE
 * read-only — hanya Superadmin yang mengubahnya lewat user management, dan
 * backend menolak field itu di endpoint profil (400) maupun untuk akun cabang
 * (403).
 */
export function ProfilAdminPage() {
  const { pengguna, peran, perbaruiPengguna, keluar, sedangKeluar } = useSesi();
  const navigate = useNavigate();
  const [nama, setNama] = useState<string | null>(null);
  const [galatNama, setGalatNama] = useState<string | null>(null);
  const [suksesNama, setSuksesNama] = useState(false);
  const [sibuk, setSibuk] = useState(false);

  const nilaiNama = nama ?? pengguna?.nama ?? "";

  async function simpanNama(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const baruNama = nilaiNama.trim();
    if (baruNama.length < 2) {
      setGalatNama("Nama minimal 2 karakter.");
      setSuksesNama(false);
      return;
    }
    setSibuk(true);
    setGalatNama(null);
    setSuksesNama(false);
    try {
      const hasil = await api.put<{ user: { id: string; nama: string; email: string; role: string } }>(
        "/auth/me",
        { nama: baruNama },
      );
      perbaruiPengguna({ nama: hasil.user.nama });
      setNama(hasil.user.nama);
      setSuksesNama(true);
    } catch (err) {
      setGalatNama(err instanceof ApiClientError ? err.message : "Gagal menyimpan nama.");
    } finally {
      setSibuk(false);
    }
  }

  async function tindakKeluar() {
    if (await keluar()) await navigate({ to: "/masuk", replace: true });
  }

  return (
    <>
      <PageHead title="Profil" sub="Identitas akun admin" />
      <div className={styles.stack}>
        <Card>
          <CardHead title="Akun" tools={<Logo variant="lockup" height={56} />} />
          <Form onSubmit={(e) => void simpanNama(e)}>
            {galatNama ? <Notice tone="danger">{galatNama}</Notice> : null}
            {suksesNama ? <Notice tone="success">Nama profil tersimpan.</Notice> : null}
            <Field label="Nama" htmlFor="adm-nama">
              <Input
                id="adm-nama"
                value={nilaiNama}
                onChange={(e) => setNama(e.target.value)}
                autoComplete="name"
              />
            </Field>
            <Field label="Email (read-only)" htmlFor="adm-email" hint="Email login ditentukan Superadmin.">
              <Input id="adm-email" readOnly value={pengguna?.email ?? ""} />
            </Field>
            <Field label="Role (read-only)" htmlFor="adm-peran" hint="Peran hanya diubah Superadmin di User management.">
              <Input id="adm-peran" readOnly value={labelPeran(peran)} />
            </Field>
            <div className={styles.row}>
              <Button type="submit" variant="primary" disabled={sibuk}>
                {sibuk ? "Menyimpan…" : "Simpan"}
              </Button>
              <Badge tone={peran === "superadmin" ? "rev" : "neutral"}>{labelPeran(peran)}</Badge>
              <Button variant="ghost" icon="sign-out" disabled={sedangKeluar} style={{ minHeight: 44 }} onClick={() => void tindakKeluar()}>
                {sedangKeluar ? "Mengakhiri sesi..." : "Keluar"}
              </Button>
            </div>
          </Form>
        </Card>
        <Card>
          <CardHead title="Ganti password" />
          <ChangePasswordForm
            idPrefix="adm"
            catatan="Setelah kata sandi berubah, seluruh sesi di perangkat lain ikut diakhiri."
            onSubmit={async (passwordLama, passwordBaru) => {
              await api.post("/auth/password/change", {
                password_lama: passwordLama,
                password_baru: passwordBaru,
              });
            }}
          />
        </Card>
        <PushPreferences api={api} />
      </div>
    </>
  );
}
