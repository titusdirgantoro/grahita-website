// Package audit mencatat setiap mutasi admin ke tabel audit_logs
// (SystemDesign.md §5.4, Database.md §4.7).
//
// Entri audit ditulis DI DALAM transaksi yang sama dengan perubahan datanya:
// service menyusun audit.Entry lalu menyerahkannya ke repository, dan
// repository menyimpannya sebelum COMMIT. Dengan begitu tidak mungkin ada
// mutasi yang tercatat tanpa perubahannya, atau sebaliknya.
package audit

import (
	"context"

	"github.com/grahita/portal/api/internal/auth"
)

// Entitas yang dicatat (kolom audit_logs.entity).
const (
	EntityBranch      = "branch"
	EntityBranchUser  = "branch_user"
	EntityBankAccount = "bank_account"
	EntitySetting     = "setting"
	EntityDataReset   = "data_reset"
	EntityProduct     = "product"
	// EntityBranchPrice mencatat perubahan sel matriks harga Produk × Cabang
	// (PRD AP-KAT-06). EntityID-nya adalah product_id.
	EntityBranchPrice = "branch_price"
	// EntityEmail mencatat email transaksional (email_outbox). EntityID-nya
	// adalah id baris outbox yang bersangkutan (F1-16).
	EntityEmail = "email"
	// EntityOrder mencatat mutasi pesanan oleh admin Pusat. Dipakai verifikasi
	// pembayaran (F1-18): EntityID-nya adalah id pesanan yang diverifikasi.
	EntityOrder = "order"
	// EntityCNCReminder mencatat pengingat jatuh tempo Cash & Carry lama
	// (F2-23). Pengingatnya dihapus sejak C&C dibayar dari deposit
	// (2026-10-18); entitas ini tetap ada supaya entri audit lama bisa
	// difilter.
	EntityCNCReminder = "cnc_reminder"
	// EntityDepositTopup: pengajuan dan keputusan top-up deposit (D3 §4.9).
	EntityDepositTopup = "deposit_topup"
	// EntityDepositAllocation mencatat reversal parsial/penuh alokasi deposit.
	EntityDepositAllocation = "deposit_allocation"
	// EntityTransferHistory mencatat koreksi tanggal dan nominal per bukti.
	EntityTransferHistory = "transfer_history"
)

// Aksi yang dicatat (kolom audit_logs.action).
const (
	ActionCreate        = "create"
	ActionUpdate        = "update"
	ActionDelete        = "delete"
	ActionResetData     = "reset_data"
	ActionTokenGenerate = "token_generate"
	// ActionRegister mencatat akun cabang yang lahir dari pendaftaran mandiri
	// lewat token registrasi (F1-07); aktornya akun cabang itu sendiri.
	ActionRegister = "register"
	// ActionCopy mencatat aksi "salin harga" dari satu cabang ke cabang lain
	// (PRD AP-KAT-04); EntityID-nya adalah cabang tujuan.
	ActionCopy = "copy"
	// ActionResend mencatat kirim ulang email transaksional oleh admin
	// (SystemDesign.md §6, kartu F1-16).
	ActionResend = "resend"
	// ActionVerify mencatat keputusan verifikasi pembayaran pesanan — baik
	// persetujuan (Submitted -> Done) maupun penandaan perlu review (F1-18,
	// SystemDesign.md §4.3). Alasan/keputusannya ada di snapshot After.
	ActionVerify = "verify"
	// ActionRevise mencatat revisi invoice berversi oleh admin Pusat (F2-25,
	// PRD AP-REV-05): aktor, alasan, dan delta nilai ada di snapshot
	// Before/After. EntityID-nya adalah id pesanan yang direvisi.
	ActionRevise = "revise"
	// ActionRemind mencatat pengingat pembayaran Cash & Carry yang diantre
	// pekerjaan terjadwal (F2-23): tahap (h-2/h-0/h+1/h+3), nomor pesanan, dan
	// penerima ada di snapshot After.
	ActionRemind = "remind"
	// ActionReview / ActionReject: keputusan admin atas top-up deposit.
	ActionReview = "review"
	ActionReject = "reject"
	// ActionReverse mencatat pengembalian alokasi deposit ke saldo cabang.
	ActionReverse = "reverse"
	// ActionBacaBukti mencatat pembacaan AI/OCR atas bukti transfer
	// (F2-26, PRD §5): EntityID-nya adalah id pesanan; snapshot After memuat
	// hasil per bukti (nominal, tanggal, bank, rekening, keyakinan) beserta
	// jawaban mentah provider yang SUDAH dibersihkan dari nilai rahasia.
	ActionBacaBukti = "baca_bukti"
	// ActionAIAssess mencatat hasil pemeriksaan awal AI yang menunggu
	// keputusan pembayaran oleh admin.
	ActionAIAssess     = "ai_assess"
	ActionTempoConvert = "tempo_convert"
	// EntityTutorial mencatat perubahan konten halaman tutorial portal cabang
	// (F2-27, PRD §3.8) oleh Superadmin: EntityID-nya adalah id topik
	// (kosong saat dibuat), snapshot Before/After memuat ikon/judul/ringkas/
	// langkah/urutan — tidak ada data sensitif.
	EntityTutorial = "tutorial"
	// EntityAdminUser mencatat mutasi akun ADMIN Pusat (F2-28): undangan baru
	// (`create`), perubahan nama/role/flag/status aktif (`update`), dan
	// pengiriman ulang undangan (`resend`). EntityID-nya adalah id admin_users.
	// Snapshot Before/After hanya memuat nama, role, flag, dan status aktif —
	// email, kata sandi, dan tautan aktivasi TIDAK pernah masuk audit.
	EntityAdminUser = "admin_user"
)

// Aksi tambahan untuk mutasi akun (F2-28).
const (
	// ActionReset mencatat pengiriman tautan atur ulang/aktivasi untuk satu
	// akun (lihat ActionResend untuk pengiriman ulang email transaksional).
	// Snapshot After memuat id akun + masa berlaku tautan; nilai tautannya
	// sendiri tidak pernah masuk audit.
	ActionReset = "reset"
)

// Entry adalah satu baris audit_logs yang belum disimpan.
//
// Before dan After berisi snapshot JSON dari data sebelum/sesudah mutasi;
// nil berarti tidak ada (mis. pada create, Before nil).
type Entry struct {
	ActorKind auth.Kind
	ActorID   string
	ActorNama string
	IP        string
	Entity    string
	EntityID  string
	Action    string
	Before    any
	After     any
}

// RequestMeta adalah konteks request yang perlu dicatat pada audit log.
type RequestMeta struct {
	IP string
}

type metaKey struct{}

// WithRequestMeta menitipkan metadata request (IP klien) ke context.
func WithRequestMeta(ctx context.Context, m RequestMeta) context.Context {
	return context.WithValue(ctx, metaKey{}, m)
}

// RequestMetaFrom mengambil metadata request; kosong bila tidak ada.
func RequestMetaFrom(ctx context.Context) RequestMeta {
	if m, ok := ctx.Value(metaKey{}).(RequestMeta); ok {
		return m
	}
	return RequestMeta{}
}

// NewEntry menyusun entri audit untuk satu mutasi.
//
// actor diambil eksplisit dari pemanggil (service) supaya otorisasi tetap
// terlihat di tanda tangan fungsi; IP request dibaca dari context karena ia
// metadata transport, bukan bagian dari domain.
//
// Snapshot Before/After melewati Redact SEBELUM entri diserahkan ke repository,
// sehingga kata sandi, token, secret, dan URL (bukti transfer) tidak pernah
// sampai ke tabel audit_logs — bukan hanya disaring saat ditampilkan.
func NewEntry(ctx context.Context, actor auth.Actor, entity, entityID, action string, before, after any) Entry {
	return Entry{
		ActorKind: actor.Kind,
		ActorID:   actor.UserID,
		ActorNama: actor.Nama,
		IP:        RequestMetaFrom(ctx).IP,
		Entity:    entity,
		EntityID:  entityID,
		Action:    action,
		Before:    Redact(before),
		After:     Redact(after),
	}
}
