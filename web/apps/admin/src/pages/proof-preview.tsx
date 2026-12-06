import { lazy, Suspense, useEffect, useState } from "react";
import { API_BASE } from "@grahita/api-client";
import { Button, Modal, Notice } from "@grahita/ui";

import styles from "./admin-pages.module.css";

const PratinjauPdfDeposit = lazy(() => import("./deposit-pdf-preview"));

export function PratinjauBukti({ path, title, caption, onClose }: { path: string; title: string; caption: string; onClose: () => void }) {
  const [preview, setPreview] = useState<{ url: string } | { pdf: Blob } | null>(null);
  const [galat, setGalat] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    let url = "";
    async function muat() {
      try {
        const response = await fetch(`${API_BASE}${path}`, {
          signal: controller.signal,
          credentials: "same-origin",
          cache: "no-store",
        });
        if (!response.ok) throw new Error("Bukti tidak dapat dimuat");
        const blob = await response.blob();
        if (controller.signal.aborted) return;
        if (blob.type === "application/pdf") {
          setPreview({ pdf: blob });
        } else {
          url = URL.createObjectURL(blob);
          setPreview({ url });
        }
      } catch {
        if (!controller.signal.aborted) setGalat(true);
      }
    }
    void muat();
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [path]);

  return (
    <Modal open title={title} onClose={onClose} wide footer={<Button onClick={onClose}>Tutup</Button>}>
      <p className="muted small">{caption}</p>
      {galat ? <Notice tone="danger">Bukti tidak dapat dimuat. Tutup dan buka kembali pratinjau untuk mencoba lagi.</Notice> : null}
      {!galat && !preview ? <p role="status">Memuat pratinjau bukti…</p> : null}
      {preview && "pdf" in preview ? (
        <Suspense fallback={<p role="status">Memuat pratinjau PDF…</p>}>
          <PratinjauPdfDeposit file={preview.pdf} />
        </Suspense>
      ) : preview ? (
        <img src={preview.url} alt="Bukti transfer" className={styles.depositImagePreview} onError={() => setGalat(true)} />
      ) : null}
    </Modal>
  );
}
