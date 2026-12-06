import { fireEvent, render, screen, within } from "@testing-library/react";
import { RouterProvider, createMemoryHistory, createRouter } from "@tanstack/react-router";
import { describe, expect, it, vi } from "vitest";

import { routeTree } from "./routes";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

function router() {
  return createRouter({ routeTree, history: createMemoryHistory({ initialEntries: ["/tagihan"] }) });
}

describe("Admin Portal — ringkasan piutang Tempo (TMP-24)", () => {
  it("menampilkan ledger, bukti pending, dan tiga bucket umur dari API", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/auth/me")) return json({ data: { user: { id: "a1", kind: "admin", role: "superadmin", nama: "Rina", email: "rina@example.test" } } });
      if (url.endsWith("/admin/tempo/overview")) return json({ data: {
        total_receivable: 550000, overdue: 550000, pending_proof: 20000,
        age_0_30: 300000, age_31_60: 200000, age_over_60: 50000,
        items: [{ branch_id: "b1", branch_name: "Grahita Bandung", period_month: "2026-08", due_date: "2026-10-19", total: 300000, paid: 0, remaining: 300000, status: "lewat_jatuh_tempo", age_days: 10 }],
      } });
      if (url.endsWith("/admin/tempo/repayments") || url.endsWith("/admin/tempo/statements")) return json({ data: [] });
      return json({ error: { code: "NOT_FOUND", message: "tidak ada" } }, 404);
    }));

    render(<RouterProvider router={router()} />);

    await screen.findByText("Total piutang", {}, { timeout: 15000 });
    const section = screen.getByRole("heading", { name: "Ringkasan piutang" }).closest("section")!;
    const item = (label: string) => within(section).getByText(label).nextElementSibling?.textContent;
    expect(item("Total piutang")).toMatch(/Rp\s*550\.000/);
    expect(item("Lewat jatuh tempo")).toMatch(/Rp\s*550\.000/);
    expect(item("Nominal bukti menunggu verifikasi")).toMatch(/Rp\s*20\.000/);
    expect(item("0–30 hari")).toMatch(/Rp\s*300\.000/);
    expect(item("31–60 hari")).toMatch(/Rp\s*200\.000/);
    expect(item("Lebih dari 60 hari")).toMatch(/Rp\s*50\.000/);
  });

  it("menerima pemisah ribuan yang sah dan meminta alasan hanya saat menolak", async () => {
    const receipt = {
      id: "uji-1", branch_name: "Cabang Uji", bank: "Bank Uji", account_number: "00001234",
      declared_amount: 150000, filename: "bukti-uji.pdf", status: "pending",
      submitted_at: "2026-12-05T05:54:31Z",
    };
    const decisions: unknown[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/auth/me")) return json({ data: { user: { id: "a1", kind: "admin", role: "superadmin", nama: "Rina", email: "rina@example.test" } } });
      if (url.endsWith("/admin/tempo/repayments")) return json({ data: [receipt] });
      if (url.endsWith("/admin/tempo/statements")) return json({ data: [] });
      if (url.endsWith("/decision")) {
        decisions.push(JSON.parse(String(init?.body)));
        return json({ error: { code: "CONFLICT", message: "Saldo baru saja berubah." } }, 409);
      }
      return json({ error: { code: "NOT_FOUND", message: "tidak ada" } }, 404);
    }));
    render(<RouterProvider router={router()} />);
    const value = await screen.findByRole("textbox", { name: "Nominal terverifikasi (Rp)" });
    expect((value as HTMLInputElement).value).toBe("150.000");
    fireEvent.focus(value);
    expect((value as HTMLInputElement).value).toBe("150.000");
    expect(screen.queryByLabelText("Alasan penolakan")).toBeNull();
    const verify = screen.getByRole("button", { name: "Verifikasi dan alokasikan" });
    fireEvent.change(value, { target: { value: "12.5" } });
    fireEvent.click(verify);
    expect(await screen.findByText("Masukkan nominal Rupiah bulat lebih dari nol.")).toBeDefined();
    expect(decisions).toEqual([]);
    fireEvent.change(value, { target: { value: "125.000" } });
    fireEvent.click(verify);
    expect(await screen.findByText("Saldo baru saja berubah.")).toBeDefined();
    expect(decisions).toEqual([{ decision: "verify", amount: 125000, reason: "" }]);

    fireEvent.click(screen.getByRole("button", { name: "Tolak bukti" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Tolak bukti pelunasan" }));
    fireEvent.click(dialog.getByRole("button", { name: "Tolak bukti" }));
    expect(await dialog.findByText("Alasan penolakan wajib diisi.")).toBeDefined();
    fireEvent.change(dialog.getByLabelText("Alasan penolakan"), { target: { value: "Nominal berbeda" } });
    fireEvent.click(dialog.getByRole("button", { name: "Tolak bukti" }));
    expect(await dialog.findByText("Saldo baru saja berubah.")).toBeDefined();
    expect(decisions.at(-1)).toEqual({ decision: "reject", amount: 0, reason: "Nominal berbeda" });
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
