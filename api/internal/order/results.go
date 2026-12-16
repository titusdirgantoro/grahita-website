package order

import (
	"context"
	"errors"
	"fmt"
	"strings"
)

var ErrResultUnavailable = errors.New("hasil pesanan tidak tersedia")

type ResultLine struct {
	ID, ProductID, Label, ProductKind string
	Qty                               int
}

type ResultSource interface {
	SelectedResults(ctx context.Context, branchID, draftID string, ids []string) ([]ResultLine, error)
	OverdueResults(ctx context.Context, branchID, kind string, excluding []string, limit int) ([]ResultLine, error)
}

func WithResults(source ResultSource) Option {
	return func(s *Service) { s.results = source }
}

func (s *Service) resolveResults(ctx context.Context, branchID, draftID string, lines []LineInput, legacy bool) ([]LineInput, error) {
	if s.results == nil {
		for _, line := range lines {
			if line.ResultID != "" {
				return nil, ErrResultUnavailable
			}
		}
		return lines, nil
	}
	ids := make([]string, 0, len(lines))
	out := append([]LineInput{}, lines...)
	selected := make(map[string]bool, len(lines))
	for i := range out {
		line := &out[i]
		line.ResultID = strings.ToLower(strings.TrimSpace(line.ResultID))
		if line.ResultID == "" {
			if !legacy {
				return nil, fmt.Errorf("%w: pilih baris hasil untuk pesanan baru", ErrInvalidData)
			}
			continue
		}
		if !uuidRe.MatchString(line.ResultID) || selected[line.ResultID] {
			return nil, ErrResultUnavailable
		}
		selected[line.ResultID] = true
		ids = append(ids, line.ResultID)
	}
	found, err := s.results.SelectedResults(ctx, branchID, draftID, ids)
	if err != nil {
		return nil, err
	}
	if len(found) != len(ids) {
		return nil, ErrResultUnavailable
	}
	byID := make(map[string]ResultLine, len(found))
	kind := ""
	for _, line := range found {
		byID[line.ID] = line
		kind = line.ProductKind
	}
	for i, line := range out {
		if line.ResultID == "" {
			continue
		}
		result := byID[line.ResultID]
		out[i].ProductID = result.ProductID
		out[i].Qty = result.Qty
		out[i].NamaInstansi = result.Label
	}
	if draftID != "" {
		return out, nil
	}
	overdue, err := s.results.OverdueResults(ctx, branchID, kind, ids, MaxLines)
	if err != nil {
		return nil, err
	}
	if len(overdue)+len(out) > MaxLines {
		return nil, fmt.Errorf("%w: ada %d hasil lewat tenggat yang harus masuk ke draft ini. Pilih paling banyak %d baris tambahan",
			ErrInvalidData, len(overdue), max(0, MaxLines-len(overdue)))
	}
	for _, result := range overdue {
		out = append(out, LineInput{ResultID: result.ID, ProductID: result.ProductID, Qty: result.Qty, NamaInstansi: result.Label})
	}
	return out, nil
}
