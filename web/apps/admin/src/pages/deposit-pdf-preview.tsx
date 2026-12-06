import { useEffect, useRef, useState } from "react";

import { Button, Notice } from "@grahita/ui";
import { getDocument, GlobalWorkerOptions, type PDFDocumentProxy, type RenderTask } from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

import styles from "./admin-pages.module.css";

GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export default function PratinjauPdfDeposit({ file }: { file: Blob }) {
  const kanvas = useRef<HTMLCanvasElement>(null);
  const [dokumen, setDokumen] = useState<PDFDocumentProxy | null>(null);
  const [nomor, setNomor] = useState(1);
  const [tampil, setTampil] = useState(0);
  const [galat, setGalat] = useState(false);

  useEffect(() => {
    let aktif = true;
    let tugas: ReturnType<typeof getDocument> | undefined;
    async function muat() {
      try {
        const data = await file.arrayBuffer();
        if (!aktif) return;
        tugas = getDocument({ data, useWasm: false, disableFontFace: true, useSystemFonts: true });
        const pdf = await tugas.promise;
        if (aktif) setDokumen(pdf);
      } catch {
        if (aktif) setGalat(true);
      }
    }
    void muat();
    return () => {
      aktif = false;
      void tugas?.destroy().catch(() => undefined);
    };
  }, [file]);

  useEffect(() => {
    if (!dokumen) return;
    let aktif = true;
    let tugas: RenderTask | undefined;
    async function gambar(pdf: PDFDocumentProxy) {
      try {
        const halaman = await pdf.getPage(nomor);
        const canvas = kanvas.current;
        if (!aktif || !canvas) return;
        const asli = halaman.getViewport({ scale: 1 });
        const viewport = halaman.getViewport({ scale: 1500 / Math.max(asli.width, asli.height) });
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        tugas = halaman.render({ canvas, viewport });
        await tugas.promise;
        if (aktif) setTampil(nomor);
      } catch {
        if (aktif) setGalat(true);
      }
    }
    void gambar(dokumen);
    return () => {
      aktif = false;
      tugas?.cancel();
    };
  }, [dokumen, nomor]);

  if (galat) return <Notice tone="danger">Halaman PDF tidak dapat ditampilkan.</Notice>;

  return (
    <>
      {dokumen && dokumen.numPages > 1 ? (
        <div className={styles.depositPdfControls}>
          <Button variant="secondary" disabled={nomor === 1} onClick={() => setNomor(nomor - 1)}>Sebelumnya</Button>
          <span aria-live="polite">Halaman {nomor} dari {dokumen.numPages}</span>
          <Button variant="secondary" disabled={nomor === dokumen.numPages} onClick={() => setNomor(nomor + 1)}>Berikutnya</Button>
        </div>
      ) : null}
      {tampil !== nomor ? <p role="status">Memuat halaman PDF…</p> : null}
      <div className={styles.depositPdfPreview}>
        <canvas ref={kanvas} role="img" aria-label={`Halaman ${nomor} bukti transfer`} hidden={tampil !== nomor} />
      </div>
    </>
  );
}
