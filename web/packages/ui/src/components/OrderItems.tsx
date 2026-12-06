import styles from "./OrderItems.module.css";
import { Card, CardHead } from "./Card";
import { EmptyState } from "./EmptyState";

type OrderLine = {
  line_no: number;
  jenis: string;
  nama: string;
  nama_instansi?: string;
  qty: number;
  harga_satuan: number;
  harga_dasar?: number;
  produksi?: number;
  pi?: number;
  service_level?: string;
  express?: number;
  bea_spv?: number;
  subtotal: number;
  keterangan?: string;
  serial_number?: string;
};

const rupiah = new Intl.NumberFormat("id-ID", {
  style: "currency",
  currency: "IDR",
  maximumFractionDigits: 0,
});
const layanan: Record<string, string> = {
  regular: "Regular",
  express: "Express",
  super_express: "Super Express",
};

export function OrderItems({ lines, showSerial = false }: { lines: OrderLine[]; showSerial?: boolean }) {
  return (
    <Card as="section" className={styles.card}>
      <CardHead title="Item pesanan" tools={<span className={styles.meta}>{lines.length} baris</span>} />
      {lines.length === 0 ? <EmptyState icon="package">Belum ada item pada pesanan ini.</EmptyState> : (
        <ul className={styles.list} role="list" aria-label="Daftar item pesanan">
          {lines.map((line) => {
            const level = layanan[line.service_level ?? ""] ?? (line.express ? "Expres lama" : "");
            return (
              <li key={line.line_no} className={styles.item}>
                <div className={styles.line}>
                  <div className={styles.identity}>
                    <h3>{line.nama}</h3>
                    {line.nama_instansi ? <p>{line.nama_instansi}</p> : null}
                    {showSerial && line.serial_number ? <p>Serial <span>{line.serial_number}</span></p> : null}
                  </div>
                  <div className={styles.amount}>
                    <strong>{rupiah.format(line.subtotal)}</strong>
                    <span>{line.jenis === "packaging" ? "Biaya otomatis" : `${line.qty} pcs`}</span>
                  </div>
                </div>
                <details>
                  <summary aria-label={`Rincian biaya item ${line.line_no}, ${line.nama}`}>Rincian biaya</summary>
                  <dl className={styles.costs}>
                    <div><dt>Harga/pcs</dt><dd>{rupiah.format(line.harga_dasar ?? line.harga_satuan)}</dd></div>
                    <div><dt>Produksi</dt><dd>{rupiah.format(line.produksi ?? line.subtotal)}</dd></div>
                    {line.pi ? <div><dt>PI</dt><dd>{rupiah.format(line.pi)}</dd></div> : null}
                    {level ? <div>
                      <dt>Layanan</dt><dd>{level}{line.express ? ` · ${rupiah.format(line.express)}` : ""}</dd>
                    </div> : null}
                    {line.bea_spv ? <div><dt>Bea SPV</dt><dd>{rupiah.format(line.bea_spv)}</dd></div> : null}
                    {line.keterangan ? <div className={styles.note}><dt>Keterangan</dt><dd>{line.keterangan}</dd></div> : null}
                  </dl>
                </details>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
