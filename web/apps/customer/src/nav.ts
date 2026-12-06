import type { NavItem } from "@grahita/ui";

/**
 * Menu Customer Portal (SystemDesign.md §7.1), berbasis nav customer_v2.html:
 * Menu lengkap tampil di sidebar dan panel Lainnya di ponsel. Navigasi bawah
 * menyediakan pintasan Beranda, Katalog, dan Pesanan.
 *
 * Deposit tersedia bagi cabang yang memakai Deposit untuk pesanan atau Tempo.
 */
export const NAV_CUSTOMER: NavItem[] = [
  { to: "/", label: "Beranda", icon: "squares-four", bottomLabel: "Beranda" },
  { to: "/katalog", label: "Katalog", icon: "tag", bottomLabel: "Katalog" },
  { to: "/pesanan", label: "Pesanan", icon: "receipt", bottomLabel: "Pesanan" },
  { to: "/deposit", label: "Deposit", icon: "wallet" },
  { to: "/tagihan", label: "Tagihan", icon: "file-text" },
  { to: "/reporting", label: "Reporting", icon: "chart-line" },
  { to: "/tutorial", label: "Tutorial", icon: "question" },
  { to: "/profil", label: "Profil", icon: "user-circle", sidebar: false },
];

/** Tagihan historis tetap terjangkau setelah izin pesanan Tempo dicabut. */
export function navCabang(isCNC: boolean, isTempo = false, hasTempoHistory = false): NavItem[] {
  const showTagihan = isTempo || hasTempoHistory;
  return NAV_CUSTOMER.filter((item) => (item.to !== "/deposit" || isCNC || showTagihan) && (item.to !== "/tagihan" || showTagihan));
}
