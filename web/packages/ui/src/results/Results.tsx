import { useId, useState, type ReactNode } from "react";

import { Button } from "../components/Button";
import { EmptyState } from "../components/EmptyState";
import { Notice } from "../components/Notice";
import { SkeletonList } from "../components/Skeleton";

import styles from "./Results.module.css";

export interface ResultGroup {
  id: string;
  product_id: string;
  produk: string;
  kategori: string;
  nama: string;
  qty: number;
  cabang?: string;
  status_pesanan: string;
  status_email?: string;
  order_id?: string;
  tenggat: string;
  lewat_tenggat: boolean;
  jumlah_pdf: number;
}

export interface ResultFile {
  id: string;
  nama: string;
  ukuran: number;
}

export interface ProductCategory {
  id: string;
  nama: string;
}

const orderLabels: Record<string, string> = {
  unordered: "Belum dipesan",
  draft: "Draft",
  submitted: "Menunggu verifikasi",
  approved_unpaid: "Disetujui, belum lunas",
  done: "Selesai",
};

const emailLabels: Record<string, string> = {
  queued: "Email dalam antrean",
  sending: "Email sedang dikirim",
  sent: "Email terkirim",
  failed: "Email gagal dikirim",
};

const tanggal = new Intl.DateTimeFormat("id-ID", {
  day: "numeric", month: "short", year: "numeric", timeZone: "UTC",
});

function tenggatLabel(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? value : tanggal.format(date);
}

export function ResultRows({ groups, showBranch, actions, selection }: {
  groups: ResultGroup[];
  showBranch?: boolean;
  actions?: (group: ResultGroup) => ReactNode;
  selection?: { selected: ReadonlySet<string>; toggle: (group: ResultGroup) => void; disabled?: (group: ResultGroup) => boolean };
}) {
  const prefix = useId();
  return (
    <ul className={styles.list}>
      {groups.map((group) => {
        const heading = <><strong>{group.nama}</strong><br />
          <span className={styles.detail}>
            {[showBranch ? group.cabang : "", group.kategori, group.produk, `${group.qty} pcs`].filter(Boolean).join(" · ")}
          </span>
        </>;
        return (
          <li className={styles.row} key={group.id}>
            <div>
              {selection ? (
                <label className={styles.checkbox} htmlFor={`${prefix}-${group.id}`}>
                  <input id={`${prefix}-${group.id}`} type="checkbox" checked={selection.selected.has(group.id)}
                    disabled={selection.disabled?.(group)} onChange={() => selection.toggle(group)} />
                  <span>{heading}</span>
                </label>
              ) : <p>{heading}</p>}
              <p className={styles.detail}>
                {orderLabels[group.status_pesanan] ?? group.status_pesanan} · Tenggat {tenggatLabel(group.tenggat)}
                {group.lewat_tenggat && group.status_pesanan === "unordered" ? " · Lewat tenggat" : ""}
                {group.status_email ? ` · ${emailLabels[group.status_email] ?? group.status_email}` : ""}
              </p>
            </div>
            {actions ? <div className={styles.tools}>{actions(group)}</div> : null}
          </li>
        );
      })}
    </ul>
  );
}

export function ResultPagination({ page, onChange, hasNext, busy }: {
  page: number; onChange: (page: number) => void; hasNext: boolean; busy: boolean;
}) {
  return (
    <div className={styles.pagination}>
      <span className={styles.detail}>Halaman {page + 1}</span>
      <Button disabled={busy || page === 0} onClick={() => onChange(page - 1)}>Sebelumnya</Button>
      <Button disabled={busy || !hasNext} onClick={() => onChange(page + 1)}>Berikutnya</Button>
    </div>
  );
}

export function ResultFiles({ files, loading, error, onRetry, download }: {
  files: ResultFile[];
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  download: (id: string) => Promise<{ url: string }>;
}) {
  const [busy, setBusy] = useState("");
  const [downloadError, setDownloadError] = useState("");

  async function open(id: string) {
    setDownloadError("");
    setBusy(id);
    try {
      const file = await download(id);
      window.location.assign(file.url);
    } catch (err) {
      setDownloadError(err instanceof Error ? err.message : "PDF belum bisa diunduh.");
    } finally {
      setBusy("");
    }
  }

  if (loading) return <SkeletonList rows={2} />;
  if (error) return <Notice tone="danger">{error}<div className={styles.tools}><Button onClick={onRetry}>Muat ulang PDF</Button></div></Notice>;
  if (!files.length) return <EmptyState icon="file-pdf">Belum ada PDF hasil resmi.</EmptyState>;

  return (
    <>
      {downloadError ? <Notice tone="danger">{downloadError}</Notice> : null}
      <ul className={styles.list}>
        {files.map((file) => (
          <li key={file.id} className={styles.row}>
            <p><strong>{file.nama}</strong><br /><span className={styles.detail}>{new Intl.NumberFormat("id-ID", { maximumFractionDigits: 1 }).format(file.ukuran / 1024 / 1024)} MB</span></p>
            <div className={styles.tools}>
              <Button icon="download-simple" aria-label={`Unduh ${file.nama}`} disabled={Boolean(busy)} onClick={() => void open(file.id)}>
                {busy === file.id ? "Membuka…" : "Unduh PDF"}
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}
