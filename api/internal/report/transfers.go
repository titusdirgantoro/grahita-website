package report

import (
	"context"
	"errors"
	"fmt"
	"io"
	"strings"
	"time"

	"github.com/grahita/portal/api/internal/auth"
	"github.com/xuri/excelize/v2"
)

const TransferPageSize = 50
const MaxTransferAmount = 999_999_999_999_999 // Excel menyimpan hingga 15 digit signifikan.

var (
	ErrTransferCorrectionInvalid  = errors.New("koreksi transfer tidak valid")
	ErrTransferCorrectionConflict = errors.New("bukti transfer telah dikoreksi pengguna lain")
)

type TransferFilter struct {
	From, Through *time.Time
	BranchID      string
	Offset        int32
}

func ParseTransferFilter(from, through, branchID string, page int) (TransferFilter, error) {
	out := TransferFilter{BranchID: strings.TrimSpace(branchID)}
	if page < 1 || page > 1_000_000 || (out.BranchID != "" && !uuidRe.MatchString(out.BranchID)) {
		return out, ErrFilterInvalid
	}
	out.Offset = int32((page - 1) * TransferPageSize)
	for _, field := range []struct {
		value  string
		target **time.Time
	}{{from, &out.From}, {through, &out.Through}} {
		if field.value == "" {
			continue
		}
		date, err := time.Parse(LayoutTanggal, field.value)
		if err != nil {
			return out, ErrFilterInvalid
		}
		*field.target = &date
	}
	if out.From != nil && out.Through != nil && out.From.After(*out.Through) {
		return out, ErrFilterInvalid
	}
	return out, nil
}

type Transfer struct {
	ID            string `json:"id"`
	Date          string `json:"transfer_date,omitempty"`
	Branch        string `json:"branch"`
	Source        string `json:"source"`
	Reference     string `json:"reference,omitempty"`
	BankID        string `json:"-"`
	Bank          string `json:"bank,omitempty"`
	Number        string `json:"account_number,omitempty"`
	Owner         string `json:"account_owner,omitempty"`
	Amount        *int64 `json:"amount,omitempty"`
	AmountSource  string `json:"amount_source,omitempty"`
	Status        string `json:"status"`
	FileName      string `json:"file_name"`
	Revision      int    `json:"revision"`
	DateCorrected bool   `json:"date_corrected"`
}

type TransferCorrection struct {
	Date     *string `json:"transfer_date"`
	Amount   *int64  `json:"amount"`
	Revision *int    `json:"revision"`
}

type TransferSnapshot struct {
	Date     string `json:"transfer_date,omitempty"`
	Amount   *int64 `json:"amount,omitempty"`
	Revision int    `json:"revision"`
}

type TransferChange struct {
	ID        string           `json:"id"`
	At        time.Time        `json:"at"`
	ActorName string           `json:"actor_nama"`
	Before    TransferSnapshot `json:"before"`
	After     TransferSnapshot `json:"after"`
}

type TransferChanges struct {
	Items      []TransferChange `json:"items"`
	NextBefore int              `json:"next_before,omitempty"`
}

type TransferAccount struct {
	ID, Bank, Number, Owner string
}

type TransferPage struct {
	Items   []Transfer `json:"items"`
	HasMore bool       `json:"has_more"`
}

type TransferRepository interface {
	ListTransfers(context.Context, TransferFilter) (TransferPage, error)
	StreamTransfers(context.Context, TransferFilter, func([]TransferAccount) error, func(Transfer) error) error
	TransferProof(context.Context, string) (key, mime string, err error)
	CorrectTransfer(context.Context, auth.Actor, string, TransferCorrection) error
	TransferChanges(context.Context, string, int) (TransferChanges, error)
}

type TransferService struct {
	Repo TransferRepository
}

func (s TransferService) List(ctx context.Context, actor auth.Actor, filter TransferFilter) (TransferPage, error) {
	if !actor.Can(auth.CapAdminSettings) {
		return TransferPage{}, ErrForbidden
	}
	return s.Repo.ListTransfers(ctx, filter)
}

func (s TransferService) Proof(ctx context.Context, actor auth.Actor, id string) (string, string, error) {
	if !actor.Can(auth.CapAdminSettings) {
		return "", "", ErrForbidden
	}
	if !uuidRe.MatchString(id) {
		return "", "", ErrNotFound
	}
	return s.Repo.TransferProof(ctx, id)
}

func (s TransferService) Correct(ctx context.Context, actor auth.Actor, id string, correction TransferCorrection) error {
	if !actor.Can(auth.CapAdminSettings) {
		return ErrForbidden
	}
	if !uuidRe.MatchString(id) {
		return ErrNotFound
	}
	if correction.Revision == nil || *correction.Revision < 0 ||
		(correction.Date == nil && correction.Amount == nil) {
		return ErrTransferCorrectionInvalid
	}
	if correction.Date != nil {
		date, err := time.Parse(LayoutTanggal, *correction.Date)
		if err != nil || date.Year() < 1 || date.Format(LayoutTanggal) != *correction.Date {
			return ErrTransferCorrectionInvalid
		}
	}
	if correction.Amount != nil && (*correction.Amount < 1 || *correction.Amount > MaxTransferAmount) {
		return ErrTransferCorrectionInvalid
	}
	return s.Repo.CorrectTransfer(ctx, actor, id, correction)
}

func (s TransferService) Changes(ctx context.Context, actor auth.Actor, id string, before int) (TransferChanges, error) {
	if !actor.Can(auth.CapAdminSettings) {
		return TransferChanges{}, ErrForbidden
	}
	if !uuidRe.MatchString(id) {
		return TransferChanges{}, ErrNotFound
	}
	return s.Repo.TransferChanges(ctx, id, before)
}

func transferDescription(t Transfer) string {
	switch t.Source {
	case "deposit_topup":
		return t.Branch + " · Top-up Deposit"
	case "tempo_repayment":
		return t.Branch + " · Pelunasan Tempo"
	default:
		if t.Reference == "" {
			return t.Branch + " · Pesanan"
		}
		return t.Branch + " · Pesanan " + t.Reference
	}
}

func (s TransferService) Export(ctx context.Context, actor auth.Actor, filter TransferFilter, out io.Writer) error {
	if !actor.Can(auth.CapAdminSettings) {
		return ErrForbidden
	}

	book := excelize.NewFile()
	defer book.Close()
	const sheet = "TRANSFERAN"
	if err := book.SetSheetName("Sheet1", sheet); err != nil {
		return err
	}
	sw, err := book.NewStreamWriter(sheet)
	if err != nil {
		return err
	}
	headerStyle, err := book.NewStyle(&excelize.Style{Font: &excelize.Font{Bold: true}})
	if err != nil {
		return err
	}
	if err := sw.SetColWidth(1, 2, 22); err != nil {
		return err
	}
	if err := sw.SetColWidth(3, 3, 48); err != nil {
		return err
	}
	columns := map[string]int{}
	row := 1
	var unknownAccount int
	header := func(accounts []TransferAccount) error {
		cells := []any{"Tanggal Setor/Transfer", "Terverifikasi", "Uraian", "Bank", "No. Rekening"}
		for _, account := range accounts {
			if len(cells) >= 16_382 {
				return fmt.Errorf("terlalu banyak rekening untuk satu lembar XLSX")
			}
			columns[account.ID] = len(cells)
			cells = append(cells, account.Bank+" · "+account.Owner+" ("+account.Number+")")
		}
		unknownAccount = len(cells)
		cells = append(cells, "Rekening belum diketahui", "Tunai")
		if err := sw.SetColWidth(4, len(cells), 24); err != nil {
			return err
		}
		return sw.SetRow("A1", cells, excelize.RowOpts{StyleID: headerStyle})
	}
	writeRow := func(transfer Transfer) error {
		if row >= excelize.TotalRows {
			return fmt.Errorf("terlalu banyak bukti untuk satu lembar XLSX")
		}
		row++
		check := ""
		if transfer.Status == "verified" {
			check = "✓"
		}
		cells := make([]any, unknownAccount+2)
		cells[0], cells[1], cells[2] = transfer.Date, check, transferDescription(transfer)
		cells[3], cells[4] = transfer.Bank, transfer.Number
		if transfer.Amount != nil {
			column, ok := columns[transfer.BankID]
			if !ok {
				column = unknownAccount
			}
			cells[column] = *transfer.Amount
		}
		return sw.SetRow(fmt.Sprintf("A%d", row), cells)
	}
	if err := s.Repo.StreamTransfers(ctx, filter, header, writeRow); err != nil {
		return err
	}
	if err := sw.Flush(); err != nil {
		return err
	}
	return book.Write(out)
}
