import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { RouterProvider, createMemoryHistory, createRouter } from "@tanstack/react-router";
import { describe, expect, it, vi } from "vitest";

import { routeTree } from "./routes";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function buatRouter(path: string) {
  return createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: [path] }),
  });
}

const penggunaCabang = {
  id: "u1",
  kind: "branch",
  role: "branch",
  nama: "Grahita Bandung",
  email: "bandung@example.test",
  branch_id: "b1",
};

const katalog = [
  { id: "p1", nama: "Bio Magnetik", jenis: "reguler", harga: 100000 },
  { id: "p2", nama: "Produk dengan Expres", jenis: "reguler", harga: 114000, harga_dasar: 100000, pi_per_pcs: 10000, express_per_pcs: 1500, spv_per_pcs: 2500 },
  {
    id: "p7",
    nama: "Sertifikat Psikotes",
    jenis: "sertifikat",
    harga: 0,
    biaya_packaging: 3000,
  },
];

const draft = {
  id: "o1",
  status: "draft",
  verif_status: "belum",
  is_cnc: false,
  is_sertifikat: false,
  catatan: "dikirim pagi",
  total: 300000,
  jumlah_item: 3,
  created_at: "2026-10-07T02:00:00Z",
  updated_at: "2026-10-07T02:00:00.123456Z",
};

const draftLengkap = {
  ...draft,
  lines: [
    {
      line_no: 1,
      jenis: "product",
      product_id: "p1",
      nama: "Bio Magnetik",
      nama_instansi: "TK A",
      qty: 3,
      harga_satuan: 100000,
      subtotal: 300000,
    },
  ],
};

const terkirim = {
  id: "o2",
  nomor: "2026-10-01",
  status: "submitted",
  verif_status: "belum",
  is_cnc: false,
  is_sertifikat: false,
  tanggal: "2026-10-08",
  catatan: "",
  total: 500000,
  jumlah_item: 5,
  created_at: "2026-10-08T01:00:00Z",
  lines: [
    {
      line_no: 1,
      jenis: "product",
      product_id: "p1",
      nama: "Bio Magnetik",
      nama_instansi: "TK A",
      qty: 5,
      harga_satuan: 100000,
      subtotal: 500000,
      serial_number: "20261008001",
    },
  ],
};

interface Panggilan {
  url: string;
  init?: RequestInit;
}

/**
 * sertifikatCNC adalah pesanan Sertifikat ber-flag Cash & Carry (dibayar dari
 * deposit) — dipakai untuk memeriksa penanda C&C dan baris biaya packaging pada
 * halaman detail.
 */
const sertifikatCNC = {
  id: "o3",
  status: "submitted",
  verif_status: "belum",
  is_cnc: true,
  is_sertifikat: true,
  nomor: "2026-10-02",
  tanggal: "2026-10-08",
  catatan: "",
  total: 3000,
  jumlah_item: 10,
  created_at: "2026-10-08T01:00:00Z",
  lines: [
    {
      line_no: 1,
      jenis: "product",
      product_id: "p7",
      nama: "Sertifikat Psikotes",
        qty: 10,
      harga_satuan: 0,
      subtotal: 0,
    },
    {
      line_no: 2,
      jenis: "packaging",
      nama: "Biaya packaging",
      qty: 1,
      harga_satuan: 3000,
      subtotal: 3000,
    },
  ],
};

/**
 * fetchPesanan memasang fetch palsu untuk portal cabang: sesi, katalog, dan
 * endpoint pesanan. Setiap panggilan dicatat supaya tes dapat memeriksa URL,
 * metode, dan body yang benar-benar dikirim UI.
 */
function fetchPesanan(
  opsi: {
    daftar?: unknown[];
    detail?: unknown;
    dokumen?: { id: string; versi: number }[];
    bukti?: unknown[];
    rekening?: unknown[];
    rekeningGagalSetelah?: number;
    tundaRekeningGagalMs?: number;
    submitBankUnavailable?: boolean;
    submitProofPersistedFailure?: boolean;
    proofsUnavailable?: boolean;
    uploadBankUnavailable?: boolean;
    /** Flag cash_and_carry cabang sesi: pesanan dibayar dari saldo deposit. */
    cabangCNC?: boolean;
    cabangTempo?: boolean;
    allowTransfer?: boolean;
    tempoHeld?: boolean;
    /** Saldo deposit cabang sesi (GET /deposit) dan versi journal-nya. */
    saldoDeposit?: number;
    /** submitDepositBerubah menjawab submit pertama dengan 409 DEPOSIT_CHANGED. */
    submitDepositBerubah?: boolean;
    draftConflict?: boolean;
    /**
     * tundaDaftarMs menunda balasan GET /orders. Dipakai uji regresi anggaran
     * tunggu (F1-11): rantai sesi → daftar menempuh dua putaran, jadi balasan
     * yang lebih lambat dari tunggu bawaan Testing Library (1 dtk) tidak boleh
     * lagi membuat tabel tertinggal di SkeletonList.
     */
    tundaDaftarMs?: number;
  } = {},
) {
  const panggilan: Panggilan[] = [];
  const daftar = opsi.daftar ?? [draft, terkirim];
  const bukti = [...(opsi.bukti ?? [])];
  let proofSubmitFailure = opsi.submitProofPersistedFailure ?? false;
  const rekening = opsi.rekening ?? [
    { id: "ba-1", bank: "BCA", nama_pemilik: "PT Grahita", nomor: "1234567890", display_nomor: "••••7890" },
  ];
  const tunda = (ms: number) => new Promise((selesai) => setTimeout(selesai, ms));
  // Setelah submit berhasil, detail pesanan memuat versi yang sudah dikirim —
  // memaksa UI memuat ulang dan menampilkan nomor/serial.
  let setelahKirim = false;
  let jumlahRekening = 0;
  let depositBerubah = opsi.submitDepositBerubah ?? false;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string, init?: RequestInit) => {
      panggilan.push({ url: input, init });
      if (input.endsWith("/auth/me")) return json({ data: { user: penggunaCabang } });
      if (input.endsWith("/orders/o2/documents")) return json({ data: opsi.dokumen ?? [] });
      if (input.endsWith("/documents/invoice-revisi/download")) return json({ data: { url: "/files/invoice-revisi.pdf" } });
      if (input.endsWith("/catalog")) return json({ data: katalog });
      if (input.endsWith("/bank-accounts")) {
        jumlahRekening += 1;
        if (opsi.rekeningGagalSetelah && jumlahRekening > opsi.rekeningGagalSetelah) {
          if (opsi.tundaRekeningGagalMs) await tunda(opsi.tundaRekeningGagalMs);
          return json({ error: { code: "UNAVAILABLE", message: "Rekening terbaru gagal dimuat." } }, 503);
        }
        return json({ data: rekening });
      }
      if (input.endsWith("/deposit")) {
        return json({
          data: {
            branch_id: "b1",
            available_balance: opsi.saldoDeposit ?? 0,
            journal_version: 7,
            pending_topup_count: 0,
            pending_topup_amount_declared: 0,
          },
        });
      }
      if (input.endsWith("/tempo/overview")) {
        return json({ data: { hold_active: opsi.tempoHeld ?? false, overdue: opsi.tempoHeld ? 100000 : 0 } });
      }
      if (input.endsWith("/me/branch")) {
        return json({
          data: {
            id: "b1",
            nama: "Grahita Bandung",
            nama_kepala: "Sri",
            email: "a@b.test",
            telepon: "",
            is_cnc: opsi.cabangCNC ?? false,
            is_tempo: opsi.cabangTempo ?? false,
            allow_transfer: opsi.allowTransfer ?? !(opsi.cabangCNC || opsi.cabangTempo),
            is_active: true,
          },
        });
      }
      if (input.includes("/orders?status=draft")) {
        return json({ data: daftar.filter((o) => (o as { status: string }).status === "draft") });
      }
      if (input.endsWith("/orders") && (init?.method ?? "GET") === "GET") {
        if (opsi.tundaDaftarMs) await tunda(opsi.tundaDaftarMs);
        return json({ data: daftar });
      }
      if (input.endsWith("/orders") && init?.method === "POST") {
        return json({ data: { ...draft, id: "o-baru" } }, 201);
      }
      // Kirim pesanan (F1-14): multipart ke /orders/{id}/submit.
      if (input.endsWith("/orders/o1/submit") && init?.method === "POST") {
        if (proofSubmitFailure) {
          proofSubmitFailure = false;
          bukti.push({ id: "saved-retry", order_id: "o1", nama_file: "retry.png", sha256: "01".repeat(32), mime_type: "image/png", ukuran_byte: 1 });
          return json({ error: { code: "INTERNAL_ERROR", message: "Penjadwal belum tersedia." } }, 500);
        }
        if (opsi.submitBankUnavailable) {
          return json({ error: { code: "BRANCH_BANK_ACCOUNT_UNAVAILABLE", message: "Rekening tujuan berubah." } }, 409);
        }
        if (depositBerubah) {
          depositBerubah = false;
          return json({ error: { code: "DEPOSIT_CHANGED", message: "Saldo deposit berubah sejak ditampilkan." } }, 409);
        }
        setelahKirim = true;
        return json({ data: terkirim });
      }
      if (input.endsWith("/orders/o1") && (init?.method ?? "GET") === "GET") {
        return json({ data: setelahKirim ? terkirim : (opsi.detail ?? draftLengkap) });
      }
      if (input.endsWith("/orders/o1") && init?.method === "PUT") {
        if (opsi.draftConflict) return json({ error: { code: "DRAFT_CHANGED", message: "Draft telah berubah." } }, 409);
        return json({ data: { ...draftLengkap, total: 200000 } });
      }
      if (input.endsWith("/orders/o1") && init?.method === "DELETE") {
        return new Response(null, { status: 204 });
      }
      if (input.endsWith("/orders/o2")) return json({ data: opsi.detail ?? terkirim });
      // Bukti transfer (F1-13): daftar bukti, unggah multipart, dan tautan unduh.
      if (input.endsWith("/proofs") && init?.method === "POST") {
        if (opsi.uploadBankUnavailable) {
          return json({ error: { code: "BRANCH_BANK_ACCOUNT_UNAVAILABLE", message: "Rekening tujuan berubah." } }, 409);
        }
        return json({ data: bukti }, 201);
      }
      if (input.endsWith("/proofs")) return opsi.proofsUnavailable ? json({ error: { code: "UNAVAILABLE", message: "Bukti gagal dimuat" } }, 503) : json({ data: bukti });
      if (input.includes("/proofs/") && input.endsWith("/download")) {
        return json({ data: { url: "https://storage.test/bukti/abc.jpg?sig=1", expires_in: 300, nama_file: "transfer.jpg", mime_type: "image/jpeg" } });
      }
      return json({ error: { code: "NOT_FOUND", message: "tidak ada" } }, 404);
    }),
  );
  return panggilan;
}

describe("Customer Portal — daftar pesanan (F1-11)", () => {
  it("menampilkan nomor, tanggal, item, total, dan status tiap pesanan", async () => {
    fetchPesanan();

    render(<RouterProvider router={buatRouter("/pesanan")} />);

    // Draft belum punya nomor; pesanan yang sudah dikirim menampilkan nomornya.
    const tautanDraft = await screen.findByRole("link", { name: "Draft" });
    expect(tautanDraft.getAttribute("href")).toBe("/pesanan/o1");
    expect(screen.getByRole("link", { name: "2026-10-01" })).toBeDefined();
    expect(screen.getByText(/Dibuat/)).toBeDefined();
    expect(screen.getByText("Menunggu verifikasi")).toBeDefined();
    expect(screen.getByText(/300\.000/)).toBeDefined();
    expect(screen.getByText(/500\.000/)).toBeDefined();
  });

  it("memfilter daftar per status lewat URL dan API", async () => {
    const panggilan = fetchPesanan();

    render(<RouterProvider router={buatRouter("/pesanan")} />);
    await screen.findByRole("link", { name: "Draft" });

    fireEvent.click(screen.getByRole("button", { name: "Draft" }));

    await waitFor(() => {
      expect(panggilan.some((p) => p.url.includes("/orders?status=draft"))).toBe(true);
    });
    // Hanya draft yang tersisa di tabel.
    expect(screen.queryByRole("link", { name: "2026-10-01" })).toBeNull();
  });

  /**
   * Regresi F1-11 untuk kepak suite penuh: memuat daftar menempuh dua putaran
   * (sesi lewat /auth/me, lalu daftar lewat /orders). Pada host yang sibuk —
   * suite penuh menjalankan delapan berkas uji paralel — tunggu bawaan Testing
   * Library (1 dtk) habis lebih dulu, sehingga tabel tertinggal di SkeletonList
   * (`aria-busy="true"`, "Memuat data…") dan tautan "Draft" tidak pernah
   * ditemukan. Uji ini memaksa balasan /orders datang setelah 1,2 dtk: merah
   * bila anggaran tunggu dikembalikan ke bawaan, hijau bila anggaran suite
   * (test/setup.ts) berlaku.
   */
  it("keluar dari SkeletonList saat balasan daftar lebih lambat dari tunggu bawaan", async () => {
    const panggilan = fetchPesanan({ tundaDaftarMs: 1200 });

    render(<RouterProvider router={buatRouter("/pesanan")} />);

    const tautanDraft = await screen.findByRole("link", { name: "Draft" });
    expect(tautanDraft.getAttribute("href")).toBe("/pesanan/o1");
    expect(screen.getByRole("link", { name: "2026-10-01" })).toBeDefined();
    // Tabel tidak boleh menyisakan penanda memuat setelah data tiba.
    expect(screen.queryByText("Memuat data…")).toBeNull();
    expect(panggilan.some((p) => p.url.endsWith("/orders"))).toBe(true);
  });
});

describe("Customer Portal — detail pesanan (F1-11)", () => {
  it("menampilkan baris, total, catatan, dan aksi draft", async () => {
    fetchPesanan();

    render(<RouterProvider router={buatRouter("/pesanan/o1")} />);

    expect(await screen.findByRole("heading", { name: "Draft" })).toBeDefined();
    expect(screen.getByText("Bio Magnetik")).toBeDefined();
    expect(screen.getByText("dikirim pagi")).toBeDefined();
    expect(screen.getByRole("button", { name: "Ubah" })).toBeDefined();
    expect(screen.getByRole("button", { name: "Hapus draft" })).toBeDefined();
    expect(screen.getByRole("list", { name: "Daftar item pesanan" })).toBeDefined();
    expect(screen.getByRole("region", { name: "Ringkasan pesanan" })).toBeDefined();
  });

  it("menghapus draft setelah konfirmasi modal", async () => {
    const panggilan = fetchPesanan();

    render(<RouterProvider router={buatRouter("/pesanan/o1")} />);
    await screen.findByRole("heading", { name: "Draft" });

    fireEvent.click(screen.getByRole("button", { name: "Hapus draft" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Hapus draft" }));

    await waitFor(() => {
      const hapus = panggilan.find((p) => p.init?.method === "DELETE");
      expect(hapus).toBeDefined();
      expect(hapus?.url.endsWith("/orders/o1")).toBe(true);
    });
  });

  it("mengunci pesanan yang sudah dikirim: tanpa tombol ubah/hapus", async () => {
    const panggilan = fetchPesanan();

    render(<RouterProvider router={buatRouter("/pesanan/o2")} />);

    expect(await screen.findByRole("heading", { name: "2026-10-01" })).toBeDefined();
    expect(screen.queryByRole("button", { name: "Ubah" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Hapus draft" })).toBeNull();
    expect(screen.getByText(/sudah dikirim/)).toBeDefined();
    const items = screen.getByRole("list", { name: "Daftar item pesanan" });
    expect(within(items).queryByText("20261008001")).toBeNull();
    expect(screen.getByRole("link", { name: "Pembayaran" }).getAttribute("href")).toBe("#pembayaran-pesanan");
    expect(screen.getByRole("link", { name: "Invoice" }).getAttribute("href")).toBe("#invoice");
    expect(screen.getByText("TK A")).toBeDefined();
    expect(screen.getByText("Invoice akan tersedia setelah pesanan disetujui dan dokumen terbit.")).toBeDefined();
    expect(panggilan.some((p) => p.url.endsWith("/orders/o2/documents"))).toBe(false);
    expect(screen.getAllByRole("link", { name: "Pesanan" }).some((link) => link.getAttribute("href") === "/pesanan")).toBe(true);
  });

  it("menampilkan invoice Tempo yang sudah disetujui beserta versi lama dan mengunduh PDF pilihan", async () => {
    const panggilan = fetchPesanan({
      detail: { ...terkirim, is_tempo: true, status: "approved_unpaid", versi: 1 },
      dokumen: [{ id: "invoice-asli", versi: 0 }, { id: "invoice-revisi", versi: 1 }],
    });
    const buka = vi.spyOn(window, "open").mockImplementation(() => null);
    render(<RouterProvider router={buatRouter("/pesanan/o2#invoice")} />);

    const versi = await screen.findByRole("list", { name: "Versi invoice" });
    const baris = within(versi).getAllByRole("listitem");
    expect(within(baris[0]).getByText("Terbaru")).toBeDefined();
    expect(within(baris[1]).getByText("Asli")).toBeDefined();
    fireEvent.click(within(baris[0]).getByRole("button", { name: "Unduh PDF invoice revisi 1" }));
    await waitFor(() => expect(buka).toHaveBeenCalledWith("/files/invoice-revisi.pdf", "_blank", "noopener,noreferrer"));
    expect(panggilan.some((p) => p.url.endsWith("/documents/invoice-revisi/download"))).toBe(true);
  });

  it("tetap menampilkan snapshot Tempo order lama setelah izin cabang berubah", async () => {
    fetchPesanan({
      allowTransfer: true,
      cabangCNC: false,
      cabangTempo: false,
      detail: {
        ...terkirim,
        is_tempo: true,
        status: "approved_unpaid",
        tempo_paid_amount: 125000,
        tempo_due_date: "2026-11-05",
      },
    });

    render(<RouterProvider router={buatRouter("/pesanan/o2")} />);

    expect(await screen.findByRole("heading", { name: "2026-10-01" })).toBeDefined();
    expect(screen.getByText("Tempo")).toBeDefined();
    expect(screen.getByRole("heading", { name: "Pembayaran Tempo" })).toBeDefined();
    expect(screen.getByText("2026-11-05")).toBeDefined();
    expect(screen.queryByRole("heading", { name: "Bukti transfer" })).toBeNull();
  });
});

describe("Customer Portal — editor pesanan (F1-11)", () => {
  it("menjaga isian tab lama saat konflik dan memuat ulang hanya atas pilihan pengguna", async () => {
    fetchPesanan({ draftConflict: true });
    render(<RouterProvider router={buatRouter("/pesanan/o1/ubah")} />);
    const instansi = await screen.findByLabelText("Nama Instansi baris 1");
    fireEvent.change(instansi, { target: { value: "Perubahan lokal" } });
    fireEvent.click(screen.getByRole("button", { name: "Simpan draft" }));
    expect(await screen.findByText("Draft telah berubah.")).toBeDefined();
    expect((screen.getByLabelText("Nama Instansi baris 1") as HTMLInputElement).value).toBe("Perubahan lokal");
    expect((screen.getByRole("button", { name: "Simpan draft" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole("link", { name: "Lihat draft terbaru di tab baru" }).getAttribute("target")).toBe("_blank");
    fireEvent.click(screen.getByRole("button", { name: "Muat ulang dan buang perubahan lokal" }));
    await waitFor(() => expect((screen.getByLabelText("Nama Instansi baris 1") as HTMLInputElement).value).toBe("TK A"));
    expect((screen.getByRole("button", { name: "Simpan draft" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("menghitung tambahan Express dan Super Express sekali per baris", async () => {
    const panggilan = fetchPesanan();
    render(<RouterProvider router={buatRouter("/pesanan/baru")} />);
    fireEvent.change(await screen.findByLabelText("Produk baris 1"), { target: { value: "p2" } });
    fireEvent.change(screen.getByLabelText("Nama Instansi baris 1"), { target: { value: "TK A" } });
    expect(screen.getByTestId("total-draft").textContent).toMatch(/112\.500/);
    fireEvent.change(screen.getByLabelText("Layanan baris 1"), { target: { value: "express" } });
    fireEvent.click(screen.getByRole("button", { name: "Tambah qty baris 1" }));
    expect(screen.getByTestId("total-draft").textContent).toMatch(/325\.000/);
    fireEvent.click(screen.getByRole("button", { name: "Tambah baris" }));
    fireEvent.change(screen.getByLabelText("Produk baris 2"), { target: { value: "p2" } });
    fireEvent.change(screen.getByLabelText("Nama Instansi baris 2"), { target: { value: "SD B" } });
    expect((screen.getByLabelText("Layanan baris 2") as HTMLSelectElement).value).toBe("regular");
    fireEvent.change(screen.getByLabelText("Layanan baris 2"), { target: { value: "super_express" } });
    expect(screen.getByTestId("total-draft").textContent).toMatch(/587\.500/);
    fireEvent.click(screen.getByRole("button", { name: "Simpan draft" }));
    await waitFor(() => {
      const kirim = panggilan.find((p) => p.init?.method === "POST" && p.url.endsWith("/orders"));
      expect(JSON.parse(String(kirim?.init?.body)).lines.map((l: { service_level: string }) => l.service_level))
        .toEqual(["express", "super_express"]);
    });
  });
  it("menghitung subtotal & total live dari harga cabang lalu menyimpan draft", async () => {
    const panggilan = fetchPesanan();

    render(<RouterProvider router={buatRouter("/pesanan/baru")} />);

    const pilih = await screen.findByLabelText("Produk baris 1");
    fireEvent.change(pilih, { target: { value: "p1" } });
    fireEvent.change(screen.getByLabelText("Nama Instansi baris 1"), { target: { value: "TK A" } });

    // Harga satuan datang dari katalog cabang, bukan diisi pengguna.
    const subtotalAwal = await screen.findByTestId("total-draft");
    expect(subtotalAwal.textContent).toMatch(/100\.000/);

    fireEvent.click(screen.getByRole("button", { name: "Tambah qty baris 1" }));
    expect((screen.getByLabelText("Qty baris 1") as HTMLInputElement).value).toBe("2");
    expect(screen.getByTestId("total-draft").textContent).toMatch(/200\.000/);

    fireEvent.change(screen.getByLabelText("Catatan (opsional)"), {
      target: { value: "dikirim pagi" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Simpan draft" }));

    await waitFor(() => {
      const kirim = panggilan.find((p) => p.init?.method === "POST" && p.url.endsWith("/orders"));
      expect(kirim).toBeDefined();
      // Harga/total dihitung server; nama instansi melekat pada baris.
      expect(JSON.parse(String(kirim?.init?.body))).toEqual({
        catatan: "dikirim pagi",
        lines: [{ product_id: "p1", qty: 2, nama_instansi: "TK A", keterangan: "", service_level: "regular" }],
      });
    });
  });

  it("menolak menyimpan draft tanpa produk", async () => {
    const panggilan = fetchPesanan();

    render(<RouterProvider router={buatRouter("/pesanan/baru")} />);
    await screen.findByLabelText("Produk baris 1");

    fireEvent.click(screen.getByRole("button", { name: "Simpan draft" }));

    expect(await screen.findByText("Pilih minimal satu produk sebelum menyimpan draft.")).toBeDefined();
    expect(panggilan.some((p) => p.init?.method === "POST")).toBe(false);
  });

  it("menjaga dua instansi pada dua baris produk yang sama", async () => {
    const panggilan = fetchPesanan();
    render(<RouterProvider router={buatRouter("/pesanan/baru")} />);
    fireEvent.change(await screen.findByLabelText("Produk baris 1"), { target: { value: "p1" } });
    fireEvent.change(screen.getByLabelText("Nama Instansi baris 1"), { target: { value: "TK A" } });
    fireEvent.click(screen.getByRole("button", { name: "Tambah baris" }));
    const produkKedua = screen.getByLabelText("Produk baris 2") as HTMLSelectElement;
    expect((within(produkKedua).getByRole("option", { name: "Bio Magnetik" }) as HTMLOptionElement).disabled).toBe(false);
    fireEvent.change(produkKedua, { target: { value: "p1" } });
    fireEvent.change(screen.getByLabelText("Nama Instansi baris 2"), { target: { value: "SD B" } });
    fireEvent.click(screen.getByRole("button", { name: "Simpan draft" }));
    await waitFor(() => {
      const kirim = panggilan.find((p) => p.init?.method === "POST" && p.url.endsWith("/orders"));
      expect(kirim).toBeDefined();
      expect(JSON.parse(String(kirim?.init?.body)).lines).toEqual([
        { product_id: "p1", qty: 1, nama_instansi: "TK A", keterangan: "", service_level: "regular" },
        { product_id: "p1", qty: 1, nama_instansi: "SD B", keterangan: "", service_level: "regular" },
      ]);
    });
  });

  it("menandai Sertifikat terpisah dan tetap mengizinkan beberapa instansi", async () => {
    fetchPesanan();

    render(<RouterProvider router={buatRouter("/pesanan/baru")} />);
    const pilih = await screen.findByLabelText("Produk baris 1");
    fireEvent.change(pilih, { target: { value: "p7" } });

    expect(await screen.findByText(/Sertifikat dipesan terpisah/)).toBeDefined();
    expect((screen.getByRole("button", { name: "Tambah baris" }) as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Tambah baris" }));
    expect(screen.getByLabelText("Nama Instansi baris 2")).toBeDefined();
  });

  it("memuat draft yang diubah dan mempertahankan nama instansi", async () => {
    const panggilan = fetchPesanan();

    render(<RouterProvider router={buatRouter("/pesanan/o1/ubah")} />);

    const pilih = (await screen.findByLabelText("Produk baris 1")) as HTMLSelectElement;
    await waitFor(() => expect(pilih.value).toBe("p1"));
    expect((screen.getByLabelText("Catatan (opsional)") as HTMLTextAreaElement).value).toBe(
      "dikirim pagi",
    );

    fireEvent.change(screen.getByLabelText("Qty baris 1"), { target: { value: "4" } });
    fireEvent.click(screen.getByRole("button", { name: "Simpan draft" }));

    await waitFor(() => {
      const kirim = panggilan.find((p) => p.init?.method === "PUT");
      expect(kirim?.url.endsWith("/orders/o1")).toBe(true);
      expect(JSON.parse(String(kirim?.init?.body))).toEqual({
        expected_updated_at: draft.updated_at,
        catatan: "dikirim pagi",
        lines: [{ product_id: "p1", qty: 4, nama_instansi: "TK A", keterangan: "", service_level: "regular" }],
      });
    });
  });

  it("menampilkan baris biaya packaging terkunci dan ikut menghitung total", async () => {
    fetchPesanan();

    render(<RouterProvider router={buatRouter("/pesanan/baru")} />);
    const pilih = await screen.findByLabelText("Produk baris 1");
    fireEvent.change(pilih, { target: { value: "p7" } });

    // Baris biaya packaging ditampilkan sebagai baris terkunci: dibuat server,
    // tidak bisa diubah atau dihapus dari editor (PRD CP-SER-02).
    const pack = await screen.findByTestId("baris-packaging");
    expect(within(pack).getByText("Biaya packaging")).toBeDefined();
    expect(within(pack).getAllByText(/3\.000/).length).toBeGreaterThan(0);
    expect(within(pack).queryByRole("button")).toBeNull();
    expect(within(pack).queryByRole("checkbox")).toBeNull();

    // Total editor sudah termasuk biaya packaging (0 × qty + 3.000).
    expect(screen.getByTestId("total-draft").textContent).toMatch(/3\.000/);
    expect(await screen.findByText(/ditambahkan otomatis per pesanan/)).toBeDefined();
  });

  it("tidak menampilkan baris packaging untuk pesanan reguler", async () => {
    fetchPesanan();

    render(<RouterProvider router={buatRouter("/pesanan/baru")} />);
    const pilih = await screen.findByLabelText("Produk baris 1");
    fireEvent.change(pilih, { target: { value: "p1" } });

    await screen.findByTestId("total-draft");
    expect(screen.queryByTestId("baris-packaging")).toBeNull();
  });
});

describe("Customer Portal — Sertifikat & Cash and Carry (F1-12)", () => {
  it("menandai C&C tanpa jatuh tempo dan mengunci baris packaging di detail", async () => {
    fetchPesanan({ detail: sertifikatCNC });

    render(<RouterProvider router={buatRouter("/pesanan/o1")} />);

    expect(await screen.findByRole("heading", { name: "2026-10-02" })).toBeDefined();
    // Penanda C&C (PRD CP-CNC-03); C&C dibayar deposit sehingga tidak berutang.
    expect(screen.getByText("Deposit")).toBeDefined();
    expect(screen.getByText("Sertifikat")).toBeDefined();
    expect(screen.queryByText(/Jatuh tempo/)).toBeNull();
    // Baris biaya packaging tampil di rincian dengan harga snapshot-nya.
    expect(screen.getByText("Biaya packaging")).toBeDefined();
    expect(screen.getAllByText(/3\.000/).length).toBeGreaterThan(0);
    // Pesanan yang sudah dikirim tetap terkunci untuk cabang.
    expect(screen.queryByRole("button", { name: "Ubah" })).toBeNull();
  });
});

describe("Customer Portal — kirim pesanan (F1-14)", () => {
  it("memblokir transfer ketika cabang tidak memiliki rekening efektif", async () => {
    const panggilan = fetchPesanan({ rekening: [] });

    render(<RouterProvider router={buatRouter("/pesanan/o1")} />);
    await screen.findByRole("heading", { name: "Draft" });
    fireEvent.click(screen.getByRole("button", { name: "Kirim pesanan" }));
    const dialog = await screen.findByRole("dialog");

    expect(await within(dialog).findByText(/Rekening tujuan untuk cabang ini belum ditetapkan/)).toBeDefined();
    expect(within(dialog).getByRole("button", { name: "Kirim pesanan" }).hasAttribute("disabled")).toBe(true);
    expect(panggilan.some((p) => p.url.endsWith("/submit"))).toBe(false);
  });

  it("membuang rekening lama dan tetap fail-closed ketika refetch setelah konflik gagal", async () => {
    const panggilan = fetchPesanan({ rekeningGagalSetelah: 1, submitBankUnavailable: true });
    render(<RouterProvider router={buatRouter("/pesanan/o1")} />);
    await screen.findByRole("heading", { name: "Draft" });
    fireEvent.click(screen.getByRole("button", { name: "Kirim pesanan" }));
    const dialog = await screen.findByRole("dialog");
    const berkas = new File(["data"], "transfer.jpg", { type: "image/jpeg" });
    fireEvent.change(within(dialog).getByLabelText(/Bukti transfer \(JPG\/PNG\/PDF/), { target: { files: [berkas] } });
    const tombol = within(dialog).getByRole("button", { name: "Kirim pesanan" });
    await waitFor(() => expect((tombol as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(tombol);
    expect(await within(dialog).findByText(/Rekening tujuan terbaru tidak dapat dimuat/)).toBeDefined();
    expect((tombol as HTMLButtonElement).disabled).toBe(true);
    expect(panggilan.filter((p) => p.url.endsWith("/bank-accounts")).length).toBeGreaterThanOrEqual(2);
  });

  it("membuka modal kirim: bukti wajib untuk cabang non-C&C", async () => {
    fetchPesanan();

    render(<RouterProvider router={buatRouter("/pesanan/o1")} />);
    await screen.findByRole("heading", { name: "Draft" });

    fireEvent.click(screen.getByRole("button", { name: "Kirim pesanan" }));
    const dialog = await screen.findByRole("dialog");

    expect(within(dialog).getByText(/nomor pesanan dibuat/)).toBeDefined();
    expect(within(dialog).getByLabelText(/minimal satu berkas/)).toBeDefined();
    // Cabang tanpa flag C&C tidak memakai deposit (CP-CNC-01).
    expect(within(dialog).queryByTestId("rincian-bayar")).toBeNull();
  });

  it("menolak mengirim pesanan non-C&C tanpa bukti tanpa memanggil API", async () => {
    const panggilan = fetchPesanan();

    render(<RouterProvider router={buatRouter("/pesanan/o1")} />);
    await screen.findByRole("heading", { name: "Draft" });
    fireEvent.click(screen.getByRole("button", { name: "Kirim pesanan" }));

    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Kirim pesanan" }));

    expect(
      await within(dialog).findByText("Pesanan wajib disertai minimal satu bukti transfer (JPG, PNG, atau PDF)."),
    ).toBeDefined();
    expect(panggilan.some((p) => p.url.endsWith("/submit"))).toBe(false);
  });

  it("mengirim multipart bukti tanpa versi saldo deposit lalu menampilkan nomor pesanan", async () => {
    const panggilan = fetchPesanan();

    render(<RouterProvider router={buatRouter("/pesanan/o1")} />);
    await screen.findByRole("heading", { name: "Draft" });
    fireEvent.click(screen.getByRole("button", { name: "Kirim pesanan" }));
    const dialog = await screen.findByRole("dialog");

    const berkas = new File(["data"], "transfer.jpg", { type: "image/jpeg" });
    fireEvent.change(within(dialog).getByLabelText(/Bukti transfer \(JPG\/PNG\/PDF/), {
      target: { files: [berkas] },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Kirim pesanan" }));

    await waitFor(() => {
      expect(panggilan.some((p) => p.init?.method === "POST" && p.url.endsWith("/orders/o1/submit"))).toBe(
        true,
      );
    });
    const kirim = panggilan.find((p) => p.url.endsWith("/orders/o1/submit"));
    expect(kirim?.init?.body instanceof FormData).toBe(true);
    const form = kirim?.init?.body as FormData;
    expect(form.getAll("file").length).toBe(1);
    expect(form.get("expected_journal_version")).toBeNull();
    expect(form.get("payment_mode")).toBe("transfer");
    // Content-Type tidak disetel manual supaya boundary multipart tetap sah.
    expect((kirim?.init?.headers as Record<string, string>)["Content-Type"]).toBeUndefined();

    // Setelah berhasil: halaman memuat ulang detail yang sudah dikirim.
    expect(await screen.findByRole("heading", { name: "2026-10-01" })).toBeDefined();
    expect(
      screen.getByText(/Pesanan sudah dikirim\. Nomor pesanan sudah terbit/),
    ).toBeDefined();
    expect(screen.queryByRole("button", { name: "Ubah" })).toBeNull();
  });

  it("memilih satu cara bayar per pesanan dan tetap mengizinkan transfer saat Tempo ditahan", async () => {
    const panggilan = fetchPesanan({ cabangCNC: true, cabangTempo: true, allowTransfer: true, tempoHeld: true, saldoDeposit: 500000 });
    render(<RouterProvider router={buatRouter("/pesanan/o1")} />);
    await screen.findByRole("heading", { name: "Draft" });
    fireEvent.click(screen.getByRole("button", { name: "Kirim pesanan" }));
    const dialog = await screen.findByRole("dialog");

    expect(within(dialog).getByRole("radio", { name: /Transfer/ })).toBeDefined();
    expect(within(dialog).getByRole("radio", { name: /Deposit/ })).toBeDefined();
    await waitFor(() => expect(within(dialog).getByRole("radio", { name: /Tempo/ }).hasAttribute("disabled")).toBe(true));
    expect(within(dialog).getByRole("button", { name: "Kirim pesanan" }).hasAttribute("disabled")).toBe(true);

    fireEvent.click(within(dialog).getByRole("radio", { name: /Deposit/ }));
    await within(dialog).findByTestId("rincian-bayar");
    fireEvent.click(within(dialog).getByRole("button", { name: "Kirim pesanan" }));
    await waitFor(() => expect(panggilan.some((p) => p.url.endsWith("/orders/o1/submit"))).toBe(true));
    const form = panggilan.find((p) => p.url.endsWith("/orders/o1/submit"))?.init?.body as FormData;
    expect(form.get("payment_mode")).toBe("deposit");
    expect(form.get("expected_journal_version")).toBe("7");
  });

  it("mengirim pesanan Tempo tanpa bukti dan menyerahkan tanggal bisnis kepada server", async () => {
    const panggilan = fetchPesanan({ allowTransfer: false, cabangCNC: false, cabangTempo: true });
    render(<RouterProvider router={buatRouter("/pesanan/o1")} />);
    await screen.findByRole("heading", { name: "Draft" });
    fireEvent.click(screen.getByRole("button", { name: "Kirim pesanan" }));
    const dialog = await screen.findByRole("dialog");

    expect(within(dialog).queryByLabelText(/Bukti transfer/)).toBeNull();
    const pilihanTempo = within(dialog).getByRole("radio", { name: /^Tempo/ });
    fireEvent.click(pilihanTempo);
    const tombolKirim = within(dialog).getByRole("button", { name: "Kirim pesanan" });
    await waitFor(() => expect((tombolKirim as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(tombolKirim);

    await waitFor(() => expect(panggilan.some((p) => p.url.endsWith("/orders/o1/submit"))).toBe(true));
    const form = panggilan.find((p) => p.url.endsWith("/orders/o1/submit"))?.init?.body as FormData;
    expect(form.get("payment_mode")).toBe("tempo");
    expect(form.getAll("file")).toHaveLength(0);
    // Tanggal/periode tidak pernah dikirim browser; server menetapkannya dari
    // jam bisnis WIB yang diuji terpisah pada PostgreSQL dengan fixed clock.
    expect(Array.from(form.keys())).toEqual(["payment_mode"]);
  });

  it("order baru hanya menawarkan cara bayar yang saat ini diizinkan", async () => {
    fetchPesanan({ allowTransfer: true, cabangCNC: false, cabangTempo: false });
    render(<RouterProvider router={buatRouter("/pesanan/o1")} />);
    await screen.findByRole("heading", { name: "Draft" });
    fireEvent.click(screen.getByRole("button", { name: "Kirim pesanan" }));
    const dialog = await screen.findByRole("dialog");

    expect(within(dialog).getByRole("radio", { name: /Transfer/ })).toBeDefined();
    expect(within(dialog).queryByRole("radio", { name: /Deposit/ })).toBeNull();
    expect(within(dialog).queryByRole("radio", { name: /^Tempo/ })).toBeNull();
  });

  it("cabang C&C bersaldo cukup dibayar penuh dari deposit tanpa bukti", async () => {
    const panggilan = fetchPesanan({ cabangCNC: true, saldoDeposit: 500000 });

    render(<RouterProvider router={buatRouter("/pesanan/o1")} />);
    await screen.findByRole("heading", { name: "Draft" });
    fireEvent.click(screen.getByRole("button", { name: "Kirim pesanan" }));
    const dialog = await screen.findByRole("dialog");

    // Rincian: total 300.000 seluruhnya dari deposit, sisa transfer nol.
    const rincian = await within(dialog).findByTestId("rincian-bayar");
    expect(within(rincian).getByTestId("sisa-transfer").textContent).toMatch(/Rp\s?0$/);
    expect(within(dialog).queryByLabelText(/Bukti transfer/)).toBeNull();

    fireEvent.click(within(dialog).getByRole("button", { name: "Kirim pesanan" }));
    await waitFor(() => {
      expect(panggilan.some((p) => p.url.endsWith("/orders/o1/submit"))).toBe(true);
    });
    const form = panggilan.find((p) => p.url.endsWith("/orders/o1/submit"))?.init?.body as FormData;
    // Versi saldo yang ditampilkan ikut terkirim supaya potongan tidak berubah diam-diam.
    expect(form.get("expected_journal_version")).toBe("7");
    expect(form.getAll("file").length).toBe(0);
  });

  it("cabang C&C bersaldo kurang wajib mengunggah bukti untuk sisanya", async () => {
    const panggilan = fetchPesanan({ cabangCNC: true, saldoDeposit: 50000 });

    render(<RouterProvider router={buatRouter("/pesanan/o1")} />);
    await screen.findByRole("heading", { name: "Draft" });
    fireEvent.click(screen.getByRole("button", { name: "Kirim pesanan" }));
    const dialog = await screen.findByRole("dialog");

    const rincian = await within(dialog).findByTestId("rincian-bayar");
    expect(within(rincian).getByTestId("sisa-transfer").textContent).toMatch(/250\.000/);
    fireEvent.click(within(dialog).getByRole("button", { name: "Kirim pesanan" }));
    expect(await within(dialog).findByText(/Unggah bukti transfer untuk sisanya/)).toBeDefined();
    expect(panggilan.some((p) => p.url.endsWith("/submit"))).toBe(false);

    const berkas = new File(["data"], "transfer.jpg", { type: "image/jpeg" });
    fireEvent.change(within(dialog).getByLabelText(/Bukti transfer sisa pembayaran/), { target: { files: [berkas] } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Kirim pesanan" }));
    await waitFor(() => {
      expect(panggilan.some((p) => p.url.endsWith("/orders/o1/submit"))).toBe(true);
    });
    const form = panggilan.find((p) => p.url.endsWith("/orders/o1/submit"))?.init?.body as FormData;
    expect(form.getAll("file").length).toBe(1);
    expect(form.get("expected_journal_version")).toBe("7");
  });

  it("cabang C&C bersaldo nol wajib mengunggah bukti untuk seluruh total", async () => {
    const panggilan = fetchPesanan({ cabangCNC: true, saldoDeposit: 0 });

    render(<RouterProvider router={buatRouter("/pesanan/o1")} />);
    await screen.findByRole("heading", { name: "Draft" });
    fireEvent.click(screen.getByRole("button", { name: "Kirim pesanan" }));
    const dialog = await screen.findByRole("dialog");

    const rincian = await within(dialog).findByTestId("rincian-bayar");
    expect(within(rincian).getByTestId("sisa-transfer").textContent).toMatch(/300\.000/);
    fireEvent.click(within(dialog).getByRole("button", { name: "Kirim pesanan" }));
    expect(await within(dialog).findByText(/Unggah bukti transfer untuk sisanya/)).toBeDefined();
    expect(panggilan.some((p) => p.url.endsWith("/submit"))).toBe(false);

    const berkas = new File(["seluruh-total"], "transfer-penuh.jpg", { type: "image/jpeg" });
    fireEvent.change(within(dialog).getByLabelText(/Bukti transfer sisa pembayaran/), {
      target: { files: [berkas] },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Kirim pesanan" }));
    await waitFor(() => {
      expect(panggilan.some((p) => p.url.endsWith("/orders/o1/submit"))).toBe(true);
    });
    const form = panggilan.find((p) => p.url.endsWith("/orders/o1/submit"))?.init?.body as FormData;
    expect(form.get("payment_mode")).toBe("deposit");
    expect(form.get("expected_journal_version")).toBe("7");
    expect(form.getAll("file")).toHaveLength(1);
  });

  it("saldo yang berubah saat dikirim memuat ulang saldo dan menjelaskan alasannya", async () => {
    const panggilan = fetchPesanan({ cabangCNC: true, saldoDeposit: 500000, submitDepositBerubah: true });

    render(<RouterProvider router={buatRouter("/pesanan/o1")} />);
    await screen.findByRole("heading", { name: "Draft" });
    fireEvent.click(screen.getByRole("button", { name: "Kirim pesanan" }));
    const dialog = await screen.findByRole("dialog");
    await within(dialog).findByTestId("rincian-bayar");

    fireEvent.click(within(dialog).getByRole("button", { name: "Kirim pesanan" }));
    expect(await within(dialog).findByText(/Saldo deposit berubah sejak ditampilkan/)).toBeDefined();
    await waitFor(() => {
      expect(panggilan.filter((p) => p.url.endsWith("/deposit")).length).toBeGreaterThanOrEqual(2);
    });
  });
});

describe("Customer Portal — bukti transfer (F1-13)", () => {
  const buktiDua = [
    {
      id: "pf1",
      order_id: "o2",
      nama_file: "transfer-cicilan-1.jpg",
      mime_type: "image/jpeg",
      ukuran_byte: 204800,
      sha256: "a".repeat(64),
      uploaded_by_kind: "branch",
      created_at: "2026-10-08T02:00:00Z",
    },
    {
      id: "pf2",
      order_id: "o2",
      nama_file: "koreksi-admin.pdf",
      mime_type: "application/pdf",
      ukuran_byte: 1024,
      sha256: "b".repeat(64),
      uploaded_by_kind: "admin",
      uploaded_by_nama: "Budi",
      created_at: "2026-10-08T03:00:00Z",
    },
  ];

  it("pesanan Tempo mengarahkan pelunasan ke Tagihan tanpa form bukti pesanan", async () => {
    const panggilan = fetchPesanan({ detail: { ...terkirim, is_tempo: true, status: "submitted" } });
    render(<RouterProvider router={buatRouter("/pesanan/o2")} />);

    expect(await screen.findByRole("heading", { name: "Pembayaran Tempo" })).toBeDefined();
    expect(screen.getByText(/menunggu persetujuan admin/i)).toBeDefined();
    expect(screen.getByRole("link", { name: "Lihat Tagihan" })).toBeDefined();
    expect(screen.queryByRole("heading", { name: "Bukti transfer" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Unggah bukti" })).toBeNull();
    expect(panggilan.some((p) => p.url.endsWith("/proofs"))).toBe(false);
  });

  it("menampilkan bukti beserta penanda pengunggah cabang/admin", async () => {
    fetchPesanan({ bukti: buktiDua });

    render(<RouterProvider router={buatRouter("/pesanan/o2")} />);

    expect(await screen.findByRole("heading", { name: "Bukti transfer" })).toBeDefined();
    // Baris bukti dimuat lewat permintaan terpisah dari detail pesanan, jadi
    // ditunggu dulu — bukan diasumsikan sudah ada saat heading muncul.
    expect(await screen.findByText("transfer-cicilan-1.jpg")).toBeDefined();
    expect(screen.getByText("koreksi-admin.pdf")).toBeDefined();
    // Unggahan cabang tidak bernama; unggahan admin menandai namanya (AP-ORD-06).
    expect(
      screen.getAllByText("Cabang").some((el) => el.closest("td")?.getAttribute("data-label") === "Pengunggah"),
    ).toBe(true);
    expect(screen.getByText("Admin Budi")).toBeDefined();
    expect(screen.getByText("200 KB")).toBeDefined();
  });

  it("pratinjau memakai tautan unduh berumur pendek dan bisa di-zoom", async () => {
    const panggilan = fetchPesanan({ bukti: buktiDua });

    render(<RouterProvider router={buatRouter("/pesanan/o2")} />);
    await screen.findByText("transfer-cicilan-1.jpg");

    fireEvent.click(screen.getAllByRole("button", { name: "Lihat" })[0]);

    expect(await screen.findByTestId("pratinjau-bukti")).toBeDefined();
    expect(panggilan.some((p) => p.url.endsWith("/proofs/pf1/download"))).toBe(true);
    const gambar = screen.getByTestId("pratinjau-bukti");
    expect(gambar.getAttribute("src")).toContain("?sig=1");

    // Klik gambar menyalakan zoom (kelas berubah).
    const kelasAwal = gambar.className;
    fireEvent.click(gambar);
    expect(screen.getByTestId("pratinjau-bukti").className).not.toBe(kelasAwal);
  });

  it("mengunggah berkas bukti sebagai multipart ke endpoint proofs", async () => {
    const panggilan = fetchPesanan({ bukti: [] });

    render(<RouterProvider router={buatRouter("/pesanan/o2")} />);
    await screen.findByTestId("bukti-kosong");

    const berkas = new File(["data"], "transfer.jpg", { type: "image/jpeg" });
    fireEvent.change(screen.getByLabelText(/Tambah bukti/), { target: { files: [berkas] } });
    fireEvent.click(screen.getByRole("button", { name: "Unggah bukti" }));

    await waitFor(() => {
      const kirim = panggilan.find((p) => p.init?.method === "POST" && p.url.endsWith("/orders/o2/proofs"));
      expect(kirim).toBeDefined();
    });
    const kirim = panggilan.find((p) => p.init?.method === "POST" && p.url.endsWith("/orders/o2/proofs"));
    expect(kirim?.init?.body instanceof FormData).toBe(true);
    const form = kirim?.init?.body as FormData;
    expect(form.getAll("file").length).toBe(1);
    // Content-Type TIDAK disetel manual supaya boundary multipart tetap sah.
    const headers = kirim?.init?.headers as Record<string, string>;
    expect(headers["Content-Type"]).toBeUndefined();
  });

  it("memblokir unggah bukti ketika rekening efektif tidak tersedia", async () => {
    const panggilan = fetchPesanan({ bukti: [], rekening: [] });

    render(<RouterProvider router={buatRouter("/pesanan/o2")} />);
    expect(await screen.findByText(/Unggah bukti diblokir karena rekening tujuan cabang belum ditetapkan/)).toBeDefined();
    expect(screen.getByRole("button", { name: "Unggah bukti" }).hasAttribute("disabled")).toBe(true);
    expect(panggilan.some((p) => p.init?.method === "POST" && p.url.endsWith("/proofs"))).toBe(false);
  });

  it("menghapus nomor lama selama refetch dan tetap fail-closed ketika assignment berubah", async () => {
    const panggilan = fetchPesanan({
      bukti: [],
      rekeningGagalSetelah: 2,
      tundaRekeningGagalMs: 100,
      uploadBankUnavailable: true,
    });

    render(<RouterProvider router={buatRouter("/pesanan/o2")} />);
    expect(await screen.findByText("1234567890")).toBeDefined();
    const berkas = new File(["data"], "transfer.jpg", { type: "image/jpeg" });
    fireEvent.change(screen.getByLabelText(/Tambah bukti/), { target: { files: [berkas] } });
    fireEvent.click(screen.getByRole("button", { name: "Unggah bukti" }));

    expect(await screen.findByText(/Unggah bukti diblokir sampai rekening tujuan terbaru selesai diperiksa/)).toBeDefined();
    expect(screen.queryByText("1234567890")).toBeNull();
    expect(screen.getByRole("button", { name: "Unggah bukti" }).hasAttribute("disabled")).toBe(true);

    expect(await screen.findByText("Rekening terbaru gagal dimuat.")).toBeDefined();
    expect(screen.queryByText("1234567890")).toBeNull();
    expect(screen.getByRole("button", { name: "Unggah bukti" }).hasAttribute("disabled")).toBe(true);
    expect(panggilan.filter((p) => p.url.endsWith("/bank-accounts")).length).toBeGreaterThanOrEqual(4);
  });

  it("pesanan selesai tidak menampilkan form unggah", async () => {
    fetchPesanan({ detail: { ...terkirim, status: "done" }, bukti: buktiDua });

    render(<RouterProvider router={buatRouter("/pesanan/o2")} />);
    await screen.findByRole("heading", { name: "Bukti transfer" });

    expect(screen.queryByRole("button", { name: "Unggah bukti" })).toBeNull();
    expect(screen.queryByLabelText(/Tambah bukti/)).toBeNull();
  });

  it("draft tidak punya bagian bukti sama sekali", async () => {
    const panggilan = fetchPesanan();

    render(<RouterProvider router={buatRouter("/pesanan/o1")} />);
    await screen.findByRole("heading", { name: "Draft" });

    expect(screen.queryByRole("heading", { name: "Bukti transfer" })).toBeNull();
    expect(panggilan.some((p) => p.url.includes("/proofs"))).toBe(false);
  });
});


describe("Retry submit dengan bukti draft tersimpan", () => {
  it("memakai bukti tersimpan saat modal dibuka tanpa mengunggah ulang", async () => {
    const calls = fetchPesanan({ bukti: [{ id: "saved", nama_file: "tersimpan.png", sha256: "01".repeat(32) }] });
    render(<RouterProvider router={buatRouter("/pesanan/o1")} />);
    fireEvent.click(await screen.findByRole("button", { name: "Kirim pesanan" }));
    const dialog = await screen.findByRole("dialog");
    await within(dialog).findByText("tersimpan.png");
    fireEvent.click(within(dialog).getByRole("button", { name: "Kirim pesanan" }));
    await waitFor(() => expect(calls.some((c) => c.url.endsWith("/submit"))).toBe(true));
    const form = calls.find((c) => c.url.endsWith("/submit"))?.init?.body as FormData;
    expect(form.get("payment_mode")).toBe("transfer");
    expect(form.getAll("file")).toEqual([]);
  });

  it("setelah submit500 merekonsiliasi hash bukti tersimpan dan retry tanpa file duplikat", async () => {
    const calls = fetchPesanan({ submitProofPersistedFailure: true });
    vi.stubGlobal("crypto", { subtle: { digest: vi.fn(async () => new Uint8Array(32).fill(1).buffer) } });
    render(<RouterProvider router={buatRouter("/pesanan/o1")} />);
    fireEvent.click(await screen.findByRole("button", { name: "Kirim pesanan" }));
    const dialog = await screen.findByRole("dialog");
    const file = new File(["a"], "retry.png", { type: "image/png" });
    Object.defineProperty(file, "arrayBuffer", { value: async () => new Uint8Array([1]).buffer });
    fireEvent.change(await within(dialog).findByLabelText(/Bukti transfer \(JPG/), { target: { files: [file] } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Kirim pesanan" }));
    await within(dialog).findByText("retry.png");
    await waitFor(() => expect(within(dialog).queryByText(/Berkas baru:/)).toBeNull());
    expect(within(dialog).getByText("Penjadwal belum tersedia.")).toBeDefined();
    fireEvent.click(within(dialog).getByRole("button", { name: "Kirim pesanan" }));
    await waitFor(() => expect(calls.filter((c) => c.url.endsWith("/submit"))).toHaveLength(2));
    const forms = calls.filter((c) => c.url.endsWith("/submit")).map((c) => c.init?.body as FormData);
    expect(forms[0].getAll("file")).toHaveLength(1);
    expect(forms[1].getAll("file")).toHaveLength(0);
  });

  it("gagal membaca bukti menahan submit dan menyediakan pemuatan ulang", async () => {
    const calls = fetchPesanan({ proofsUnavailable: true });
    render(<RouterProvider router={buatRouter("/pesanan/o1")} />);
    fireEvent.click(await screen.findByRole("button", { name: "Kirim pesanan" }));
    const dialog = await screen.findByRole("dialog");
    await within(dialog).findByRole("button", { name: "Muat ulang bukti" });
    expect((within(dialog).getByRole("button", { name: "Kirim pesanan" }) as HTMLButtonElement).disabled).toBe(true);
    expect(calls.some((c) => c.url.endsWith("/submit"))).toBe(false);
  });
});
