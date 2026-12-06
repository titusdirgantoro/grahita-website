import { render, screen } from "@testing-library/react";
import { RouterProvider, createMemoryHistory, createRouter } from "@tanstack/react-router";
import { afterEach, describe, expect, it, vi } from "vitest";

import gambar from "./pages/tutorial-screens.json";
import { routeTree } from "./routes";

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" } });
}

describe("Tutorial portal cabang", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("menyediakan langkah, tautan daftar isi, dan semua tangkapan layar tanpa memanggil API topik", async () => {
    const panggilan: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: string) => {
      const url = String(input);
      panggilan.push(url);
      if (url.endsWith("/auth/me")) return json({ data: { user: {
        id: "u1", kind: "branch", role: "branch", nama: "Grahita Bandung",
        email: "bandung@example.test", branch_id: "b1",
      } } });
      return json({ data: {} });
    }));

    const router = createRouter({ routeTree, history: createMemoryHistory({ initialEntries: ["/tutorial"] }) });
    render(<RouterProvider router={router} />);

    expect(await screen.findByRole("heading", { name: "Tutorial" })).toBeDefined();
    expect(screen.getByRole("heading", { name: "Panduan penggunaan Portal Cabang" })).toBeDefined();
    const isi = screen.getByRole("navigation", { name: "Daftar isi tutorial" });
    const bab = Array.from(isi.querySelectorAll<HTMLAnchorElement>("a[href]"));
    expect(bab.filter((a) => a.getAttribute("href")?.startsWith("#panduan-"))).toHaveLength(12);
    for (const tautan of bab) {
      const bagian = document.getElementById(tautan.hash.slice(1));
      expect(bagian?.querySelector("h3")?.textContent).toBe(tautan.textContent?.replace(/^\d+/, ""));
      expect(bagian?.querySelector("ol > li")?.textContent).toBeTruthy();
      expect(bagian?.querySelector("details > summary")).not.toBeNull();
    }

    const tangkapan = Object.values(gambar);
    expect(tangkapan.reduce((jumlah, layar) => jumlah + layar.penanda.length, 0)).toBe(113);
    expect(screen.getAllByRole("img", { hidden: true })).toHaveLength(tangkapan.length);
    for (const layar of tangkapan) {
      const panel = screen.getByText(layar.judul, { selector: "summary" }).closest("details");
      const foto = panel?.querySelector("img");
      const path = `/tutorial/${layar.file}`;
      expect(foto?.getAttribute("src")).toBe(path);
      expect(foto?.alt).toBe(layar.judul);
      expect(panel?.querySelector("figcaption a")?.getAttribute("href")).toBe(path);
      const legenda = Array.from(panel?.querySelectorAll("figcaption li") ?? []);
      expect(legenda).toHaveLength(layar.penanda.length);
      for (const [i, penanda] of layar.penanda.entries()) {
        expect(penanda.nomor).toBe(i + 1);
        expect(penanda.x).toBeGreaterThanOrEqual(0);
        expect(penanda.y).toBeGreaterThanOrEqual(0);
        expect(penanda.w).toBeGreaterThan(0);
        expect(penanda.h).toBeGreaterThan(0);
        expect(penanda.x + penanda.w).toBeLessThanOrEqual(100.01);
        expect(penanda.y + penanda.h).toBeLessThanOrEqual(100.01);
        expect(legenda[i]?.querySelector("span")?.textContent).toBe(String(penanda.nomor));
        expect(legenda[i]?.querySelector("strong")?.textContent).toBe(penanda.label);
        expect(penanda.penjelasan.trim()).not.toBe("");
        expect(penanda.penjelasan.trim()).not.toBe(penanda.label);
        expect(legenda[i]?.querySelector("p")?.textContent).toBe(penanda.penjelasan);
      }
    }
    expect(screen.queryByRole("heading", { name: "Panduan tambahan dari Pusat" })).toBeNull();
    expect(screen.queryByRole("heading", { name: "Cara memesan" })).toBeNull();
    expect(panggilan.some((url) => url.endsWith("/tutorial"))).toBe(false);
  });
});
