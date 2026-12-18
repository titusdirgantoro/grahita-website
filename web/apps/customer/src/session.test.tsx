import { act, renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { SessionProvider, useSesi } from "./session";

it("mempertahankan pengguna saat logout gagal dan mengosongkannya setelah berhasil", async () => {
  const pengguna = {
    id: "dummy-user", kind: "branch", role: "branch",
    nama: "Pengguna pengujian", email: "fixture@example.test",
  };
  document.cookie = "grahita_csrf=dummy-csrf; Path=/";
  let gagal = true;
  const fetcher = vi.fn(async () => {
    if (gagal) throw new TypeError("jaringan pengujian terputus");
    return new Response(null, { status: 204 });
  });
  vi.stubGlobal("fetch", fetcher);
  const { result } = renderHook(() => useSesi(), {
    wrapper: ({ children }) => <SessionProvider penggunaAwal={pengguna}>{children}</SessionProvider>,
  });
  let berhasil: boolean | undefined;
  await act(async () => { berhasil = await result.current.keluar(); });
  expect(berhasil).toBe(false);
  expect(result.current.status).toBe("masuk");
  expect(result.current.pengguna).toEqual(pengguna);
  expect(result.current.galatKeluar).toContain("Belum berhasil keluar");
  expect(result.current.sedangKeluar).toBe(false);
  expect(fetcher).toHaveBeenCalledTimes(1);
  gagal = false;
  await act(async () => { berhasil = await result.current.keluar(); });
  expect(berhasil).toBe(true);
  expect(result.current.status).toBe("belum");
  expect(result.current.pengguna).toBeNull();
  expect(result.current.galatKeluar).toBeNull();
  document.cookie = "grahita_csrf=; Max-Age=0; Path=/";
});
