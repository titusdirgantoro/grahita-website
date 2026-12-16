import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createMemoryHistory, createRouter, RouterProvider } from "@tanstack/react-router";
import { describe, expect, it, vi } from "vitest";
import { routeTree } from "./routes";

const user = { id: "admin-test", kind: "admin", role: "superadmin", nama: "Admin Uji", email: "admin@example.test" };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
function open(path: string) {
  const router = createRouter({ routeTree, history: createMemoryHistory({ initialEntries: [path] }) });
  const view = render(<RouterProvider router={router} />);
  return { router, ...view };
}
function guest() {
  vi.stubGlobal("fetch", vi.fn(async () => json({ error: { code: "UNAUTHENTICATED", message: "Belum masuk" } }, 401)));
}

describe("Halaman publik admin dari dokumen referensi", () => {
  it("menampilkan landing di / untuk pengunjung dan membersihkan styling saat ditinggalkan", async () => {
    guest();
    const { router } = open("/");
    expect(await screen.findByRole("heading", { name: "Kelola seluruh cabang Grahita dari satu dasbor." })).toBeDefined();
    expect(document.documentElement.dataset.publicPage).toBe("landing");
    expect(document.documentElement.hasAttribute("data-admin-workspace")).toBe(false);
    expect(screen.getAllByRole("link", { name: /Masuk ke admin portal/ }).every((link) => link.getAttribute("href") === "/masuk")).toBe(true);
    await router.navigate({ to: "/lupa" });
    await waitFor(() => expect(document.documentElement.dataset.publicPage).toBeUndefined());
    expect(screen.getByRole("link", { name: "Kembali ke halaman masuk" })).toBeDefined();
  });

  it("tetap menjaga deep link admin yang belum terautentikasi", async () => {
    guest();
    const { router } = open("/cabang");
    expect(await screen.findByText("Masuk ke admin portal")).toBeDefined();
    expect(router.state.location.pathname).toBe("/masuk");
  });

  it("meneruskan ID hasil dari tautan email ke halaman masuk", async () => {
    guest();
    const id = "11111111-1111-4111-8111-111111111111";
    const { router } = open(`/hasil?id=${id}`);
    expect(await screen.findByText("Masuk ke admin portal")).toBeDefined();
    expect(router.state.location.pathname).toBe("/masuk");
    expect(router.state.location.search).toMatchObject({ hasil: id });
  });

  it("memvalidasi isian dan mempertahankan kontrol tampilkan password serta tautan pemulihan", async () => {
    guest(); open("/masuk");
    await screen.findByText("Masuk ke admin portal");
    fireEvent.click(screen.getByRole("button", { name: "Masuk" }));
    expect(await screen.findByText("Masukkan alamat email yang valid.")).toBeDefined();
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "admin@example.test" } });
    fireEvent.click(screen.getByRole("button", { name: "Masuk" }));
    expect(await screen.findByText("Password wajib diisi.")).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Tampilkan password" }));
    expect(screen.getByLabelText("Password").getAttribute("type")).toBe("text");
    expect(screen.getByRole("link", { name: "Lupa password" }).getAttribute("href")).toBe("/lupa");
  });

  it("mengirim kredensial ke API sesi asli, mencegah kiriman ganda, dan membuka dasbor", async () => {
    let finish: ((response: Response) => void) | undefined;
    const fetch = vi.fn(async (input: string, _init?: RequestInit) => {
      if (input.endsWith("/auth/login")) return new Promise<Response>((resolve) => { finish = resolve; });
      if (input.endsWith("/auth/me")) return json({ error: { code: "UNAUTHENTICATED", message: "Belum masuk" } }, 401);
      if (input.includes("/admin/dashboard")) return json({ error: { code: "UNAVAILABLE", message: "Dashboard fixture unavailable" } }, 503);
      return json({ data: [] });
    });
    vi.stubGlobal("fetch", fetch);
    const { router } = open("/masuk");
    await screen.findByText("Masuk ke admin portal");
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: " admin@example.test " } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "test-password" } });
    const form = screen.getByLabelText("Email").closest("form")!;
    fireEvent.submit(form); fireEvent.submit(form);
    await waitFor(() => expect(finish).toBeDefined());
    const calls = fetch.mock.calls.filter(([input]) => input.endsWith("/auth/login"));
    expect(calls).toHaveLength(1);
    expect(JSON.parse(String(calls[0][1]?.body))).toEqual({ email: "admin@example.test", password: "test-password" });
    expect((screen.getByRole("button", { name: "Memproses…" }) as HTMLButtonElement).disabled).toBe(true);
    finish!(json({ data: { user } }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/"));
    expect(await screen.findByRole("complementary")).toBeDefined();
    expect(document.documentElement.hasAttribute("data-admin-workspace")).toBe(true);
    expect(document.documentElement.dataset.publicPage).toBeUndefined();
    expect(screen.queryByText("Siap masuk ke dasbor?")).toBeNull();
    await router.navigate({ to: "/lupa" });
    await screen.findByRole("link", { name: "Kembali ke halaman masuk" });
    expect(document.documentElement.hasAttribute("data-admin-workspace")).toBe(false);
  });

  it("menampilkan penolakan server dan mengaktifkan ulang form", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ error: { code: "UNAUTHENTICATED", message: "Email atau password salah." } }, 401)));
    open("/masuk");
    await screen.findByText("Masuk ke admin portal");
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "admin@example.test" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "incorrect" } });
    fireEvent.click(screen.getByRole("button", { name: "Masuk" }));
    expect(await screen.findByText("Email atau password salah.")).toBeDefined();
    expect((screen.getByRole("button", { name: "Masuk" }) as HTMLButtonElement).disabled).toBe(false);
  });
});
