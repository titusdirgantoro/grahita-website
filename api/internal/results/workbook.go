package results

import (
	"fmt"
	"io"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/xuri/excelize/v2"
)

const MaxWorkbookBytes = 10 << 20

type sourceRow struct {
	number          int
	no, name        string
	organisation    string
	product, branch string
}

type workbook struct {
	category string
	rows     []sourceRow
}

func parseWorkbook(reader io.Reader) (workbook, error) {
	file, err := excelize.OpenReader(reader, excelize.Options{
		UnzipSizeLimit: 64 << 20, UnzipXMLSizeLimit: 8 << 20,
	})
	if err != nil {
		return workbook{}, fmt.Errorf("%w: file Excel tidak dapat dibaca", ErrInvalid)
	}
	defer file.Close()
	sheets := file.GetSheetList()
	if len(sheets) != 1 {
		return workbook{}, fmt.Errorf("%w: unggah satu sheet per file Excel", ErrInvalid)
	}
	title, err := file.GetCellValue(sheets[0], "A1")
	if err != nil {
		return workbook{}, err
	}
	out := workbook{category: strings.ToLower(strings.TrimSpace(title))}
	if out.category != "klasikal" && out.category != "individual" {
		return workbook{}, fmt.Errorf("%w: sel A1 harus Klasikal atau Individual", ErrInvalid)
	}
	rows, err := file.Rows(sheets[0])
	if err != nil {
		return workbook{}, err
	}
	defer rows.Close()

	columns := map[string]int{}
	expected := []string{"NAMA", "INSTANSI", "KODE HASIL", "KODE CABANG"}
	for n := 1; rows.Next(); n++ {
		values, err := rows.Columns()
		if err != nil {
			return workbook{}, err
		}
		switch n {
		case 1:
			continue
		case 2:
			for i, value := range values {
				key := strings.ToUpper(strings.TrimSpace(value))
				if key == "" {
					continue
				}
				if _, exists := columns[key]; exists {
					return workbook{}, fmt.Errorf("%w: kolom %q muncul dua kali", ErrInvalid, key)
				}
				columns[key] = i
			}
			for _, key := range expected {
				if _, ok := columns[key]; !ok {
					return workbook{}, fmt.Errorf("%w: kolom %s belum ada di baris 2", ErrInvalid, key)
				}
			}
			continue
		}
		get := func(key string) string {
			if i, ok := columns[key]; ok && i < len(values) {
				return strings.TrimSpace(values[i])
			}
			return ""
		}
		row := sourceRow{
			number: n, no: get("NO"), name: get("NAMA"), organisation: get("INSTANSI"),
			product: strings.ToUpper(get("KODE HASIL")), branch: strings.ToUpper(get("KODE CABANG")),
		}
		if row.name == "" && row.organisation == "" && row.product == "" && row.branch == "" {
			continue
		}
		if row.name == "" || row.product == "" || row.branch == "" || (out.category == "klasikal" && row.organisation == "") {
			return workbook{}, fmt.Errorf("%w: isian wajib belum lengkap di baris %d", ErrInvalid, n)
		}
		if utf8.RuneCountInString(row.name) > 160 || utf8.RuneCountInString(row.organisation) > 160 ||
			utf8.RuneCountInString(row.product) > 40 || utf8.RuneCountInString(row.branch) > 40 {
			return workbook{}, fmt.Errorf("%w: nama, instansi, atau kode terlalu panjang di baris %d", ErrInvalid, n)
		}
		out.rows = append(out.rows, row)
	}
	if err := rows.Error(); err != nil {
		return workbook{}, err
	}
	if len(out.rows) == 0 {
		return workbook{}, fmt.Errorf("%w: file tidak berisi baris hasil", ErrInvalid)
	}
	return out, nil
}

func deadline(ready time.Time, days int) time.Time {
	day := time.Date(ready.Year(), ready.Month(), ready.Day(), 0, 0, 0, 0, ready.Location())
	if days > 0 {
		return day.AddDate(0, 0, days)
	}
	nextMonth := time.Date(day.Year(), day.Month()+1, 1, 0, 0, 0, 0, day.Location())
	daysInMonth := nextMonth.AddDate(0, 1, -1).Day()
	return nextMonth.AddDate(0, 0, min(day.Day(), daysInMonth)-1)
}
