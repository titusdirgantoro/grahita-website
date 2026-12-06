import { useState, type ReactNode } from "react";

import { cn } from "../cn";
import { Icon } from "../icon";
import { Avatar, AvatarLink } from "../components/Avatar";
import { Brand } from "../components/Brand";
import { Modal } from "../components/Modal";
import { DefaultShellLink, isActive, type NavItem, type ShellLink } from "./nav";
import styles from "./CustomerShell.module.css";
import { useContentEntrance } from "./useContentEntrance";

export interface CustomerShellAccount {
  nama: string;
  email: string;
}

export interface CustomerShellProps {
  /** Item menu customer (Beranda…Tutorial, Profil). */
  nav: readonly NavItem[];
  /** Rute aktif saat ini, mis. hasil useRouterState().location.pathname. */
  active: string;
  account: CustomerShellAccount;
  /** Komponen tautan; aplikasi meneruskan <Link> TanStack Router. */
  Link?: ShellLink;
  children: ReactNode;
  /** Rute profil (dipakai kartu akun & avatar mobile). */
  profileTo?: string;
}

/**
 * CustomerShell memetakan tata letak customer_v2.html:
 *  - desktop : sidebar 240px (brand + menu + kartu akun), panel ber-brand-50
 *  - < 900px : topbar sticky + bottom-nav (item ber-`bottomLabel`, kolom
 *              sama lebar); sidebar disembunyikan CSS
 * Keduanya selalu dirender; media query di CSS yang memilih tampilannya.
 */
export function CustomerShell({
  nav,
  active,
  account,
  Link = DefaultShellLink,
  children,
  profileTo = "/profil",
}: CustomerShellProps) {
  const contentRef = useContentEntrance(active);
  const sideItems = nav.filter((n) => n.sidebar !== false);
  const bottomItems = nav.filter((n) => n.bottomLabel);
  const [menuPath, setMenuPath] = useState<string | null>(null);
  const menuOpen = menuPath === active;

  return (
    <div className={styles.shell}>
      <aside className={styles.side} aria-label="Navigasi">
        <div className={styles.sideBrand}>
          <Brand />
        </div>
        <p className={styles.navlabel}>Menu</p>
        <nav className={styles.nav}>
          {sideItems.map((item) => (
            <Link
              key={item.to}
              to={item.to}
              title={item.label}
              active={isActive(item.to, active)}
            >
              <span className={styles.ic}>
                <Icon name={item.icon} />
              </span>
              {item.label}
            </Link>
          ))}
        </nav>
        <a
          className={styles.account}
          href={profileTo}
          aria-current={isActive(profileTo, active) ? "page" : undefined}
        >
          <Avatar nama={account.nama} />
          <span className={styles.who}>
            <b>{account.nama}</b>
            <span>{account.email}</span>
          </span>
        </a>
      </aside>

      <main className={styles.panel}>
        <header className={styles.mtop}>
          <Brand label="" />
          <span className={styles.ttl}>{account.nama}</span>
          <AvatarLink small nama={account.nama} href={profileTo} label="Profil" />
        </header>
        <div ref={contentRef} className={styles.content} data-content-motion>{children}</div>
      </main>

      <nav className={cn(styles.bottom)} aria-label="Navigasi bawah">
        {bottomItems.map((item) => (
          <Link key={item.to} to={item.to} title={item.label} active={isActive(item.to, active)}>
            <Icon name={item.icon} />
            <span>{item.bottomLabel}</span>
          </Link>
        ))}
        <button type="button" className={styles.more} aria-haspopup="dialog" aria-expanded={menuOpen}
          onClick={() => setMenuPath(active)}>
          <Icon name="list" /><span>Lainnya</span>
        </button>
      </nav>
      {menuOpen ? <Modal open title="Menu Cabang" onClose={() => setMenuPath(null)}>
        <nav className={styles.moreLinks} aria-label="Semua menu Cabang"
          onClick={(event) => {
            if (event.target instanceof Element && event.target.closest("a")) setMenuPath(null);
          }}>
          {nav.map((item) => (
            <Link key={item.to} to={item.to} title={item.label} active={isActive(item.to, active)}>
              <Icon name={item.icon} />{item.label}
            </Link>
          ))}
        </nav>
      </Modal> : null}
    </div>
  );
}

export { styles as customerShellStyles };
