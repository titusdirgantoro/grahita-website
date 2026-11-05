package payment

import (
	"regexp"
	"strconv"
	"strings"
)

var (
	nominalPrefix    = regexp.MustCompile(`(?i)^(?:IDR\s*|Rp\.?\s*)`)
	nominalEnglish   = regexp.MustCompile(`^(?:[0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)(?:\.[0-9]{2})?$`)
	nominalIndonesia = regexp.MustCompile(`^(?:[0-9]{1,3}(?:\.[0-9]{3})+|[0-9]+)(?:,[0-9]{2})?$`)
)

// parseNominalRupiah menerima notasi ribuan/desimal Inggris dan Indonesia.
// Hanya rupiah bulat: pecahan nonnol, grouping rusak, tanda negatif, teks
// tambahan, notasi ilmiah, dan overflow ditolak agar masuk review manual.
// Jangan pernah menghapus seluruh tanda baca: .00 bukan dua digit rupiah.
func parseNominalRupiah(text string) (int64, bool) {
	text = strings.TrimSpace(text)
	if len(text) == 0 || len(text) > 128 {
		return 0, false
	}
	text = strings.TrimSpace(nominalPrefix.ReplaceAllString(text, ""))
	for _, format := range []struct {
		pattern        *regexp.Regexp
		group, decimal string
	}{
		{nominalEnglish, ",", "."}, {nominalIndonesia, ".", ","},
	} {
		if !format.pattern.MatchString(text) {
			continue
		}
		integer := strings.ReplaceAll(text, format.group, "")
		if before, fraction, found := strings.Cut(integer, format.decimal); found {
			if fraction != "00" {
				return 0, false
			}
			integer = before
		}
		amount, err := strconv.ParseInt(integer, 10, 64)
		return amount, err == nil
	}
	return 0, false
}
