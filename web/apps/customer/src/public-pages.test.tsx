import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createMemoryHistory, createRouter, RouterProvider } from "@tanstack/react-router";
import { describe, expect, it, vi } from "vitest";
import { routeTree } from "./routes";

const user = { id: "branch-test", kind: "branch", role: "branch", nama: "Cabang Uji", email: "cabang@example.test" };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
function open(path: string) {
  const router = createRouter({ routeTree, history: createMemoryHistory({ initialEntries: [path] }) });
  const view = render(<RouterProvider router={router} />);
  return { router, ...view };
}
function guest() {
  vi.stubGlobal("fetch", vi.fn(async () => json({ error: { code: "UNAUTHENTICATED", message: "Belum masuk" } }, 401)));
}

describe("Halaman publik cabang dari dokumen referensi", () => {
  it("menampilkan landing di / untuk pengunjung dan membersihkan styling saat ditinggalkan", async () => {
    guest();
    const { router } = open("/");
    expect(await screen.findByRole("heading", { name: "Pesan produk Grahita semudah mengisi keranjang." })).toBeDefined();
    expect(document.documentElement.dataset.publicPage).toBe("landing");
    expect(document.documentElement.hasAttribute("data-branch-workspace")).toBe(false);
    expect(screen.getAllByRole("link", { name: /Masuk ke portal/ }).every((link) => link.getAttribute("href") === "/masuk")).toBe(true);
    await router.navigate({ to: "/lupa" });
    await waitFor(() => expect(document.documentElement.dataset.publicPage).toBeUndefined());
    expect(screen.getByRole("link", { name: "Kembali ke halaman masuk" })).toBeDefined();
  });

  it("tetap menjaga deep link cabang yang belum terautentikasi", async () => {
    guest();
    const { router } = open("/katalog");
    expect(await screen.findByText("Masuk ke portal cabang")).toBeDefined();
    expect(router.state.location.pathname).toBe("/masuk");
  });

  it("memvalidasi isian dan mempertahankan kontrol tampilkan password serta tautan pemulihan", async () => {
    guest(); open("/masuk");
    await screen.findByText("Masuk ke portal cabang");
    fireEvent.click(screen.getByRole("button", { name: "Masuk" }));
    expect(await screen.findByText("Masukkan alamat email yang valid.")).toBeDefined();
    fireEvent.change(screen.getByLabelText("Email cabang"), { target: { value: "cabang@example.test" } });
    fireEvent.click(screen.getByRole("button", { name: "Masuk" }));
    expect(await screen.findByText("Password wajib diisi.")).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Tampilkan password" }));
    expect(screen.getByLabelText("Password").getAttribute("type")).toBe("text");
    expect(screen.getByRole("link", { name: "Lupa password" }).getAttribute("href")).toBe("/lupa");
    expect(screen.getByRole("link", { name: "Daftar dengan token" }).getAttribute("href")).toBe("/daftar");
  });

  it("mengirim kredensial ke API sesi asli, mencegah kiriman ganda, dan membuka dasbor", async () => {
    let finish: ((response: Response) => void) | undefined;
    const fetch = vi.fn(async (input: string, _init?: RequestInit) => {
      if (input.endsWith("/auth/login")) return new Promise<Response>((resolve) => { finish = resolve; });
      if (input.endsWith("/auth/me")) return json({ error: { code: "UNAUTHENTICATED", message: "Belum masuk" } }, 401);
      if (input.includes("/me/dashboard")) return json({ error: { code: "UNAVAILABLE", message: "Dashboard fixture unavailable" } }, 503);
      return json({ data: [] });
    });
    vi.stubGlobal("fetch", fetch);
    const { router } = open("/masuk");
    await screen.findByText("Masuk ke portal cabang");
    fireEvent.change(screen.getByLabelText("Email cabang"), { target: { value: " cabang@example.test " } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "test-password" } });
    const form = screen.getByLabelText("Email cabang").closest("form")!;
    fireEvent.submit(form); fireEvent.submit(form);
    await waitFor(() => expect(finish).toBeDefined());
    const calls = fetch.mock.calls.filter(([input]) => input.endsWith("/auth/login"));
    expect(calls).toHaveLength(1);
    expect(JSON.parse(String(calls[0][1]?.body))).toEqual({ email: "cabang@example.test", password: "test-password" });
    expect((screen.getByRole("button", { name: "Memproses…" }) as HTMLButtonElement).disabled).toBe(true);
    finish!(json({ data: { user } }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/"));
    expect(await screen.findByRole("complementary")).toBeDefined();
    expect(document.documentElement.hasAttribute("data-branch-workspace")).toBe(true);
    expect(document.documentElement.dataset.publicPage).toBeUndefined();
    expect(screen.queryByRole("heading", { name: "Pesan produk Grahita semudah mengisi keranjang." })).toBeNull();
    await router.navigate({ to: "/lupa" });
    await screen.findByRole("link", { name: "Kembali ke halaman masuk" });
    expect(document.documentElement.hasAttribute("data-branch-workspace")).toBe(false);
  });

  it("menampilkan penolakan server dan mengaktifkan ulang form", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ error: { code: "UNAUTHENTICATED", message: "Email atau password salah." } }, 401)));
    open("/masuk");
    await screen.findByText("Masuk ke portal cabang");
    fireEvent.change(screen.getByLabelText("Email cabang"), { target: { value: "cabang@example.test" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "incorrect" } });
    fireEvent.click(screen.getByRole("button", { name: "Masuk" }));
    expect(await screen.findByText("Email atau password salah.")).toBeDefined();
    expect((screen.getByRole("button", { name: "Masuk" }) as HTMLButtonElement).disabled).toBe(false);
  });
});
