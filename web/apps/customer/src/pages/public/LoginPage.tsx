import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type CSSProperties } from "react";
import { useNavigate } from "@tanstack/react-router";
import { ApiClientError } from "@grahita/api-client";
import { useSesi } from "../../session";
import { usePublicPage } from "./use-public-page";
import css from "./login.css?raw";

/** Supplied login design connected to the existing host-only branch session. */
export function HalamanMasuk({ terdaftar = false, hasil }: { terdaftar?: boolean; hasil?: string } = {}) {
  usePublicPage("login");
  const { masuk } = useSesi();
  const navigate = useNavigate();
  const [showPassword, setShowPassword] = useState(false);
  const [caps, setCaps] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pending = useRef(false);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  function checkCaps(event: KeyboardEvent<HTMLInputElement>) { setCaps(event.getModifierState("CapsLock")); }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const email = String(data.get("email") ?? "").trim();
    const password = String(data.get("password") ?? "");
    setError("");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setError("Masukkan alamat email yang valid.");
      form.querySelector<HTMLInputElement>("#email")?.focus(); return;
    }
    if (!password) {
      setError("Password wajib diisi.");
      form.querySelector<HTMLInputElement>("#password")?.focus(); return;
    }
    pending.current = true; setBusy(true);
    window.dispatchEvent(new CustomEvent("grahita:login"));
    try {
      await masuk(email, password);
      if (mounted.current) {
        if (hasil) await navigate({ to: "/pesanan", search: { tab: "hasil", hasil } });
        else await navigate({ to: "/" });
      }
    } catch (err) {
      if (mounted.current) setError(err instanceof ApiClientError ? err.message : "Terjadi kesalahan tak terduga.");
    } finally {
      pending.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  return <><style>{css}</style>

  <canvas id="scene" aria-hidden="true"></canvas>
  <main className="layout">
    <a className="brand" href="/" style={{"textDecoration": "none"} as CSSProperties}><img src="/branch-design/logo-grahita.png" alt="Grahita Indonesia" /><span className="tag">Portal Cabang</span></a>
    <section className="auth"><div className="card">
        <h2>Masuk ke portal cabang</h2>
        <p className="sub">Pesan produk Grahita dan pantau invoice cabang Anda.</p>
        <form id="loginForm" noValidate onSubmit={submit}>
          <div className="field">
            <label htmlFor="email">Email cabang</label>
            <div className="control">
              <svg className="lead" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 9.5 12 4l9 5.5"></path><path d="M5 10v9h14v-9"></path><path d="M10 19v-5h4v5"></path></svg>
              <input id="email" name="email" type="email" autoComplete="username" placeholder="cabang@grahita.org" required />
            </div>
          </div>
          <div className="field">
            <label htmlFor="password">Password</label>
            <div className="control">
              <svg className="lead" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="4" y="11" width="16" height="10" rx="2"></rect><path d="M8 11V7a4 4 0 0 1 8 0v4"></path></svg>
              <input id="password" name="password" type={showPassword ? "text" : "password"} onKeyUp={checkCaps} onKeyDown={checkCaps} onBlur={() => setCaps(false)} onInput={() => window.dispatchEvent(new CustomEvent("grahita:key"))} autoComplete="current-password" placeholder="Masukkan password" required />
              <button className="toggle" type="button" id="togglePw" aria-label={showPassword ? "Sembunyikan password" : "Tampilkan password"} aria-pressed={showPassword} onClick={() => { setShowPassword(!showPassword); document.getElementById("password")?.focus(); }}>
                <svg id="eyeOpen" style={{display:showPassword ? "none" : undefined}} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"></path><circle cx="12" cy="12" r="3"></circle></svg>
                <svg id="eyeOff" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{display:showPassword ? undefined : "none"}}><path d="M17.94 17.94A10.4 10.4 0 0 1 12 19C5.5 19 2 12 2 12a18.5 18.5 0 0 1 5.06-5.94M9.9 4.24A9.1 9.1 0 0 1 12 4c6.5 0 10 7 10 7a18.6 18.6 0 0 1-2.16 3.19M14.12 14.12a3 3 0 1 1-4.24-4.24"></path><path d="m1 1 22 22"></path></svg>
              </button>
            </div>
            <div className={caps ? "caps show" : "caps"} id="capsWarn">Caps Lock aktif</div>
          </div>
          <div className="row"><a className="link" href="/lupa">Lupa password</a></div>
          <button className={busy ? "btn loading" : "btn"} type="submit" id="submitBtn" disabled={busy} aria-busy={busy} aria-label={busy ? "Memproses…" : "Masuk"}>
            <span className="label">Masuk</span>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14"></path><path d="m13 6 6 6-6 6"></path></svg>
            <span className="spinner" aria-hidden="true"></span>
          </button>
          <div className="divider">cabang baru?</div>

          <a className="btn-token" href="/daftar"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="8" cy="15" r="4"></circle><path d="m10.85 12.15 8.65-8.65"></path><path d="m17 6 2.5 2.5"></path><path d="m14.5 8.5 2 2"></path></svg>Daftar dengan token</a>
          <div className={error ? "status error" : "status"} id="status" role="status" aria-live="polite">{error || (terdaftar ? "Akun cabang berhasil dibuat. Masuk dengan email cabang dan kata sandi yang baru saja Anda isi." : "")}</div>
        </form>
        <p className="foot"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"></circle><path d="M12 16v-4"></path><path d="M12 8h.01"></path></svg>Portal cabang Grahita Indonesia. Hubungi admin Pusat bila tidak bisa masuk.</p>
      </div><p className="hint">Gerakkan kursor untuk <b>menangkap produk</b> dengan keranjang.</p></section>
  </main>

  </>;
}
