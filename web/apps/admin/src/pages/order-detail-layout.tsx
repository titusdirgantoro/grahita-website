import { useRef, type KeyboardEvent } from "react";
import type { PesananDetail } from "./pesanan";
import { formatWaktu } from "./pengguna";
import styles from "./order-detail.module.css";

const tabs = [
  ["rincian", "Rincian"],
  ["dokumen", "Dokumen"],
  ["riwayat", "Riwayat"],
  ["email", "Email"],
] as const;
export type OrderTab = (typeof tabs)[number][0];

export function OrderTabs({ value, onChange }: { value: OrderTab; onChange: (value: OrderTab) => void }) {
  const list = useRef<HTMLDivElement>(null);
  function move(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let next: number;
    if (event.key === "ArrowRight") next = (index + 1) % tabs.length;
    else if (event.key === "ArrowLeft") next = (index + tabs.length - 1) % tabs.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = tabs.length - 1;
    else return;
    event.preventDefault();
    onChange(tabs[next][0]);
    list.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
  }
  return (
    <div ref={list} role="tablist" aria-label="Detail pesanan" className={styles.tabs}>
      {tabs.map(([id, label], index) => (
        <button type="button" key={id} role="tab" id={"order-tab-" + id}
          aria-selected={value === id} aria-controls={"order-panel-" + id}
          tabIndex={value === id ? 0 : -1} onClick={() => onChange(id)} onKeyDown={(e) => move(e, index)}>
          {label}
        </button>
      ))}
    </div>
  );
}

/** Summarize real states only; AI matching is never treated as approval. */
export function dokumenPesananSiap(order: Pick<PesananDetail, "versi" | "dokumen">): boolean {
  return ["invoice_pdf", "surat_jalan_pdf", "surat_jalan_xlsx"].every((jenis) =>
    order.dokumen.some((doc) => doc.versi === order.versi && doc.jenis === jenis),
  );
}

export function OrderProgress({ order }: { order: PesananDetail }) {
  const submitted = order.status !== "draft";
  const approved = order.status === "done" || order.status === "approved_unpaid";
  const docsReady = dokumenPesananSiap(order);
  const review = order.verif_status === "perlu_review" && !approved;
  const steps = [
    { label: "Dikirim cabang", sub: order.submitted_at ? formatWaktu(order.submitted_at) : submitted ? "Pesanan diterima" : "Masih draft", state: submitted ? "done" : "current" },
    { label: order.is_tempo ? "Persetujuan Tempo" : "Verifikasi pembayaran", sub: approved ? "Disetujui admin" : review ? "Perlu ditinjau admin" : "Menunggu admin", state: approved ? "done" : submitted ? review ? "review" : "current" : "waiting" },
    { label: "Invoice & surat jalan", sub: docsReady ? "Dokumen tersedia" : approved ? "Menunggu dokumen" : "Setelah persetujuan", state: docsReady ? "done" : approved ? "current" : "waiting" },
    { label: "Selesai", sub: order.done_at ? formatWaktu(order.done_at) : order.status === "approved_unpaid" ? "Menunggu pelunasan" : order.status === "done" ? "Pesanan selesai" : "—", state: order.status === "done" ? "done" : order.status === "approved_unpaid" ? "current" : "waiting" },
  ];
  return <ol aria-label="Progres pesanan" className={styles.progress}>
    {steps.map((step, index) => <li key={step.label} data-state={step.state}>
      <span className={styles.stepMark} aria-hidden="true">{step.state === "done" ? "✓" : step.state === "review" ? "!" : index + 1}</span>
      <span><strong>{step.label}</strong><small>{step.sub}</small></span>
    </li>)}
  </ol>;
}
