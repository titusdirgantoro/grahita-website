import { fireEvent, render, screen, within } from "@testing-library/react";
import { RouterProvider, createMemoryHistory, createRouter } from "@tanstack/react-router";
import { describe, expect, it, vi } from "vitest";

import { NAV_ADMIN } from "./nav";
import { routeTree } from "./routes";

function router(path: string) {
  return createRouter({ routeTree, history: createMemoryHistory({ initialEntries: [path] }) });
}

function session() {
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    if (String(input).endsWith("/auth/me")) {
      return new Response(JSON.stringify({ data: { user: { id: "admin-1", kind: "admin", role: "superadmin", nama: "Rina", email: "rina@example.test" } } }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    return new Response(JSON.stringify({ error: { code: "NOT_FOUND", message: "tidak ada" } }), { status: 404, headers: { "Content-Type": "application/json" } });
  }));
}

describe("Dokumentasi portal admin", () => {
  it("menempatkan Dokumentasi setelah Audit log dan memberi panduan dengan penanda", async () => {
    const lastGroup = NAV_ADMIN.at(-1)?.items ?? [];
    expect(lastGroup.slice(-2).map((item) => item.label)).toEqual(["Audit log", "Dokumentasi"]);
    session();
    render(<RouterProvider router={router("/dokumentasi")} />);
    expect(await screen.findByRole("heading", { name: "Alur dari awal hingga selesai" }, { timeout: 15000 })).toBeDefined();
    expect(screen.queryByRole("searchbox", { name: "Cari skenario" })).toBeNull();
    expect(screen.getAllByRole("figure", { name: /Diagram alur/ })).toHaveLength(9);
    expect(screen.getByRole("img", { name: /Mulai, siapkan master/ })).toBeDefined();
    const tempoFlow = screen.getByRole("figure", { name: "Diagram alur 6. Jalur Tempo dan pelunasan" });
    expect(tempoFlow.querySelectorAll("ellipse")).toHaveLength(2);
    expect(tempoFlow.querySelectorAll("polygon").length).toBeGreaterThan(1);
    const tab = screen.getByRole("navigation", { name: "Jenis dokumentasi" });
    expect(within(tab).getByRole("link", { name: "Panduan Penggunaan" }).getAttribute("aria-current")).toBe("page");
    const screenshot = screen.getByText("Portal Admin · Verifikasi top-up Deposit", { selector: "summary" }).closest("details")!;
    fireEvent.click(within(screenshot).getByText("Portal Admin · Verifikasi top-up Deposit", { selector: "summary" }));
    const image = within(screenshot).getByRole("img", { name: "Portal Admin · Verifikasi top-up Deposit" });
    expect(image.getAttribute("src")).toBe("/dokumentasi-gambar/admin-topup.png");
    expect(within(screenshot).getByRole("link", { name: "Buka gambar asli di tab baru" }).getAttribute("href")).toBe(image.getAttribute("src"));
    expect(within(screenshot).getAllByRole("listitem").map((item) => item.querySelector("strong")?.textContent))
      .toEqual(["Nominal kredit final", "Alasan", "Simpan keputusan"]);
    expect(within(screenshot).getByText(/Setelah bukti diperiksa/)).toBeDefined();
  });

  it("menyediakan diagram teknis dan seluruh 172 skenario yang dapat dicari", async () => {
    session();
    const appRouter = router("/dokumentasi#skenario");
    render(<RouterProvider router={appRouter} />);
    expect(await screen.findByRole("heading", { name: "Katalog 172 skenario end to end" }, { timeout: 15000 })).toBeDefined();
    expect(appRouter.state.location.pathname).toBe("/dokumentasi/teknis");
    expect(appRouter.state.location.hash).toBe("skenario");
    expect(within(screen.getByRole("navigation", { name: "Isi dokumentasi teknis" })).getByRole("link", { name: "172 skenario" }).getAttribute("href")).toBe("#skenario");
    expect(screen.getByRole("status").textContent).toContain("172 dari 172");
    expect(screen.getAllByRole("button", { name: /^Lihat diagram alur / })).toHaveLength(172);
    fireEvent.click(screen.getByRole("button", { name: "Lihat diagram alur E2E-04" }));
    const e2eFlow = screen.getByRole("img", { name: /E2E-04: mulai;/ });
    expect(e2eFlow.getAttribute("aria-label")).toContain("Manager menyetujui");
    expect(e2eFlow.getAttribute("aria-label")).toContain("pesanan menjadi Selesai");
    fireEvent.change(screen.getByRole("searchbox", { name: "Cari skenario" }), { target: { value: "TMP-22" } });
    expect(screen.getByRole("status").textContent).toContain("1 dari 172");
    expect(screen.getByText("TMP-22")).toBeDefined();
    const flowButton = screen.getByRole("button", { name: "Lihat diagram alur TMP-22" });
    expect(flowButton.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(flowButton);
    expect(screen.getByRole("figure", { name: "Diagram alur skenario TMP-22" })).toBeDefined();
    expect(screen.getByRole("img", { name: /TMP-22: mulai;/ })).toBeDefined();
    expect(screen.getByRole("button", { name: "Sembunyikan diagram alur TMP-22" }).getAttribute("aria-expanded")).toBe("true");
    fireEvent.change(screen.getByRole("searchbox", { name: "Cari skenario" }), { target: { value: "TMP-30" } });
    expect(screen.getByRole("status").textContent).toContain("1 dari 172");
    expect(screen.getByText(/Transfer terverifikasi digunakan terlebih dahulu/)).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Lihat diagram alur TMP-30" }));
    expect(screen.getByRole("img", { name: /TMP-30: mulai;/ })).toBeDefined();
    expect(screen.getByRole("heading", { name: "Arsitektur sistem yang berjalan" })).toBeDefined();
    expect(screen.getByRole("img", { name: /Portal Cabang dan Admin melalui Nginx dan Caddy/ })).toBeDefined();
    expect(screen.getByRole("heading", { name: "Model data dan relasi inti" })).toBeDefined();
    expect(screen.getAllByRole("img", { name: /Diagram UML database/ })).toHaveLength(5);
    expect(screen.getByRole("img", { name: /Diagram UML database Piutang Tempo dan Surat Tagihan/ })).toBeDefined();
    expect(screen.getByText("deposit_amount, deposit_applied")).toBeDefined();
    expect(screen.getByText(/Migrasi 33 memindahkan saldo Tempo historis/)).toBeDefined();
    expect(screen.getAllByText(/0\.\.\*/).length).toBeGreaterThan(0);
    const tab = screen.getByRole("navigation", { name: "Jenis dokumentasi" });
    expect(within(tab).getByRole("link", { name: "Dokumentasi Teknis" }).getAttribute("aria-current")).toBe("page");
  });
});
