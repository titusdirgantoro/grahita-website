import styles from "./documentation.module.css";

export { GuideFlowDiagram, OverviewFlowDiagram } from "./documentation-flowchart";

type Entity = { name: string; fields: string[]; x: number; y: number };
type Relation = { from: string; to: string; fromCardinality: string; toCardinality: string; fromAnchor: [number, number]; toAnchor: [number, number]; path?: string };
type SchemaDiagram = { title: string; description: string; entities: Entity[]; relations: Relation[] };

const schemaDiagrams: SchemaDiagram[] = [
  {
    title: "Tarif efektif dan rekening tujuan cabang",
    description: "Penugasan rekening dan versi tarif menghubungkan cabang ke rekening bank serta varian produk. Tarif historis tetap tersimpan saat versi baru berlaku.",
    entities: [
      { name: "branches", x: 20, y: 20, fields: ["PK id", "nama", "bank_allowlist_version"] },
      { name: "branch_bank_accounts", x: 335, y: 20, fields: ["PK/FK branch_id", "PK/FK bank_account_id", "is_allowed"] },
      { name: "bank_accounts", x: 650, y: 20, fields: ["PK id", "bank, nomor", "is_active"] },
      { name: "branch_tariff_versions", x: 20, y: 240, fields: ["PK id", "FK branch_id", "FK variant_id", "valid_from, superseded_at"] },
      { name: "product_variants", x: 335, y: 240, fields: ["PK id", "FK product_id", "code, nama"] },
      { name: "products", x: 650, y: 240, fields: ["PK id", "nama, jenis", "is_active"] },
    ],
    relations: [
      { from: "branches", to: "branch_bank_accounts", fromCardinality: "1", toCardinality: "0..*", fromAnchor: [270, 95], toAnchor: [335, 95] },
      { from: "bank_accounts", to: "branch_bank_accounts", fromCardinality: "1", toCardinality: "0..*", fromAnchor: [650, 130], toAnchor: [585, 130] },
      { from: "branches", to: "branch_tariff_versions", fromCardinality: "1", toCardinality: "0..*", fromAnchor: [145, 180], toAnchor: [145, 240] },
      { from: "product_variants", to: "branch_tariff_versions", fromCardinality: "1", toCardinality: "0..*", fromAnchor: [335, 315], toAnchor: [270, 315] },
      { from: "products", to: "product_variants", fromCardinality: "1", toCardinality: "0..*", fromAnchor: [650, 345], toAnchor: [585, 345] },
    ],
  },
  {
    title: "Master, harga, dan pesanan",
    description: "Cabang memiliki pengguna, harga per produk, dan banyak pesanan. Pesanan memiliki banyak baris; baris produk mengacu ke master produk.",
    entities: [
      { name: "branches", x: 20, y: 20, fields: ["PK id", "nama, email", "allow_transfer, is_cnc, is_tempo", "tanggal_bayar"] },
      { name: "branch_prices", x: 335, y: 20, fields: ["PK/FK branch_id", "PK/FK product_id", "harga"] },
      { name: "products", x: 650, y: 20, fields: ["PK id", "nama, jenis", "is_active"] },
      { name: "branch_users", x: 20, y: 240, fields: ["PK id", "FK branch_id UNIQUE", "email"] },
      { name: "orders", x: 335, y: 240, fields: ["PK id", "FK branch_id", "status, total", "is_cnc, is_tempo"] },
      { name: "order_lines", x: 650, y: 240, fields: ["PK id", "FK order_id", "FK product_id", "nama_instansi, serial_number"] },
    ],
    relations: [
      { from: "branches", to: "branch_prices", fromCardinality: "1", toCardinality: "0..*", fromAnchor: [270, 95], toAnchor: [335, 95] },
      { from: "products", to: "branch_prices", fromCardinality: "1", toCardinality: "0..*", fromAnchor: [650, 130], toAnchor: [585, 130] },
      { from: "branches", to: "branch_users", fromCardinality: "1", toCardinality: "0..1", fromAnchor: [145, 180], toAnchor: [145, 240] },
      { from: "branches", to: "orders", fromCardinality: "1", toCardinality: "0..*", fromAnchor: [270, 180], toAnchor: [335, 240] },
      { from: "orders", to: "order_lines", fromCardinality: "1", toCardinality: "0..*", fromAnchor: [585, 315], toAnchor: [650, 315] },
      { from: "products", to: "order_lines", fromCardinality: "1", toCardinality: "0..*", fromAnchor: [775, 180], toAnchor: [775, 240] },
    ],
  },
  {
    title: "Pembayaran dan jurnal Deposit",
    description: "Top-up dan penggunaan Deposit dicatat di jurnal. Mutasi terkait pelunasan Tempo juga dapat merujuk ke pengajuan, revisi invoice, atau pemindahan saldo historis.",
    entities: [
      { name: "orders", x: 20, y: 20, fields: ["PK id", "FK branch_id", "status, total"] },
      { name: "payment_proofs", x: 335, y: 20, fields: ["PK id", "FK order_id? / branch_id", "purpose, storage_key"] },
      { name: "verification_logs", x: 650, y: 20, fields: ["PK id", "FK order_id", "hasil, admin_id"] },
      { name: "deposit_topups", x: 20, y: 240, fields: ["PK id", "FK branch_id", "FK payment_proof_id UNIQUE"] },
      { name: "branch_deposit_transactions", x: 335, y: 240, fields: ["PK id", "FK branch_id, source_proof_id?", "FK tempo_receipt_id?", "amount, kind"] },
      { name: "deposit_allocations", x: 650, y: 240, fields: ["PK id", "FK order_id", "FK debit_transaction_id", "amount"] },
    ],
    relations: [
      { from: "orders", to: "payment_proofs", fromCardinality: "1", toCardinality: "0..*", fromAnchor: [270, 95], toAnchor: [335, 95] },
      { from: "orders", to: "verification_logs", fromCardinality: "1", toCardinality: "0..*", fromAnchor: [145, 20], toAnchor: [775, 20], path: "M145 20 V8 H775 V20" },
      { from: "payment_proofs", to: "deposit_topups", fromCardinality: "1", toCardinality: "0..1", fromAnchor: [335, 180], toAnchor: [270, 240] },
      { from: "payment_proofs", to: "branch_deposit_transactions", fromCardinality: "1", toCardinality: "0..*", fromAnchor: [460, 180], toAnchor: [460, 240] },
      { from: "branch_deposit_transactions", to: "deposit_allocations", fromCardinality: "1", toCardinality: "0..1", fromAnchor: [585, 315], toAnchor: [650, 315] },
    ],
  },
  {
    title: "Piutang Tempo dan Surat Tagihan",
    description: "Piutang berasal dari pesanan. Pelunasan dapat memakai Transfer, Deposit, atau keduanya. Surat Tagihan menyimpan rincian per periode dan versi.",
    entities: [
      { name: "orders", x: 20, y: 20, fields: ["PK id", "FK branch_id", "tempo_due_date, status", "tempo_initial_paid, tempo_period_date"] },
      { name: "tempo_charges", x: 335, y: 20, fields: ["PK id", "FK order_id", "amount, paid_amount", "due_date"] },
      { name: "tempo_allocations", x: 650, y: 20, fields: ["PK id", "FK charge_id", "FK receipt_id? / credit_entry_id?", "amount, deposit_amount"] },
      { name: "tempo_receipts", x: 20, y: 240, fields: ["PK id", "FK branch_id, payment_proof_id?", "FK bank_account_id?", "deposit_amount, deposit_applied"] },
      { name: "tempo_statements", x: 335, y: 240, fields: ["PK id", "FK branch_id", "period_month, version"] },
      { name: "tempo_statement_lines", x: 650, y: 240, fields: ["PK statement_id, charge_id", "FK order_id", "amount, paid_amount"] },
    ],
    relations: [
      { from: "orders", to: "tempo_charges", fromCardinality: "1", toCardinality: "0..*", fromAnchor: [270, 95], toAnchor: [335, 95] },
      { from: "tempo_charges", to: "tempo_allocations", fromCardinality: "1", toCardinality: "0..*", fromAnchor: [585, 95], toAnchor: [650, 95] },
      { from: "tempo_receipts", to: "tempo_allocations", fromCardinality: "1", toCardinality: "0..*", fromAnchor: [270, 315], toAnchor: [650, 180] },
      { from: "tempo_statements", to: "tempo_statement_lines", fromCardinality: "1", toCardinality: "0..*", fromAnchor: [585, 315], toAnchor: [650, 315] },
      { from: "tempo_charges", to: "tempo_statement_lines", fromCardinality: "1", toCardinality: "0..*", fromAnchor: [460, 180], toAnchor: [775, 240] },
    ],
  },
  {
    title: "Dokumen dan revisi invoice",
    description: "Versi menjaga riwayat PDF/XLSX dengan nomor invoice yang sama. Surat Jalan menyimpan nomor dan penerima per pesanan.",
    entities: [
      { name: "orders", x: 20, y: 20, fields: ["PK id", "nomor, versi", "status, total"] },
      { name: "documents", x: 335, y: 20, fields: ["PK id", "FK order_id", "jenis, versi", "storage_key"] },
      { name: "invoice_revisions", x: 650, y: 20, fields: ["PK id", "FK order_id", "versi_lama, versi_baru", "delta_total, snapshot"] },
      { name: "order_events", x: 20, y: 240, fields: ["PK id", "FK order_id", "at, teks, actor_kind"] },
      { name: "email_outbox", x: 335, y: 240, fields: ["PK id", "FK order_id?", "jenis, status"] },
      { name: "delivery_note_numbers", x: 650, y: 240, fields: ["PK/FK order_id", "number UNIQUE", "recipient"] },
    ],
    relations: [
      { from: "orders", to: "documents", fromCardinality: "1", toCardinality: "0..*", fromAnchor: [270, 95], toAnchor: [335, 95] },
      { from: "orders", to: "invoice_revisions", fromCardinality: "1", toCardinality: "0..*", fromAnchor: [145, 20], toAnchor: [775, 20], path: "M145 20 V8 H775 V20" },
      { from: "orders", to: "order_events", fromCardinality: "1", toCardinality: "0..*", fromAnchor: [145, 180], toAnchor: [145, 240] },
      { from: "orders", to: "email_outbox", fromCardinality: "1", toCardinality: "0..*", fromAnchor: [270, 180], toAnchor: [335, 240] },
      { from: "orders", to: "delivery_note_numbers", fromCardinality: "1", toCardinality: "0..1", fromAnchor: [270, 171], toAnchor: [775, 240], path: "M270 171 H290 V212 H775 V240" },
    ],
  },
];

function edgeLabelPosition(anchor: [number, number], other: [number, number]) {
  const direction = Math.sign(other[0] - anchor[0]);
  const textAnchor: "end" | "start" = direction < 0 ? "end" : "start";
  return {
    x: anchor[0] + (direction * 10 || 10),
    y: anchor[1] - 8,
    textAnchor,
  };
}

function DatabaseDiagram({ diagram }: { diagram: SchemaDiagram }) {
  return (
    <figure className={styles.umlFigure}>
      <figcaption>{diagram.title}</figcaption>
      <p>{diagram.description}</p>
      <p className={styles.umlScrollHint}>Jika tabel di sisi kanan terpotong, usap area diagram ke kiri untuk melihatnya. Usap ke kanan untuk kembali.</p>
      <div className={styles.umlViewport} tabIndex={0} aria-label={`Diagram UML database: ${diagram.title}. Geser horizontal untuk melihat seluruh tabel.`}>
        <svg viewBox="0 0 920 420" width="920" height="420" role="img" aria-label={`Diagram UML database ${diagram.title}: tabel, kolom kunci, dan kardinalitas relasinya`}>
          <g className={styles.umlEdges}>
            {diagram.relations.map((relation) => {
              const startLabel = edgeLabelPosition(relation.fromAnchor, relation.toAnchor);
              const endLabel = edgeLabelPosition(relation.toAnchor, relation.fromAnchor);
              return <g key={`${relation.from}-${relation.to}`}>
                {relation.path ? <path d={relation.path} /> : <line x1={relation.fromAnchor[0]} y1={relation.fromAnchor[1]} x2={relation.toAnchor[0]} y2={relation.toAnchor[1]} />}
                <text x={startLabel.x} y={startLabel.y} textAnchor={startLabel.textAnchor}>{relation.fromCardinality}</text>
                <text x={endLabel.x} y={endLabel.y} textAnchor={endLabel.textAnchor}>{relation.toCardinality}</text>
              </g>;
            })}
          </g>
          {diagram.entities.map((entity) => (
            <g key={entity.name} className={styles.umlEntity}>
              <rect x={entity.x} y={entity.y} width="250" height="160" rx="10" />
              <path d={`M ${entity.x} ${entity.y + 38} H ${entity.x + 250}`} />
              <text className={styles.umlEntityTitle} x={entity.x + 12} y={entity.y + 25}>{entity.name}</text>
              {entity.fields.map((field, index) => <text key={field} x={entity.x + 12} y={entity.y + 62 + index * 22}>{field}</text>)}
            </g>
          ))}
        </svg>
      </div>
      <ul className={styles.umlRelationList} aria-label={`Relasi tabel ${diagram.title}`}>
        {diagram.relations.map((relation) => <li key={`${relation.from}-${relation.to}`}><code>{relation.from}</code> ({relation.fromCardinality}) → <code>{relation.to}</code> ({relation.toCardinality})</li>)}
      </ul>
    </figure>
  );
}

export function DatabaseUmlDiagrams() {
  return <div className={styles.umlStack}>{schemaDiagrams.map((diagram) => <DatabaseDiagram key={diagram.title} diagram={diagram} />)}</div>;
}
