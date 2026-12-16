import { useEffect, useState, type FormEvent } from "react";

import { api } from "@grahita/api-client";
import { Button, Card, CardHead, Field, Notice, Select, SkeletonList, useToast } from "@grahita/ui";

import { useApi } from "../useApi";
import type { AdminUser } from "./pengguna";
import styles from "./admin-pages.module.css";

const groups = [
  ["hasil", "Menerima Email Kirim Hasil"],
  ["invoice", "Menerima Email Invoice"],
  ["surat_jalan", "Menerima Email Surat Jalan"],
  ["tagihan_tempo", "Menerima Email Surat Tagihan Tempo"],
] as const;
type Recipients = Record<(typeof groups)[number][0], string[]>;

export function EmailRecipients() {
  const { tampilkan } = useToast();
  const accounts = useApi<AdminUser[]>("/admin/users/admin");
  const saved = useApi<Recipients>("/admin/settings/email-recipients");
  const [form, setForm] = useState<Recipients | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (saved.data) setForm(saved.data);
  }, [saved.data]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!form) return;
    setBusy(true);
    setError("");
    try {
      setForm(await api.put<Recipients>("/admin/settings/email-recipients", form));
      saved.muatUlang();
      tampilkan("Penerima email disimpan.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Penerima email belum tersimpan.");
    } finally {
      setBusy(false);
    }
  }

  const daftar = (accounts.data ?? []).filter((row) => row.is_active);
  const loadError = accounts.galat || saved.galat;
  const changed = form && saved.data && groups.some(([key]) =>
    form[key].length !== saved.data?.[key].length || form[key].some((id) => !saved.data?.[key].includes(id)));

  return (
    <Card>
      <CardHead title="Penerima email" />
      {accounts.memuat || saved.memuat ? <SkeletonList rows={4} /> : loadError ? (
        <Notice tone="danger">{loadError} <Button onClick={() => { accounts.muatUlang(); saved.muatUlang(); }}>Muat ulang penerima</Button></Notice>
      ) : form ? (
        <form className={`${styles.stack} ${styles.touchForm}`} onSubmit={(event) => void submit(event)}>
          {groups.map(([key, title]) => {
            const selected = form[key];
            const choices = daftar.filter((row) => !selected.includes(row.id));
            return (
              <div className={styles.stack} key={key}>
                <Field label={title} htmlFor={`recipient-${key}`}>
                  <Select id={`recipient-${key}`} value="" disabled={busy || choices.length === 0} onChange={(event) => {
                    const id = event.target.value;
                    if (id) setForm({ ...form, [key]: [...selected, id] });
                  }}>
                    <option value="">{choices.length ? "Pilih admin" : "Tidak ada pilihan lain"}</option>
                    {choices.map((row) => <option key={row.id} value={row.id}>{row.nama} · {row.email}</option>)}
                  </Select>
                </Field>
                {selected.length ? <ul className={styles.recipientTags}>
                  {selected.map((id) => {
                    const name = daftar.find((row) => row.id === id)?.nama ?? id;
                    return <li key={id}><Button icon="x" aria-label={`Hapus ${name} dari ${title}`} disabled={busy}
                      onClick={() => setForm({ ...form, [key]: selected.filter((item) => item !== id) })}>{name}</Button></li>;
                  })}
                </ul> : <p className="muted small">Belum ada penerima admin.</p>}
              </div>
            );
          })}
          {error ? <Notice tone="danger">{error}</Notice> : null}
          <div><Button variant="primary" type="submit" disabled={busy || !changed}>{busy ? "Menyimpan…" : "Simpan penerima email"}</Button></div>
        </form>
      ) : null}
    </Card>
  );
}
