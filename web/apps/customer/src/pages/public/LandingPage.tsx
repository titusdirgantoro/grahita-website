import type { CSSProperties } from "react";
import css from "./landing.css?raw";
import { usePublicPage } from "./use-public-page";

/** Supplied landing design, with local assets and production route links. */
export function LandingPage() {
 usePublicPage("landing");
 return <><style>{css}</style>
  <div className="glow" aria-hidden="true"></div>
  <canvas id="scene" aria-hidden="true"></canvas>
  <div className="progress" aria-hidden="true"><span></span></div>

  <header className="nav" id="nav">
    <div className="wrap">
      <a className="logo" href="#top" aria-label="Grahita Indonesia — ke atas"><img src="/branch-design/logo-grahita.png" alt="Grahita Indonesia" /></a>
      <nav aria-label="Navigasi utama">
        <a href="#pesan">Pesan produk</a>
        <a href="#invoice">Invoice</a>
        <a href="#cara">Cara mulai</a>
        <a href="#faq">FAQ</a>
      </nav>
      <div className="actions">
        <a className="btn btn-ghost btn-sm" href="/daftar">Daftar dengan token</a>
        <a className="btn btn-primary btn-sm" href="/masuk">Masuk</a>
      </div>
    </div>
  </header>

  <main id="top">

    <section className="hero" data-scene="0">
      <div className="wrap">
        <div className="copy">
          <span className="eyebrow">Portal Cabang · Grahita Indonesia</span>
          <h1 aria-label="Pesan produk Grahita semudah mengisi keranjang.">
            <span className="w"><span style={{"--i": "0"} as CSSProperties}>Pesan</span></span>{" "}<span className="w"><span style={{"--i": "1"} as CSSProperties}>produk</span></span>{" "}<span className="w"><span style={{"--i": "2"} as CSSProperties}>Grahita</span></span>{" "}<span className="w"><span style={{"--i": "3"} as CSSProperties}>semudah</span></span>{" "}<span className="w"><span style={{"--i": "4"} as CSSProperties}><em>mengisi</em></span></span>{" "}<span className="w"><span style={{"--i": "5"} as CSSProperties}><em>keranjang.</em></span></span>
          </h1>
          <p className="lead" data-reveal style={{"--d": ".7s"} as CSSProperties}>Portal khusus cabang Grahita untuk memesan produk ke Pusat dan memantau invoice cabang Anda.</p>
          <div className="ctas" data-reveal style={{"--d": ".85s"} as CSSProperties}>
            <a className="btn btn-primary" href="/masuk">Masuk ke portal <span className="arrow"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14"></path><path d="m13 6 6 6-6 6"></path></svg></span></a>
            <a className="btn btn-ghost" href="#cara">Lihat cara mulai</a>
          </div>
          <p className="small" data-reveal style={{"--d": "1s"} as CSSProperties}>Cabang baru? <a href="/daftar">Daftar dengan token</a> dari admin Pusat.</p>
        </div>
      </div>
      <div className="cue" id="cue" aria-hidden="true"><i></i>Scroll</div>
    </section>


    <section className="chapter right" id="pesan" data-scene="1">
      <div className="wrap">
        <div className="panel" data-reveal="right">
          <span className="num">01 · PESAN PRODUK</span>
          <h2>Katalog Grahita, siap dipesan dari cabang.</h2>
          <p>Pilih produk Grahita yang dibutuhkan cabang Anda dan kirim pesanan langsung ke Pusat lewat portal.</p>
          <ul className="points">
            <li data-reveal style={{"--d": ".15s"} as CSSProperties}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5"></path></svg>Telusuri katalog produk dari Pusat</li>
            <li data-reveal style={{"--d": ".25s"} as CSSProperties}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5"></path></svg>Buat pesanan untuk cabang Anda</li>
            <li data-reveal style={{"--d": ".35s"} as CSSProperties}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5"></path></svg>Pesanan langsung diterima tim Pusat</li>
          </ul>
        </div>
      </div>
    </section>


    <section className="chapter left" id="invoice" data-scene="2">
      <div className="wrap">
        <div className="panel" data-reveal="left">
          <span className="num">02 · PANTAU INVOICE</span>
          <h2>Invoice cabang, selalu mudah ditemukan.</h2>
          <p>Lihat invoice untuk cabang Anda di satu tempat, tanpa perlu menunggu kiriman dokumen terpisah.</p>
          <ul className="points">
            <li data-reveal style={{"--d": ".15s"} as CSSProperties}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5"></path></svg>Daftar invoice cabang dalam satu halaman</li>
            <li data-reveal style={{"--d": ".25s"} as CSSProperties}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5"></path></svg>Terhubung dengan pesanan yang Anda buat</li>
            <li data-reveal style={{"--d": ".35s"} as CSSProperties}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5"></path></svg>Bisa dibuka kapan saja setelah masuk</li>
          </ul>
        </div>
      </div>
    </section>


    <section className="steps" id="cara" data-scene="3">
      <div className="wrap">
        <div className="head" data-reveal>
          <span className="eyebrow">Cara mulai</span>
          <h2>Empat langkah untuk cabang baru</h2>
          <p>Akun cabang dibuat dengan token dari admin Pusat, jadi hanya cabang resmi Grahita yang bisa masuk.</p>
        </div>
        <div className="track" id="track">
          <div className="step" data-reveal style={{"--d": "0s"} as CSSProperties}><div className="dot">1</div><h3>Minta token</h3><p>Hubungi admin Pusat untuk mendapatkan token pendaftaran cabang.</p></div>
          <div className="step" data-reveal style={{"--d": ".1s"} as CSSProperties}><div className="dot">2</div><h3>Daftar dengan token</h3><p>Masukkan token dan buat akun dengan email cabang Anda.</p></div>
          <div className="step" data-reveal style={{"--d": ".2s"} as CSSProperties}><div className="dot">3</div><h3>Pesan produk</h3><p>Masuk ke portal dan buat pesanan dari katalog Grahita.</p></div>
          <div className="step" data-reveal style={{"--d": ".3s"} as CSSProperties}><div className="dot">4</div><h3>Pantau invoice</h3><p>Lihat invoice cabang Anda langsung di portal.</p></div>
        </div>
      </div>
    </section>


    <section className="faq" id="faq" data-scene="4">
      <div className="wrap">
        <div className="head" data-reveal>
          <span className="eyebrow">FAQ</span>
          <h2>Pertanyaan yang sering diajukan</h2>
        </div>
        <div className="list">
          <details data-reveal style={{"--d": "0s"} as CSSProperties}><summary>Bagaimana cara mendapatkan token pendaftaran?<i></i></summary><div className="a">Token diberikan oleh admin Pusat Grahita. Hubungi admin Pusat untuk memintanya, lalu gunakan menu "Daftar dengan token".</div></details>
          <details data-reveal style={{"--d": ".06s"} as CSSProperties}><summary>Siapa yang bisa menggunakan portal ini?<i></i></summary><div className="a">Portal ini khusus untuk cabang Grahita Indonesia. Setiap cabang masuk dengan email cabang dan password masing-masing.</div></details>
          <details data-reveal style={{"--d": ".12s"} as CSSProperties}><summary>Saya lupa password, apa yang harus dilakukan?<i></i></summary><div className="a">Gunakan tautan "Lupa password" di halaman masuk. Jika tetap tidak bisa masuk, hubungi admin Pusat.</div></details>
          <details data-reveal style={{"--d": ".18s"} as CSSProperties}><summary>Di mana saya bisa melihat invoice cabang?<i></i></summary><div className="a">Setelah masuk, invoice cabang Anda bisa dilihat langsung di dalam portal.</div></details>
        </div>
      </div>
    </section>


    <section className="cta" id="daftar" data-scene="5">
      <div className="wrap">
        <div className="box" data-reveal="zoom">
          <h2>Siap memesan untuk cabang Anda?</h2>
          <p>Masuk dengan akun cabang, atau daftar dengan token dari admin Pusat.</p>
          <div className="ctas">
            <a className="btn btn-primary" href="/masuk">Masuk ke portal <span className="arrow"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14"></path><path d="m13 6 6 6-6 6"></path></svg></span></a>

            <a className="btn btn-ghost" href="/daftar">Daftar dengan token</a>
          </div>
        </div>
      </div>
    </section>
  </main>

  <footer>
    <div className="wrap">
      <img src="/branch-design/logo-grahita.png" alt="Grahita Indonesia" />
      <p>Portal cabang Grahita Indonesia.<br />Hubungi admin Pusat bila tidak bisa masuk.</p>
      <p className="copy">© <span id="year">{new Date().getFullYear()}</span> Grahita Indonesia</p>
    </div>
  </footer>

  </>;
}
