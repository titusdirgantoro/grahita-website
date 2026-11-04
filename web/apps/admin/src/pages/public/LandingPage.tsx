import type { CSSProperties } from "react";
import css from "./landing.css?raw";
import { usePublicPage } from "./use-public-page";

/** Supplied landing design, with local assets and production route links. */
export function LandingPage() {
 usePublicPage("landing");
 return <><style>{css}</style>
  <canvas id="scene" aria-hidden="true"></canvas>
  <div className="progress" aria-hidden="true"><span></span></div>

  <header className="nav" id="nav">
    <div className="wrap">
      <a className="logo" href="#top" aria-label="Grahita Indonesia — ke atas"><img src="/holographic/landing-image-0.png" alt="Grahita Indonesia" /></a>
      <nav aria-label="Navigasi utama">
        <a href="#cabang">Cabang</a>
        <a href="#katalog">Katalog</a>
        <a href="#pesanan">Pesanan</a>
        <a href="#laporan">Laporan</a>
        <a href="#alur">Alur kerja</a>
      </nav>
      <div className="actions"><a className="btn btn-gold btn-sm" href="/masuk">Masuk</a></div>
    </div>
  </header>

  <main id="top">
    
    <section className="hero" data-scene="0">
      <div className="wrap">
        <div className="copy">
          <span className="eyebrow"><i></i>Admin Portal · Pusat</span>
          <h1 aria-label="Kelola seluruh cabang Grahita dari satu dasbor.">
            <span className="w"><span style={{"--i": "0"} as CSSProperties}>Kelola</span></span>{" "}
            <span className="w"><span style={{"--i": "1"} as CSSProperties}><em>seluruh</em></span></span>{" "}
            <span className="w"><span style={{"--i": "2"} as CSSProperties}><em>cabang</em></span></span>{" "}
            <span className="w"><span style={{"--i": "3"} as CSSProperties}>Grahita</span></span>{" "}
            <span className="w"><span style={{"--i": "4"} as CSSProperties}>dari</span></span>{" "}
            <span className="w"><span style={{"--i": "5"} as CSSProperties}>satu</span></span>{" "}
            <span className="w"><span style={{"--i": "6"} as CSSProperties}>dasbor.</span></span>
          </h1>
          <p className="lead" data-reveal style={{"--d": ".65s"} as CSSProperties}>Portal untuk staf Pusat: kelola cabang, katalog, pesanan, dan laporan di satu tempat.</p>
          <div className="ctas" data-reveal style={{"--d": ".8s"} as CSSProperties}>
            <a className="btn btn-gold" href="/masuk">Masuk ke admin portal <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14"></path><path d="m13 6 6 6-6 6"></path></svg></a>
            <a className="btn btn-line" href="#cabang">Lihat fitur</a>
          </div>
          <p className="note" data-reveal style={{"--d": ".95s"} as CSSProperties}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"></path></svg>Akses hanya untuk staf Pusat.</p>
        </div>
      </div>
      <div className="cue" id="cue" aria-hidden="true"><i></i>SCROLL</div>
    </section>

    
    <section className="chapter right" id="cabang" data-scene="1">
      <div className="wrap"><div className="panel" data-reveal="right">
        <span className="num">01 · CABANG</span>
        <h2>Semua cabang dalam satu peta kendali.</h2>
        <p>Kelola data cabang Grahita langsung dari Pusat, termasuk akses cabang baru ke Portal Cabang.</p>
        <ul className="points">
          <li data-reveal style={{"--d": ".15s"} as CSSProperties}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5"></path></svg>Lihat dan kelola daftar cabang</li>
          <li data-reveal style={{"--d": ".25s"} as CSSProperties}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5"></path></svg>Berikan token pendaftaran untuk cabang baru</li>
          <li data-reveal style={{"--d": ".35s"} as CSSProperties}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5"></path></svg>Bantu cabang yang tidak bisa masuk</li>
        </ul>
      </div></div>
    </section>

    
    <section className="chapter left" id="katalog" data-scene="2">
      <div className="wrap"><div className="panel" data-reveal="left">
        <span className="num">02 · KATALOG</span>
        <h2>Satu katalog untuk seluruh cabang.</h2>
        <p>Atur produk Grahita yang bisa dipesan cabang dari satu katalog terpusat.</p>
        <ul className="points">
          <li data-reveal style={{"--d": ".15s"} as CSSProperties}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5"></path></svg>Kelola produk di katalog Pusat</li>
          <li data-reveal style={{"--d": ".25s"} as CSSProperties}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5"></path></svg>Katalog yang sama dipakai cabang saat memesan</li>
        </ul>
      </div></div>
    </section>

    
    <section className="chapter right" id="pesanan" data-scene="3">
      <div className="wrap"><div className="panel" data-reveal="right">
        <span className="num">03 · PESANAN &amp; INVOICE</span>
        <h2>Pesanan cabang masuk ke satu tempat.</h2>
        <p>Pesanan yang dibuat cabang lewat Portal Cabang langsung diterima dan diproses di Admin Portal.</p>
        <ul className="points">
          <li data-reveal style={{"--d": ".15s"} as CSSProperties}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5"></path></svg>Terima pesanan dari seluruh cabang</li>
          <li data-reveal style={{"--d": ".25s"} as CSSProperties}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5"></path></svg>Proses pesanan dari Pusat</li>
          <li data-reveal style={{"--d": ".35s"} as CSSProperties}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5"></path></svg>Invoice cabang terhubung dengan pesanannya</li>
        </ul>
      </div></div>
    </section>

    
    <section className="chapter left" id="laporan" data-scene="4">
      <div className="wrap"><div className="panel" data-reveal="left">
        <span className="num">04 · LAPORAN</span>
        <h2>Laporan untuk keputusan di Pusat.</h2>
        <p>Lihat gambaran pesanan dan cabang dalam bentuk laporan yang mudah dibaca.</p>
        <ul className="points">
          <li data-reveal style={{"--d": ".15s"} as CSSProperties}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5"></path></svg>Laporan per cabang</li>
          <li data-reveal style={{"--d": ".25s"} as CSSProperties}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5"></path></svg>Tren pesanan dari waktu ke waktu</li>
        </ul>
      </div></div>
    </section>

    
    <section className="flow" id="alur" data-scene="5">
      <div className="wrap">
        <div className="head" data-reveal>
          <span className="eyebrow"><i></i>Alur kerja<i></i></span>
          <h2>Pusat dan cabang, terhubung dalam satu alur</h2>
          <p>Admin Portal bekerja bersama Portal Cabang, dari pesanan sampai laporan.</p>
        </div>
        <div className="track" id="track">
          <div className="step" data-reveal style={{"--d": "0s"} as CSSProperties}><div className="dot">1</div><small>Portal Cabang</small><h3>Cabang memesan</h3><p>Cabang membuat pesanan dari katalog Grahita.</p></div>
          <div className="step" data-reveal style={{"--d": ".1s"} as CSSProperties}><div className="dot">2</div><small>Admin Portal</small><h3>Pusat memproses</h3><p>Staf Pusat menerima dan memproses pesanan cabang.</p></div>
          <div className="step" data-reveal style={{"--d": ".2s"} as CSSProperties}><div className="dot">3</div><small>Portal Cabang</small><h3>Invoice tersedia</h3><p>Cabang memantau invoice untuk pesanannya di portal.</p></div>
          <div className="step" data-reveal style={{"--d": ".3s"} as CSSProperties}><div className="dot">4</div><small>Admin Portal</small><h3>Laporan di Pusat</h3><p>Pusat melihat laporan seluruh cabang di dasbor.</p></div>
        </div>
      </div>
    </section>

    
    <section className="cta" id="masuk" data-scene="6">
      <div className="wrap"><div className="box" data-reveal="zoom">
        <span className="eyebrow"><i></i>Staf Pusat<i></i></span>
        <h2 style={{"marginTop": "12px"} as CSSProperties}>Siap masuk ke dasbor?</h2>
        <p>Akses hanya untuk staf Pusat Grahita Indonesia.</p>
        <div className="ctas"><a className="btn btn-gold" href="/masuk">Masuk ke admin portal <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14"></path><path d="m13 6 6 6-6 6"></path></svg></a></div>
      </div></div>
    </section>
  </main>

  <footer>
    <div className="wrap">
      <img src="/holographic/landing-image-0.png" alt="Grahita Indonesia" />
      <p>Portal admin Grahita Indonesia.<br />Akses hanya untuk staf Pusat.</p>
      <p className="copy">© <span id="year">{new Date().getFullYear()}</span> Grahita Indonesia</p>
    </div>
  </footer>

  </>;
}
