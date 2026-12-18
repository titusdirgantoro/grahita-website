import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import { ApiClientError, api } from "@grahita/api-client";

export interface Pengguna {
  id: string;
  kind: string;
  role: string;
  nama: string;
  email: string;
  branch_id?: string;
}

export type StatusSesi = "memuat" | "masuk" | "belum";

export interface Sesi {
  status: StatusSesi;
  pengguna: Pengguna | null;
  masuk: (email: string, password: string) => Promise<void>;
  keluar: () => Promise<boolean>;
  galatKeluar: string | null;
  sedangKeluar: boolean;
}

const SesiContext = createContext<Sesi | null>(null);

/**
 * SessionProvider memuat sesi dari `/auth/me` sekali dan menyediakan
 * login/logout. Guard rute shell memakai `status` ini; API tetap otoritas
 * akhir (SystemDesign.md §7.2).
 */
export function SessionProvider({
  children,
  penggunaAwal,
}: {
  children: ReactNode;
  /** Dipakai pengujian/gallery agar tidak memanggil API. */
  penggunaAwal?: Pengguna | null;
}) {
  const [status, setStatus] = useState<StatusSesi>(penggunaAwal !== undefined ? "masuk" : "memuat");
  const [pengguna, setPengguna] = useState<Pengguna | null>(penggunaAwal ?? null);
  const [galatKeluar, setGalatKeluar] = useState<string | null>(null);
  const [sedangKeluar, setSedangKeluar] = useState(false);

  useEffect(() => {
    if (penggunaAwal !== undefined) return;
    let aktif = true;
    api
      .get<{ user: Pengguna }>("/auth/me")
      .then((r) => {
        if (!aktif) return;
        setPengguna(r.user);
        setStatus("masuk");
      })
      .catch(() => {
        if (!aktif) return;
        setPengguna(null);
        setStatus("belum");
      });
    return () => {
      aktif = false;
    };
  }, [penggunaAwal]);

  const masuk = useCallback(async (email: string, password: string) => {
    const hasil = await api.login<{ user: Pengguna }>(email, password);
    setGalatKeluar(null);
    setPengguna(hasil.user);
    setStatus("masuk");
  }, []);

  const keluar = useCallback(async () => {
    setSedangKeluar(true);
    setGalatKeluar(null);
    try {
      await api.logout();
      setPengguna(null);
      setStatus("belum");
      return true;
    } catch {
      setGalatKeluar("Belum berhasil keluar. Coba lagi melalui tombol Keluar.");
      return false;
    } finally {
      setSedangKeluar(false);
    }
  }, []);

  const nilai = useMemo<Sesi>(
    () => ({ status, pengguna, masuk, keluar, galatKeluar, sedangKeluar }),
    [status, pengguna, masuk, keluar, galatKeluar, sedangKeluar],
  );

  return <SesiContext.Provider value={nilai}>{children}</SesiContext.Provider>;
}

/** useSesi mengembalikan konteks sesi; error bila dipakai di luar provider. */
export function useSesi(): Sesi {
  const ctx = useContext(SesiContext);
  if (!ctx) throw new Error("useSesi harus dipakai di dalam <SessionProvider>");
  return ctx;
}

export { ApiClientError };
