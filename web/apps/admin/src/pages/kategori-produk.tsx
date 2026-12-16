import { useState, type FormEvent } from "react";
import { Link } from "@tanstack/react-router";

import { api } from "@grahita/api-client";
import { Button, Card, CardHead, EmptyState, Field, Input, Notice, PageHead, SkeletonList, useToast, type ProductCategory } from "@grahita/ui";

import { useSesi } from "../session";
import { useApi } from "../useApi";
import styles from "./admin-pages.module.css";

export function ProductCategoriesPage() {
  const { peran } = useSesi();
  const { tampilkan } = useToast();
  const categories = useApi<ProductCategory[]>("/product-categories");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!name.trim()) return;
    setError("");
    setBusy(true);
    try {
      const row = await api.post<ProductCategory>("/admin/product-categories", { nama: name.trim() });
      setName("");
      categories.muatUlang();
      tampilkan(`Kategori ${row.nama} ditambahkan.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Kategori belum tersimpan.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHead title="Kategori produk" />
      <div className={styles.stack}>
        {peran === "superadmin" ? (
          <Card>
            <CardHead title="Tambah kategori" />
            <form className={`${styles.stack} ${styles.touchForm}`} onSubmit={(event) => void create(event)}>
              <Field htmlFor="kategori-nama" label="Nama kategori">
                <Input id="kategori-nama" value={name} onChange={(event) => setName(event.target.value)} required maxLength={100} disabled={busy} />
              </Field>
              {error ? <Notice tone="danger">{error}</Notice> : null}
              <div><Button type="submit" variant="primary" icon="plus" disabled={busy || !name.trim()}>{busy ? "Menyimpan…" : "Tambah kategori"}</Button></div>
            </form>
          </Card>
        ) : null}
        <Card>
          <CardHead title="Daftar kategori" />
          {categories.memuat ? <SkeletonList rows={3} /> : categories.galat ? (
            <Notice tone="danger">{categories.galat} <Button onClick={categories.muatUlang}>Muat ulang</Button></Notice>
          ) : !categories.data?.length ? (
            <EmptyState icon="folders">Belum ada kategori produk.</EmptyState>
          ) : (
            <ul className={styles.categoryList}>
              {categories.data.map((category) => <li key={category.id}>
                <strong>{category.nama}</strong>
                <Link to="/katalog" search={{ category_id: category.id }} aria-label={`Lihat produk kategori ${category.nama}`}>Lihat produk</Link>
              </li>)}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}
