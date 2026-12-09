import { fireEvent, render, screen, within } from "@testing-library/react";
import { RouterProvider, createMemoryHistory, createRouter } from "@tanstack/react-router";
import { expect, it, vi } from "vitest";

import { routeTree } from "./routes";

function renderSettings(role: "manager" | "superadmin") {
  document.cookie = "grahita_csrf=token-uji";
  const calls: { path: string; body: unknown }[] = [];
  const respond = (data: unknown, status = 200) => Response.json({ data }, { status });
  vi.stubGlobal("fetch", vi.fn(async (path: string, init?: RequestInit) => {
    if (path.endsWith("/auth/me")) return respond({ user: { id: "a1", kind: "admin", role, nama: "Admin Contoh", email: "admin@example.test" } });
    if (path.endsWith("/admin/settings")) return respond({ biaya_packaging: 3000 });
    if (path.endsWith("/admin/settings/data-reset/code")) {
      calls.push({ path, body: JSON.parse(String(init?.body)) });
      return respond({ id: "reset-1", scope: "all", expires_at: "2026-12-06T11:00:00Z" }, 201);
    }
    if (path.endsWith("/admin/settings/data-reset/confirm")) {
      const body = JSON.parse(String(init?.body)) as { code: string };
      calls.push({ path, body });
      if (body.code !== "ABCD-EFGH-JKLM") {
        return Response.json({ error: { code: "DATA_RESET_CODE_INVALID", message: "Kode salah." } }, { status: 400 });
      }
      return respond({ scope: "all" });
    }
    return Response.json({ error: { code: "NOT_FOUND", message: "Tidak ditemukan" } }, { status: 404 });
  }));
  const router = createRouter({ routeTree, history: createMemoryHistory({ initialEntries: ["/pengaturan"] }) });
  render(<RouterProvider router={router} />);
  return calls;
}

it("meminta kode untuk cakupan terpilih dan mempertahankan dialog saat kode salah", async () => {
  const calls = renderSettings("superadmin");
  fireEvent.click(await screen.findByRole("button", { name: "Buka reset data" }));
  const dialog = within(screen.getByRole("dialog", { name: "Reset data" }));
  const kirim = dialog.getByRole<HTMLButtonElement>("button", { name: "Kirim kode verifikasi" });
  expect(kirim.disabled).toBe(true);
  fireEvent.change(dialog.getByLabelText("Data yang akan dihapus"), { target: { value: "all" } });
  fireEvent.click(kirim);
  expect(await dialog.findByText("admin@example.test")).toBeDefined();
  const kode = dialog.getByLabelText("Kode verifikasi");
  const hapus = dialog.getByRole<HTMLButtonElement>("button", { name: "Hapus data" });
  expect(hapus.disabled).toBe(true);
  fireEvent.change(kode, { target: { value: "WXYZ-QRST-UVWX" } });
  fireEvent.click(hapus);
  expect(await dialog.findByText("Kode salah.")).toBeDefined();
  fireEvent.change(kode, { target: { value: "ABCD-EFGH-JKLM" } });
  fireEvent.click(hapus);
  expect(await screen.findByText("Reset selesai untuk master data dan transaksi.")).toBeDefined();
  expect(calls.map(({ body }) => body)).toEqual([
    { scope: "all" },
    { id: "reset-1", code: "WXYZ-QRST-UVWX" },
    { id: "reset-1", code: "ABCD-EFGH-JKLM" },
  ]);
});

it("tidak menampilkan reset data pada sesi Manager", async () => {
  const calls = renderSettings("manager");
  expect(await screen.findByText("Tidak berwenang")).toBeDefined();
  expect(screen.queryByRole("button", { name: "Buka reset data" })).toBeNull();
  expect(calls).toHaveLength(0);
});
