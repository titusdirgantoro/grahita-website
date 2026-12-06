import { Link } from "@tanstack/react-router";
import { api } from "@grahita/api-client";
import { PasswordResetPage } from "@grahita/ui";
export { HalamanMasuk } from "./public/LoginPage";

/**
 * pLupa admin — /lupa: rute yang sama dengan portal cabang, tetapi dipakai
 * akun admin. Satu rute melayani dua keadaan (PRD §3.2 CP-AUT-03/04, §4.10):
 *
 *  - tanpa `?token=`: minta tautan atur ulang lewat email (respons seragam);
 *  - dengan `?token=…`: buat kata sandi baru dari tautan email.
 *
 * Tautan email diarahkan ke host admin (`PASSWORD_RESET_PATH` + ADMIN_HOST,
 * lihat auth.NewResetURLBuilder), jadi tidak ada cookie yang dibagi antar
 * subdomain.
 */
export function HalamanLupa({ token }: { token?: string }) {
  return (
    <PasswordResetPage
      token={token}
      namaPortal="admin portal"
      onKirimTautan={async (email) => {
        await api.post("/auth/password/forgot", { email });
      }}
      onSimpanKataSandi={async (tokenReset, password) => {
        await api.post("/auth/password/reset", { token: tokenReset, password });
      }}
      tautanMasuk={<Link to="/masuk">Kembali ke halaman masuk</Link>}
    />
  );
}
