import { useState, type FormEvent } from "react";
import { Link } from "@tanstack/react-router";

import { api } from "@grahita/api-client";
import {
  Button, Card, CardHead, EmptyState, Field, Input, Modal, Notice, PageHead,
  ResultFiles, ResultPagination, ResultRows, SkeletonList, useToast,
  type ResultFile, type ResultGroup,
} from "@grahita/ui";

import { useSesi } from "../session";
import { useApi } from "../useApi";
import styles from "./admin-pages.module.css";

const pageSize = 25;
const pdfLimit = 100 * 1024 * 1024;

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Permintaan gagal. Coba lagi.";
}

export function HasilAdminPage({ initialId }: { initialId?: string }) {
  const { peran } = useSesi();
  const [page, setPage] = useState(0);
  const [active, setActive] = useState<ResultGroup | null>(null);
  const list = useApi<ResultGroup[]>(initialId
    ? `/results?id=${encodeURIComponent(initialId)}`
    : `/results?limit=${pageSize + 1}&offset=${page * pageSize}`);
  const groups = list.data ?? [];

  return (
    <>
      <PageHead title="Upload Hasil" />
      <div className={styles.stack}>
        {peran === "superadmin" ? <ImportResults onSuccess={list.muatUlang} /> : null}
        <Card>
          <CardHead title={initialId ? "Hasil pesanan" : "Daftar hasil"}
            tools={initialId ? <Link to="/hasil" search={{ id: undefined }}>Lihat semua hasil</Link> : undefined} />
          {list.memuat ? <SkeletonList rows={4} /> : list.galat ? (
            <Notice tone="danger">{list.galat} <Button onClick={list.muatUlang}>Muat ulang</Button></Notice>
          ) : !groups.length ? (
            <EmptyState icon="file-text">{initialId ? "Hasil ini tidak tersedia." : "Belum ada hasil yang diunggah."}</EmptyState>
          ) : (
            <ResultRows groups={groups.slice(0, pageSize)} showBranch actions={(group) =>
              group.status_pesanan === "done" || group.jumlah_pdf > 0
                ? <Button onClick={() => setActive(group)}>PDF hasil resmi</Button>
                : null} />
          )}
          {!initialId && (page > 0 || groups.length > pageSize) ? (
            <ResultPagination page={page} onChange={setPage} hasNext={groups.length > pageSize} busy={list.memuat} />
          ) : null}
        </Card>
      </div>
      {active ? <DeliveryModal group={active} onClose={() => setActive(null)} onChange={list.muatUlang} /> : null}
    </>
  );
}

function ImportResults({ onSuccess }: { onSuccess: () => void }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; tone: "success" | "danger" } | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const body = new FormData(form);
    const file = body.get("file");
    if (!(file instanceof File) || file.size === 0 || !file.name.toLowerCase().endsWith(".xlsx")) {
      setMessage({ tone: "danger", text: "Pilih file Excel berformat .xlsx." });
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      const result = await api.postForm<{ baris: number; kelompok: number; kategori: string; tenggat: string }>("/admin/results/import", body);
      setMessage({ tone: "success", text: `${result.baris} baris ${result.kategori} tersimpan dalam ${result.kelompok} kelompok. Tenggat ${result.tenggat}.` });
      form.reset();
      onSuccess();
    } catch (error) {
      setMessage({ tone: "danger", text: errorMessage(error) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHead title="Impor Excel" />
      <form className={`${styles.stack} ${styles.touchForm}`} onSubmit={(event) => void submit(event)}>
        <div className={styles.grid2}>
          <Field label="File hasil (.xlsx)" htmlFor="hasil-excel" hint="Gunakan satu sheet dengan Klasikal atau Individual di sel A1.">
            <Input required type="file" id="hasil-excel" name="file" accept=".xlsx" disabled={busy} />
          </Field>
          <Field label="Tenggat kustom (hari)" htmlFor="hasil-hari" hint="Kosong berarti satu bulan kalender.">
            <Input type="number" id="hasil-hari" name="hari" min={1} step={1} disabled={busy} />
          </Field>
        </div>
        {message ? <Notice tone={message.tone}>{message.text}</Notice> : null}
        <div><Button type="submit" variant="primary" icon="upload-simple" disabled={busy}>{busy ? "Memproses Excel…" : "Unggah Excel"}</Button></div>
      </form>
    </Card>
  );
}

function DeliveryModal({ group, onClose, onChange }: { group: ResultGroup; onClose: () => void; onChange: () => void }) {
  const { tampilkan } = useToast();
  const files = useApi<ResultFile[]>(`/results/${group.id}/files`);
  const [pending, setPending] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [pickerVersion, setPickerVersion] = useState(0);
  const [status, setStatus] = useState(group.status_email ?? "");
  const editable = group.status_pesanan === "done" && (status === "" || status === "failed");
  const count = files.data?.length ?? group.jumlah_pdf;

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (pending.length === 0 || pending.length + count > 6) {
      setError("Unggah satu hingga enam PDF per baris hasil.");
      return;
    }
    if (pending.some((file) => !file.name.toLowerCase().endsWith(".pdf") || file.size === 0 || file.size > pdfLimit)) {
      setError("Setiap file harus berupa PDF dengan ukuran maksimal 100 MB.");
      return;
    }
    setBusy(true);
    try {
      for (const file of pending) {
        const form = new FormData();
        form.set("file", file);
        await api.postForm(`/admin/results/${group.id}/files`, form);
        setPending((remaining) => remaining.filter((item) => item !== file));
      }
      setPickerVersion((key) => key + 1);
      tampilkan("PDF hasil tersimpan.");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
      files.muatUlang();
      onChange();
    }
  }

  async function send() {
    setBusy(true);
    setError("");
    try {
      const next = await api.post<{ status: string }>(`/admin/results/${group.id}/send`);
      setStatus(next.status);
      tampilkan("Email hasil masuk antrean.");
      onChange();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function refreshStatus() {
    setBusy(true);
    setError("");
    try {
      const current = await api.get<ResultGroup[]>(`/results?id=${encodeURIComponent(group.id)}`);
      setStatus(current[0]?.status_email ?? "");
      onChange();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open title="PDF hasil resmi" onClose={() => { if (!busy) onClose(); }} footer={
      <Button className={styles.touchButton} onClick={onClose} disabled={busy}>Tutup</Button>
    }>
      <div className={styles.stack}>
        <p><strong>{group.nama}</strong> · {group.produk} · {group.cabang}</p>
        {group.order_id ? <Link to="/pesanan/$id" params={{ id: group.order_id }}>Buka pesanan</Link> : null}
        <ResultFiles files={files.data ?? []} loading={files.memuat} error={files.galat} onRetry={files.muatUlang}
          download={(id) => api.get(`/result-files/${id}/download`)} />
        {error ? <Notice tone="danger">{error}</Notice> : null}
        {status === "queued" || status === "sending" ? (
          <div className={styles.stack}>
            <Notice tone="info">Email sedang diproses.</Notice>
            <div><Button className={styles.touchButton} onClick={() => void refreshStatus()} disabled={busy}>Muat ulang status email</Button></div>
          </div>
        ) : null}
        {status === "sent" ? <Notice tone="success">Email terkirim.</Notice> : null}
        {status === "failed" ? <Notice tone="warning">Email gagal dikirim. Anda bisa mengirimnya ulang.</Notice> : null}
        {editable && count < 6 ? (
          <form className={`${styles.stack} ${styles.touchForm}`} onSubmit={(event) => void upload(event)}>
            <Field label="Tambahkan PDF" htmlFor="hasil-pdf" hint={`Maksimal ${6 - count} file lagi, masing-masing 100 MB.`}>
              <Input key={pickerVersion} type="file" id="hasil-pdf" multiple accept=".pdf,application/pdf" disabled={busy}
                onChange={(event) => setPending(Array.from(event.target.files ?? []))} />
            </Field>
            <div><Button type="submit" icon="upload-simple" disabled={busy || files.memuat || !pending.length}>
              {busy ? "Memproses…" : `Unggah PDF${pending.length ? ` (${pending.length})` : ""}`}
            </Button></div>
          </form>
        ) : null}
        {editable ? <div><Button className={styles.touchButton} variant="primary" disabled={busy || files.memuat || !count || pending.length > 0} onClick={() => void send()}>
          {status === "failed" ? "Kirim ulang email" : "Kirim hasil"}
        </Button></div> : null}
      </div>
    </Modal>
  );
}
