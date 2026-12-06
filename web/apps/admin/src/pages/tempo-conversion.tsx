import { useState, type FormEvent } from "react";

import { api, ApiClientError } from "@grahita/api-client";
import { Button, Field, Input, Modal, Notice, Select, Textarea } from "@grahita/ui";

import styles from "./reporting.module.css";

type Proof = { id: string; nama_file: string };
type Account = { id: string; bank: string; display_nomor: string; nama_pemilik: string };
type Payment = { nominal: string; rekening: string };

const rupiah = new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 });

export function TempoConversion({ orderID, total, deposit, proofs, accounts, onClose, onSaved }: {
  orderID: string;
  total: number;
  deposit: number;
  proofs: Proof[];
  accounts: Account[];
  onClose: () => void;
  onSaved: (financed: number) => void;
}) {
  const [values, setValues] = useState<Record<string, Payment>>({});
  const [reason, setReason] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const defaultAccount = accounts.length === 1 ? accounts[0].id : "";
  const payments = proofs.filter(({ id }) => Number(values[id]?.nominal ?? 0) > 0).map(({ id }) => ({
    proof_id: id,
    bank_account_id: values[id]?.rekening || defaultAccount,
    amount: Number(values[id]?.nominal),
  }));
  const transferred = payments.reduce((sum, payment) => sum + payment.amount, 0);
  const remaining = total - deposit - transferred;
  const valid = confirmed && reason.trim() !== "" && remaining > 0 &&
    Object.values(values).every(({ nominal }) => !nominal || /^[0-9]{1,15}$/.test(nominal)) &&
    payments.every((payment) => payment.bank_account_id);

  function change(proofID: string, value: Partial<Payment>) {
    setValues((current) => ({ ...current, [proofID]: { ...(current[proofID] ?? { nominal: "", rekening: "" }), ...value } }));
    setConfirmed(false);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!valid || busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await api.post<{ financed_amount: number }>(`/admin/orders/${orderID}/convert-tempo`, {
        reason: reason.trim(),
        payments,
      });
      onSaved(result.financed_amount);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Sisa pembayaran belum berhasil dialihkan.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open wide title="Jadikan sisa pembayaran sebagai Tempo" onClose={() => { if (!busy) onClose(); }}
      footer={<><Button variant="secondary" disabled={busy} onClick={onClose}>Batal</Button>
        <Button type="submit" form="konversi-tempo" disabled={!valid || busy}>{busy ? "Memproses…" : "Setujui Tempo"}</Button></>}>
      <form id="konversi-tempo" className={styles.stack} onSubmit={(event) => void submit(event)}>
        <Notice tone="info">Pastikan Tempo aktif di master cabang. Isi nominal hanya untuk transfer yang sudah dicocokkan dengan dana masuk.</Notice>
        {proofs.map((proof) => (
          <fieldset key={proof.id} className={styles.filters}>
            <legend>{proof.nama_file}</legend>
            <Field label="Nominal transfer terverifikasi (Rp)" htmlFor={`tempo-nominal-${proof.id}`}>
              <Input id={`tempo-nominal-${proof.id}`} inputMode="numeric" pattern="[0-9]{1,15}"
                value={values[proof.id]?.nominal ?? ""} onChange={(event) => change(proof.id, { nominal: event.target.value })} />
            </Field>
            <Field label="Rekening tujuan" htmlFor={`tempo-rekening-${proof.id}`}>
              <Select id={`tempo-rekening-${proof.id}`} value={values[proof.id]?.rekening || defaultAccount}
                onChange={(event) => change(proof.id, { rekening: event.target.value })}>
                <option value="">Pilih rekening</option>
                {accounts.map((account) => <option key={account.id} value={account.id}>
                  {account.bank} · {account.display_nomor} · {account.nama_pemilik}
                </option>)}
              </Select>
            </Field>
          </fieldset>
        ))}
        <p>Total {rupiah.format(total)} · Deposit terpakai {rupiah.format(deposit)} · Transfer {rupiah.format(transferred)}</p>
        <p><strong>Sisa yang masuk Tempo {rupiah.format(Math.max(0, remaining))}</strong></p>
        {remaining <= 0 ? <Notice tone="warning">Pembayaran sudah menutup total pesanan. Gunakan verifikasi pembayaran.</Notice> : null}
        <Field label="Alasan pengalihan" htmlFor="tempo-alasan-konversi">
          <Textarea id="tempo-alasan-konversi" required maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} />
        </Field>
        <label><input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} /> Saya sudah memeriksa dana yang masuk dan menyetujui sisa Tempo ini.</label>
        {error ? <Notice tone="danger">{error}</Notice> : null}
      </form>
    </Modal>
  );
}
