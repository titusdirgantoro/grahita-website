package results

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"path/filepath"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/grahita/portal/api/internal/auth"
	"github.com/grahita/portal/api/internal/notification"
	notificationpg "github.com/grahita/portal/api/internal/notification/postgres"
)

const (
	MaxPDFBytes     = 100 << 20
	maxMailPDFBytes = 17 << 20
	maxPDFs         = 6
)

type File struct {
	ID   string `json:"id"`
	Name string `json:"nama"`
	Size int64  `json:"ukuran"`
	key  string
}

func (s *Service) UploadPDF(ctx context.Context, actor auth.Actor, groupID, name string, size int64, src io.ReadSeeker) (File, error) {
	if !actor.Can(auth.CapAdminOrders) {
		return File{}, ErrForbidden
	}
	if size < 1 || size > MaxPDFBytes {
		return File{}, fmt.Errorf("%w: PDF maksimal 100 MB", ErrInvalid)
	}
	var signature [5]byte
	if _, err := io.ReadFull(src, signature[:]); err != nil || string(signature[:]) != "%PDF-" {
		return File{}, fmt.Errorf("%w: file harus berupa PDF", ErrInvalid)
	}
	if _, err := src.Seek(0, io.SeekStart); err != nil {
		return File{}, err
	}
	if s.store == nil {
		return File{}, ErrUnavailable
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return File{}, err
	}
	defer tx.Rollback(ctx)
	_, status, err := lockCompleted(ctx, tx, groupID)
	if err != nil {
		return File{}, err
	}
	if status != "" && status != "failed" {
		return File{}, fmt.Errorf("%w: PDF tidak dapat diubah setelah email dijadwalkan", ErrConflict)
	}
	var count int
	err = tx.QueryRow(ctx, `SELECT count(*) FROM result_files WHERE group_id=$1::uuid`, groupID).Scan(&count)
	if err != nil {
		return File{}, err
	}
	if count >= maxPDFs {
		return File{}, fmt.Errorf("%w: maksimal enam PDF per baris hasil", ErrConflict)
	}
	var nonce [16]byte
	if _, err := rand.Read(nonce[:]); err != nil {
		return File{}, err
	}
	file := File{Name: filepath.Base(name), Size: size, key: "results/" + groupID + "/" + hex.EncodeToString(nonce[:]) + ".pdf"}
	if err := s.store.Put(ctx, file.key, src, size, "application/pdf"); err != nil {
		return File{}, err
	}
	cleanup := true
	defer func() {
		if cleanup {
			dctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 10*time.Second)
			defer cancel()
			_ = s.store.Delete(dctx, file.key)
		}
	}()
	err = tx.QueryRow(ctx, `INSERT INTO result_files (group_id, nama, storage_key, size_bytes)
		VALUES ($1::uuid, $2, $3, $4) RETURNING id::text`, groupID, file.Name, file.key, file.Size).Scan(&file.ID)
	if err != nil {
		return File{}, err
	}
	// Once commit is attempted, keep the object if the outcome is uncertain.
	cleanup = false
	return file, tx.Commit(ctx)
}

func lockCompleted(ctx context.Context, tx pgx.Tx, groupID string) (email, status string, err error) {
	err = tx.QueryRow(ctx, `SELECT COALESCE(b.email::text, ''), COALESCE(e.status::text, '')
		FROM result_groups g
		JOIN orders o ON o.id=g.order_id AND o.status='done'
		JOIN branches b ON b.id=g.branch_id
		LEFT JOIN email_outbox e ON e.id=g.latest_email_id
		WHERE g.id::text=$1 FOR UPDATE OF g`, groupID).Scan(&email, &status)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", "", ErrNotFound
	}
	return email, status, err
}

func (s *Service) Files(ctx context.Context, actor auth.Actor, groupID string) ([]File, error) {
	if !actor.Can(auth.CapAdminOrders) && (!actor.IsBranch() || actor.BranchID == "") {
		return nil, ErrForbidden
	}
	var branch string
	if actor.IsBranch() {
		branch = actor.BranchID
	}
	rows, err := s.pool.Query(ctx, `SELECT f.id::text, f.nama, f.size_bytes FROM result_files f
		JOIN result_groups g ON g.id=f.group_id WHERE g.id::text=$1
		AND (NULLIF($2,'')::uuid IS NULL OR (g.branch_id=NULLIF($2,'')::uuid AND g.latest_email_id IS NOT NULL))
		ORDER BY f.id`, groupID, branch)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []File{}
	for rows.Next() {
		var file File
		if err := rows.Scan(&file.ID, &file.Name, &file.Size); err != nil {
			return nil, err
		}
		out = append(out, file)
	}
	return out, rows.Err()
}

func (s *Service) Download(ctx context.Context, actor auth.Actor, id string) (string, error) {
	if !actor.Can(auth.CapAdminOrders) && (!actor.IsBranch() || actor.BranchID == "") {
		return "", ErrForbidden
	}
	var branch, key, name string
	if actor.IsBranch() {
		branch = actor.BranchID
	}
	err := s.pool.QueryRow(ctx, `SELECT f.storage_key, f.nama FROM result_files f
		JOIN result_groups g ON g.id=f.group_id WHERE f.id::text=$1
		AND (NULLIF($2,'')::uuid IS NULL OR (g.branch_id=NULLIF($2,'')::uuid AND g.latest_email_id IS NOT NULL))`, id, branch).Scan(&key, &name)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", ErrNotFound
	}
	if err != nil {
		return "", err
	}
	if s.store == nil {
		return "", ErrUnavailable
	}
	const ttl = 5 * time.Minute
	if signer, ok := s.store.(interface {
		PresignDownload(context.Context, string, string, time.Duration) (string, error)
	}); ok {
		return signer.PresignDownload(ctx, key, name, ttl)
	}
	return s.store.PresignGet(ctx, key, ttl)
}

func (s *Service) Send(ctx context.Context, actor auth.Actor, groupID string) error {
	if !actor.Can(auth.CapAdminOrders) {
		return ErrForbidden
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	email, status, err := lockCompleted(ctx, tx, groupID)
	if err != nil {
		return err
	}
	if status != "" && status != "failed" {
		return fmt.Errorf("%w: email sudah dijadwalkan atau terkirim", ErrConflict)
	}
	to := notification.NormalizeAddress([]string{email})
	if len(to) == 0 {
		return fmt.Errorf("%w: alamat email cabang belum diisi", ErrInvalid)
	}
	rows, err := tx.Query(ctx, `SELECT storage_key, nama, size_bytes FROM result_files WHERE group_id=$1::uuid ORDER BY id`, groupID)
	if err != nil {
		return err
	}
	attachments, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (File, error) {
		var file File
		err := row.Scan(&file.key, &file.Name, &file.Size)
		return file, err
	})
	if err != nil {
		return err
	}
	if len(attachments) == 0 {
		return fmt.Errorf("%w: unggah setidaknya satu PDF sebelum mengirim", ErrInvalid)
	}

	adminRows, err := tx.Query(ctx, `SELECT email::text FROM admin_users
		WHERE is_active AND activated_at IS NOT NULL AND notif_hasil ORDER BY email`)
	if err != nil {
		return err
	}
	cc, err := pgx.CollectRows(adminRows, pgx.RowTo[string])
	if err != nil {
		return err
	}

	link := s.portal + "/pesanan?hasil=" + groupID
	payload := map[string]any{"url": link}
	var size int64
	var files []notification.Lampiran
	for _, f := range attachments {
		size += f.Size
		files = append(files, notification.Lampiran{StorageKey: f.key, Nama: f.Name, ContentType: "application/pdf"})
	}
	if size <= maxMailPDFBytes {
		payload["lampiran"] = files
	}
	mail, err := notificationpg.New(s.pool).EnqueueTx(ctx, tx, notification.Envelope{
		Jenis: notification.JenisHasilResmi, To: to,
		Subject: notification.DefaultSubject(notification.JenisHasilResmi), Payload: payload,
	})
	if err != nil {
		return err
	}
	_, err = tx.Exec(ctx, `UPDATE result_groups SET latest_email_id=$2::uuid WHERE id=$1::uuid`, groupID, mail.ID)
	if err != nil {
		return err
	}
	if adminRecipients := notification.NormalizeAddress(cc); len(adminRecipients) != 0 {
		adminPayload := map[string]any{"url": s.adminPortal + "/hasil?id=" + groupID, "admin_portal": "true"}
		if size <= maxMailPDFBytes {
			adminPayload["lampiran"] = files
		}
		if _, err := notificationpg.New(s.pool).EnqueueTx(ctx, tx, notification.Envelope{
			Jenis: notification.JenisHasilResmi, To: adminRecipients,
			Subject: notification.DefaultSubject(notification.JenisHasilResmi), Payload: adminPayload,
		}); err != nil {
			return err
		}
	}
	return tx.Commit(ctx)
}

func (s *Service) Remind(ctx context.Context) error {
	_, err := s.pool.Exec(ctx, `
		WITH due AS (
		  SELECT DISTINCT i.id, g.branch_id, i.deadline,
		       (i.deadline - (now() AT TIME ZONE 'Asia/Jakarta')::date)::smallint AS days_before,
		       b.email::text AS email
		  FROM result_imports i
		  JOIN result_groups g ON g.import_id=i.id AND g.order_id IS NULL
		  JOIN branches b ON b.id=g.branch_id AND b.is_active AND b.email IS NOT NULL
		  WHERE i.deadline - (now() AT TIME ZONE 'Asia/Jakarta')::date IN (0, 1, 3)
		), claimed AS (
		  INSERT INTO result_reminders (import_id, branch_id, days_before)
		  SELECT id, branch_id, days_before FROM due ON CONFLICT DO NOTHING
		  RETURNING import_id, branch_id, days_before
		)
		INSERT INTO email_outbox (jenis, to_addr, subject, payload)
		SELECT 'hasil_reminder', ARRAY[d.email], $1, jsonb_build_object('tenggat', d.deadline::text, 'url', $2::text)
		FROM claimed c JOIN due d ON (d.id, d.branch_id, d.days_before)=(c.import_id, c.branch_id, c.days_before)`,
		notification.DefaultSubject(notification.JenisHasilReminder), s.portal+"/pesanan")
	return err
}
