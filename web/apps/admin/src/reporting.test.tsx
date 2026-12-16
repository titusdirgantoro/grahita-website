import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { RouterProvider, createMemoryHistory, createRouter } from "@tanstack/react-router";
import { afterEach, describe, expect, it, vi } from "vitest";

import { routeTree } from "./routes";

function json(data: unknown) {
  return new Response(JSON.stringify({ data }), { status: 200, headers: { "Content-Type": "application/json" } });
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("Reporting admin", () => {
  it("menampilkan instansi per baris dan mengekspor filter yang sedang dipakai", async () => {
    const panggilan: Array<{ url: string; method: string; body?: string }> = [];
    vi.stubGlobal("open", vi.fn());
    vi.stubGlobal("fetch", vi.fn(async (input: string, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      panggilan.push({ url, method, body: String(init?.body ?? "") });
      if (url.endsWith("/auth/me")) return json({ user: { id: "a1", kind: "admin", role: "superadmin", nama: "Admin", email: "admin@example.test" } });
      if (url.endsWith("/admin/branches")) return json([{ id: "b1", nama: "Bandung" }]);
      if (url.endsWith("/product-categories")) return json([{ id: "cat-1", nama: "Klasikal" }]);
      if (url.includes("/admin/reports/order-lines")) return json({
        items: [
          { tanggal: "2026-10-27", nomor: "2026-10-001", versi: 0, cabang: "Bandung", line_no: 1, produk: "Bio Magnetik", nama_instansi: "TK A", serial_number: "20261027001", qty: 2, harga_dasar: 90000, produksi: 180000, pi: 10000, express: 2000, bea_spv: 8000, subtotal: 200000, neraca_saldo: 200000, keterangan: "Prioritas", status: "done" },
          { tanggal: "2026-10-27", nomor: "2026-10-001", versi: 0, cabang: "Bandung", line_no: 2, produk: "Bio Magnetik", nama_instansi: "SD B", serial_number: "20261027002", qty: 1, harga_dasar: 90000, produksi: 90000, pi: 5000, express: 1000, bea_spv: 4000, subtotal: 100000, neraca_saldo: 300000, keterangan: "Reguler", status: "done" },
        ], total: 2, total_subtotal: 300000, halaman: 1, per_halaman: 25,
      });
      if (url.endsWith("/admin/reports/export") && method === "POST") return json({ id: "job-1", status: "selesai", jumlah_baris: 2 });
      if (url.endsWith("/admin/reports/export/job-1/download")) return json({ url: "https://example.test/laporan.xlsx" });
      throw new Error(`request tidak dikenal: ${method} ${url}`);
    }));

    const router = createRouter({ routeTree, history: createMemoryHistory({ initialEntries: ["/reporting"] }) });
    render(<RouterProvider router={router} />);

    expect(await screen.findByText("TK A")).toBeDefined();
    expect(screen.getByText("SD B")).toBeDefined();
    const tabel = screen.getByRole("table");
    expect(within(tabel).getAllByRole("columnheader").map((header) => header.textContent?.trim())).toEqual([
      "No", "Tanggal Pemesanan", "Serial Number", "Nama Instansi", "Cabang", "Jml Pcs", "Produk", "Harga/Pcs",
      "Produksi", "PI", "Expres", "Bea SPV", "Total Tagihan", "Ket", "Akumulasi penjualan",
    ]);
    expect(within(tabel).getByText("20261027001")).toBeDefined();
    expect(within(tabel).getByText("Prioritas")).toBeDefined();
    const barisPertama = within(tabel).getAllByRole("row")[1];
    expect(within(barisPertama).getAllByRole("cell").map((cell) => cell.textContent?.replace(/\s/g, ""))).toEqual([
      "1", "2026-10-27", "20261027001", "TKA", "Bandung", "2", "BioMagnetik", "Rp90.000",
      "Rp180.000", "Rp10.000", "Rp2.000", "Rp8.000", "Rp200.000", "Prioritas", "Rp200.000",
    ]);
    fireEvent.change(screen.getByLabelText("Cabang"), { target: { value: "b1" } });
    fireEvent.change(screen.getByLabelText("Kategori produk"), { target: { value: "cat-1" } });
    fireEvent.click(screen.getByRole("button", { name: "Terapkan filter" }));
    await waitFor(() => expect(panggilan.some((p) => p.url.includes("cabang=b1"))).toBe(true));

    fireEvent.click(screen.getByRole("button", { name: "Ekspor Excel" }));
    await waitFor(() => expect(panggilan.some((p) => p.method === "POST" && p.url.endsWith("/admin/reports/export"))).toBe(true));
    const ekspor = panggilan.find((p) => p.method === "POST" && p.url.endsWith("/admin/reports/export"));
    expect(JSON.parse(ekspor?.body ?? "{}").cabang).toEqual(["b1"]);
    expect(JSON.parse(ekspor?.body ?? "{}").category_id).toBe("cat-1");
    fireEvent.click(await screen.findByRole("button", { name: "Unduh Excel" }));
    await waitFor(() => expect(window.open).toHaveBeenCalledWith("https://example.test/laporan.xlsx", "_blank", "noopener,noreferrer"));
  });

  it("memantau ekspor queued lalu proses sampai selesai sebelum mengizinkan unduh", async () => {
    const status: Array<"proses" | "selesai"> = ["proses", "selesai"];
    const panggilan: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: string, init?: RequestInit) => {
      const url = String(input);
      panggilan.push(`${init?.method ?? "GET"} ${url}`);
      if (url.endsWith("/auth/me")) return json({ user: { id: "a1", kind: "admin", role: "superadmin", nama: "Admin", email: "admin@example.test" } });
      if (url.endsWith("/admin/branches")) return json([]);
      if (url.endsWith("/product-categories")) return json([]);
      if (url.includes("/admin/reports/order-lines")) return json({ items: [], total: 0, total_subtotal: 0, halaman: 1, per_halaman: 25 });
      if (url.endsWith("/admin/reports/export") && init?.method === "POST") {
        return json({ id: "job-antre", status: "queued", jumlah_baris: 0 });
      }
      if (url.endsWith("/admin/reports/export/job-antre")) {
        const berikut = status.shift() ?? "selesai";
        return json({ id: "job-antre", status: berikut, jumlah_baris: berikut === "selesai" ? 7 : 0 });
      }
      throw new Error(`request tidak dikenal: ${init?.method ?? "GET"} ${url}`);
    }));

    const router = createRouter({ routeTree, history: createMemoryHistory({ initialEntries: ["/reporting"] }) });
    render(<RouterProvider router={router} />);
    await screen.findByText("Belum ada baris laporan untuk filter ini.");

    vi.useFakeTimers();
    fireEvent.click(screen.getByRole("button", { name: "Ekspor Excel" }));
    await act(async () => { await Promise.resolve(); });
    expect(screen.getByText("Ekspor sedang diproses. Berkas akan tersedia di sini.")).toBeDefined();
    expect(screen.queryByRole("button", { name: "Unduh Excel" })).toBeNull();

    await act(async () => { vi.advanceTimersByTime(2000); await Promise.resolve(); });
    expect(panggilan.filter((p) => p.endsWith("/admin/reports/export/job-antre"))).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "Unduh Excel" })).toBeNull();

    await act(async () => { vi.advanceTimersByTime(2000); await Promise.resolve(); });
    expect(panggilan.filter((p) => p.endsWith("/admin/reports/export/job-antre"))).toHaveLength(2);
    expect(screen.getByText("7 baris siap diunduh.")).toBeDefined();
    expect(screen.getByRole("button", { name: "Unduh Excel" })).toBeDefined();
    vi.useRealTimers();
  });

  it("menampilkan galat ekspor, menahan unduh, lalu membuat pekerjaan baru saat dicoba lagi", async () => {
    let jumlahPost = 0;
    vi.stubGlobal("fetch", vi.fn(async (input: string, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/auth/me")) return json({ user: { id: "a1", kind: "admin", role: "superadmin", nama: "Admin", email: "admin@example.test" } });
      if (url.endsWith("/admin/branches")) return json([]);
      if (url.endsWith("/product-categories")) return json([]);
      if (url.includes("/admin/reports/order-lines")) return json({ items: [], total: 0, total_subtotal: 0, halaman: 1, per_halaman: 25 });
      if (url.endsWith("/admin/reports/export") && init?.method === "POST") {
        jumlahPost++;
        if (jumlahPost === 1) return json({ id: "job-gagal", status: "gagal", jumlah_baris: 0, pesan: "object storage sedang penuh" });
        return json({ id: "job-ulangan", status: "selesai", jumlah_baris: 11 });
      }
      throw new Error(`request tidak dikenal: ${init?.method ?? "GET"} ${url}`);
    }));

    const router = createRouter({ routeTree, history: createMemoryHistory({ initialEntries: ["/reporting"] }) });
    render(<RouterProvider router={router} />);
    await screen.findByText("Belum ada baris laporan untuk filter ini.");

    fireEvent.click(screen.getByRole("button", { name: "Ekspor Excel" }));
    expect(await screen.findByText("object storage sedang penuh")).toBeDefined();
    expect(screen.queryByRole("button", { name: "Unduh Excel" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Ekspor Excel" }));
    expect(await screen.findByText("11 baris siap diunduh.")).toBeDefined();
    expect(jumlahPost).toBe(2);
    expect(screen.getByRole("button", { name: "Unduh Excel" })).toBeDefined();
  });
});
