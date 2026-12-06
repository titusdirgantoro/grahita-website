import screenshots from "./documentation-screenshots.json";
import styles from "./documentation.module.css";

export type GuideScreenshotId = keyof typeof screenshots;

export function GuideScreenshot({ id }: { id: GuideScreenshotId }) {
  const { judul, file, lebar, tinggi, penanda } = screenshots[id];
  const src = `/dokumentasi-gambar/${file}`;

  return (
    <details className={styles.screenshot}>
      <summary>{judul}</summary>
      <figure className={styles.screenshotFigure}>
        <div className={styles.screenshotFrame}>
          <img src={src} alt={judul} width={lebar} height={tinggi} loading="lazy" />
          {penanda.map(({ nomor, x, y, w, h }) => (
            <span
              key={nomor}
              className={styles.screenshotMarker}
              style={{ left: `${x}%`, top: `${y}%`, width: `${w}%`, height: `${h}%` }}
              aria-hidden="true"
            >
              <span>{nomor}</span>
            </span>
          ))}
        </div>
        <figcaption className={styles.screenshotCaption}>
          <ol className={styles.screenshotLegend} role="list" aria-label="Penjelasan penanda">
            {penanda.map(({ nomor, label, penjelasan }) => (
              <li key={nomor}>
                <span>{nomor}</span>
                <div><strong>{label}</strong><p>{penjelasan}</p></div>
              </li>
            ))}
          </ol>
          <a className={styles.screenshotLink} href={src} target="_blank" rel="noopener noreferrer">Buka gambar asli di tab baru</a>
        </figcaption>
      </figure>
    </details>
  );
}
