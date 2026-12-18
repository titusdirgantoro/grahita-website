import { ReportingPage } from "./pages/reporting";
import { useEffect, useMemo } from "react";
import {
  Link,
  Outlet,
  createRootRoute,
  createRoute,
  createRouter,
  redirect,
  useNavigate,
  useRouterState,
} from "@tanstack/react-router";

import { CustomerShell, Notice, RestorePush, SkeletonList, type ShellLinkProps } from "@grahita/ui";
import { api } from "@grahita/api-client";

import { SessionProvider, useSesi } from "./session";
import { LandingPage } from "./pages/public/LandingPage";
import { useBranchTheme } from "./branch-theme";
import { navCabang } from "./nav";
import { useApi } from "./useApi";
import { HalamanDaftar, HalamanLupa, HalamanMasuk } from "./pages/auth";
import { KatalogPage, ProfilPage } from "./pages/shell-pages";
import { BerandaPage } from "./pages/beranda";
import { TutorialPage } from "./pages/tutorial";
import { DepositPage } from "./pages/deposit";
import { TagihanPage } from "./pages/tagihan";
import {
  PesananDetailPage,
  PesananEditorPage,
  PesananPage,
} from "./pages/pesanan";
import { GayaPage } from "./pages/gaya";

/** RouterLink menyambungkan shell (yang lepas router) ke <Link> TanStack. */
function RouterLink({ to, className, active, children, title }: ShellLinkProps) {
  return (
    <Link to={to} className={className} title={title} aria-current={active ? "page" : undefined}>
      {children}
    </Link>
  );
}

/**
 * ShellLayout menjaga rute ber-shell: selama sesi dimuat tampilkan skeleton,
 * bila belum masuk alihkan ke /masuk (guard rute; API tetap penentu akhir).
 */
function ShellLayout() {
  const { status, pengguna, galatKeluar } = useSesi();
  useEffect(() => {
    if (galatKeluar) document.querySelector<HTMLElement>("[data-logout-error]")?.focus();
  }, [galatKeluar]);
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const search = useRouterState({ select: (s) => s.location.searchStr });
  const matchedPathname = useRouterState({ select: (s) => s.matches.at(-1)?.pathname ?? "/" });
  useBranchTheme(!!pengguna);
  // Hak membuat pesanan dan akses ke tagihan lama dibaca terpisah dari server.
  const { data: cabang } = useApi<{ is_cnc: boolean; is_tempo: boolean; has_tempo_history?: boolean }>("/me/branch", !!pengguna);
  const nav = useMemo(() => navCabang(cabang?.is_cnc === true, cabang?.is_tempo === true, cabang?.has_tempo_history === true), [cabang]);

  useEffect(() => {
    if (status === "belum" && matchedPathname !== "/") {
      const hasil = matchedPathname === "/pesanan" ? new URLSearchParams(search).get("hasil") ?? undefined : undefined;
      void navigate({ to: "/masuk", search: { hasil }, replace: true });
    }
  }, [status, navigate, matchedPathname, search]);

  if (status === "memuat") {
    return (
      <div style={{ padding: 32 }}>
        <SkeletonList rows={4} />
      </div>
    );
  }
  if (!pengguna) return matchedPathname === "/" ? <LandingPage /> : null;

  return (
    <CustomerShell
      nav={nav}
      active={pathname}
      account={{ nama: pengguna.nama, email: pengguna.email }}
      Link={RouterLink}
    >
      <RestorePush api={api} userId={pengguna.id} />
      {galatKeluar ? <Notice tone="danger" data-logout-error tabIndex={-1}>{galatKeluar}</Notice> : null}
      <Outlet />
    </CustomerShell>
  );
}

const rootRoute = createRootRoute({
  component: () => (
    <SessionProvider>
      <Outlet />
    </SessionProvider>
  ),
});

/**
 * /masuk menerima `?daftar=sukses` dari akhir alur pendaftaran (F1-07b) supaya
 * halaman masuk bisa menampilkan pesan sukses tanpa menyimpan apa pun di klien.
 */
const masRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/masuk",
  validateSearch: (search: Record<string, unknown>): { daftar?: string; hasil?: string } => ({
    daftar: search.daftar === "sukses" ? "sukses" : undefined,
    hasil: typeof search.hasil === "string" ? search.hasil : undefined,
  }),
  component: function HalamanMasukRoute() {
    const { daftar, hasil } = masRoute.useSearch();
    return <HalamanMasuk terdaftar={daftar === "sukses"} hasil={hasil} />;
  },
});
const daftarRoute = createRoute({ getParentRoute: () => rootRoute, path: "/daftar", component: HalamanDaftar });
/**
 * /lupa melayani dua keadaan: minta tautan (tanpa query) dan membuat kata sandi
 * baru dari tautan email (`?token=…`). Token dibaca dari search param router
 * supaya rute ini tetap dapat diuji tanpa menyentuh window.location.
 */
const lupaRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/lupa",
  validateSearch: (search: Record<string, unknown>): { token?: string } => ({
    token: typeof search.token === "string" ? search.token : undefined,
  }),
  component: function HalamanLupaRoute() {
    const { token } = lupaRoute.useSearch();
    return <HalamanLupa token={token} />;
  },
});
const gayaRoute = createRoute({ getParentRoute: () => rootRoute, path: "/gaya", component: GayaPage });

const shellRoute = createRoute({ getParentRoute: () => rootRoute, id: "shell", component: ShellLayout });
const berandaRoute = createRoute({ getParentRoute: () => shellRoute, path: "/", component: BerandaPage });
const katalogRoute = createRoute({ getParentRoute: () => shellRoute, path: "/katalog", component: KatalogPage });
/**
 * Rute pesanan (F1-11): daftar, editor baru/ubah, dan detail.
 *
 * Filter status disimpan di URL search param `/pesanan?status=draft` supaya
 * dapat di-bookmark (SystemDesign.md §7.2). Detail memakai `/pesanan/{id}`
 * persis peta layar SystemDesign.md §7.1; draft hanya bisa diubah lewat
 * `/pesanan/{id}/ubah` dan API menolak bila statusnya bukan draft lagi.
 */
const pesananRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: "/pesanan",
  validateSearch: (search: Record<string, unknown>): { status?: string; tab?: "invoice" | "hasil"; hasil?: string; dari?: string; sampai?: string } => ({
    status: typeof search.status === "string" ? search.status : undefined,
    tab: search.tab === "invoice" || search.tab === "hasil" ? search.tab : undefined,
    hasil: typeof search.hasil === "string" ? search.hasil : undefined,
    ...periodeInvoice(search),
  }),
  component: function PesananRoute() {
    return <PesananPage {...pesananRoute.useSearch()} />;
  },
});
const pesananBaruRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: "/pesanan/baru",
  component: PesananEditorPage,
});
const pesananUbahRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: "/pesanan/$id/ubah",
  component: function PesananUbahRoute() {
    const { id } = pesananUbahRoute.useParams();
    return <PesananEditorPage id={id} />;
  },
});
const pesananDetailRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: "/pesanan/$id",
  component: function PesananDetailRoute() {
    const { id } = pesananDetailRoute.useParams();
    return <PesananDetailPage id={id} />;
  },
});
function periodeInvoice(search: Record<string, unknown>) {
  return {
    dari: typeof search.dari === "string" && search.dari !== "" ? search.dari : undefined,
    sampai: typeof search.sampai === "string" && search.sampai !== "" ? search.sampai : undefined,
  };
}

const invoiceRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: "/invoice",
  validateSearch: periodeInvoice,
  beforeLoad: ({ search }) => {
    throw redirect({ to: "/pesanan", search: { tab: "invoice", ...search }, replace: true });
  },
});
const depositRoute = createRoute({ getParentRoute: () => shellRoute, path: "/deposit", component: DepositPage });
const tagihanRoute = createRoute({ getParentRoute: () => shellRoute, path: "/tagihan", component: TagihanPage });
const reportingRoute = createRoute({ getParentRoute: () => shellRoute, path: "/reporting", component: ReportingPage });
const tutorialRoute = createRoute({ getParentRoute: () => shellRoute, path: "/tutorial", component: TutorialPage });
const profilRoute = createRoute({ getParentRoute: () => shellRoute, path: "/profil", component: ProfilPage });

const routeTree = rootRoute.addChildren([
  masRoute,
  daftarRoute,
  lupaRoute,
  gayaRoute,
  shellRoute.addChildren([
    berandaRoute,
    katalogRoute,
    pesananRoute,
    pesananBaruRoute,
    pesananUbahRoute,
    pesananDetailRoute,
    invoiceRoute,
    depositRoute,
    tagihanRoute,
    reportingRoute,
    tutorialRoute,
    profilRoute,
  ]),
]);

export { routeTree };

export const router = createRouter({ routeTree, defaultPreload: "intent" });

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
