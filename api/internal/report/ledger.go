package report

import (
	"context"

	"github.com/xuri/excelize/v2"

	"github.com/grahita/portal/api/internal/auth"
)

const (
	LedgerDeposit = "deposit"
	LedgerTempo   = "tempo"
)

type LedgerLine struct {
	Account string `json:"akun"`
	Date    string `json:"tanggal"`
	Branch  string `json:"cabang"`
	Kind    string `json:"jenis"`
	Amount  int64  `json:"mutasi"`
	Balance int64  `json:"saldo"`
}

type LedgerBalance struct {
	Opening int64 `json:"saldo_awal"`
	Closing int64 `json:"saldo_akhir"`
}

type LedgerPage struct {
	Deposit LedgerBalance `json:"deposit"`
	Tempo   LedgerBalance `json:"tempo"`
	Items   []LedgerLine  `json:"items"`
	Total   int64         `json:"total"`
}

type ledgerRepository interface {
	Ledger(ctx context.Context, q Query, visit func(LedgerLine) error) (LedgerPage, error)
}

func (s *Service) Ledger(ctx context.Context, actor auth.Actor, f Filter) (LedgerPage, error) {
	scoped, err := scopeReport(actor, f)
	if err != nil {
		return LedgerPage{}, err
	}
	_, q, err := s.query(scoped)
	if err != nil {
		return LedgerPage{}, err
	}

	repo, ok := s.repo.(ledgerRepository)
	if !ok {
		return LedgerPage{Items: []LedgerLine{}}, nil
	}
	lines := make([]LedgerLine, 0, q.Batch)
	page, err := repo.Ledger(ctx, q, func(line LedgerLine) error {
		lines = append(lines, line)
		return nil
	})
	page.Items = lines
	return page, err
}

func (s *Service) writeLedger(ctx context.Context, file *excelize.File, q Query) error {
	repo, ok := s.repo.(ledgerRepository)
	if !ok {
		return nil
	}
	q.Batch, q.Offset = 0, 0
	type output struct {
		stream *excelize.StreamWriter
		name   string
		row    int
	}
	sheets := map[string]*output{}
	for _, sheet := range []struct{ account, name string }{{LedgerDeposit, "Saldo Deposit"}, {LedgerTempo, "Piutang Tempo"}} {
		if _, err := file.NewSheet(sheet.name); err != nil {
			return err
		}
		stream, err := file.NewStreamWriter(sheet.name)
		if err != nil {
			return err
		}
		for col, width := range []float64{14, 30, 34, 20, 20} {
			if err := stream.SetColWidth(col+1, col+1, width); err != nil {
				return err
			}
		}
		if err := stream.SetRow("A1", []any{"Tanggal", "Cabang", "Transaksi", "Mutasi (Rp)", "Saldo (Rp)"}); err != nil {
			return err
		}
		sheets[sheet.account] = &output{stream: stream, name: sheet.name, row: 2}
	}
	write := func(entry LedgerLine) error {
		sheet := sheets[entry.Account]
		cell, err := excelize.CoordinatesToCellName(1, sheet.row)
		if err != nil {
			return err
		}
		sheet.row++
		row := []any{entry.Date, entry.Branch, entry.Kind, entry.Amount, entry.Balance}
		if entry.Kind == "Saldo awal" || entry.Kind == "Saldo akhir" {
			row[3] = nil
		}
		return sheet.stream.SetRow(cell, row)
	}
	// Include balance rows when the period has no activity as well.
	_, err := repo.Ledger(ctx, q, write)
	if err != nil {
		return err
	}
	for _, sheet := range sheets {
		if err := sheet.stream.Flush(); err != nil {
			return err
		}
		end, err := excelize.CoordinatesToCellName(5, sheet.row-1)
		if err != nil {
			return err
		}
		if err := file.SetSheetDimension(sheet.name, "A1:"+end); err != nil {
			return err
		}
	}
	return nil
}
