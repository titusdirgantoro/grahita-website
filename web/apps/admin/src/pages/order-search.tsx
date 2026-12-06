import { useEffect, useRef, type FormEvent } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Icon } from "@grahita/ui";
import styles from "./order-detail.module.css";

/** Header shortcut to the existing order-search route; no additional data source. */
export function OrderSearch() {
  const navigate = useNavigate();
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    function focusSearch(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        input.current?.focus();
      }
    }
    document.addEventListener("keydown", focusSearch);
    return () => document.removeEventListener("keydown", focusSearch);
  }, []);
  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cari = input.current?.value.trim();
    if (cari) void navigate({ to: "/pesanan", search: { cari } });
  }
  return <form role="search" aria-label="Pencarian pesanan" className={styles.quickSearch} onSubmit={search}>
    <button type="submit" aria-label="Cari pesanan"><Icon name="magnifying-glass" /></button>
    <input ref={input} type="search" aria-label="Cari pesanan dari header" placeholder="Cari nomor, cabang, atau serial…" />
    <kbd aria-hidden="true">Ctrl K</kbd>
  </form>;
}
