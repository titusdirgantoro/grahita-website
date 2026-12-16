package results

import (
	"testing"
	"time"
)

func TestCalendarMonthDeadline(t *testing.T) {
	ready := time.Date(2026, time.January, 31, 16, 0, 0, 0, time.Local)
	if got := deadline(ready, 0).Format(time.DateOnly); got != "2026-02-28" {
		t.Fatalf("tenggat bulan kalender: %s", got)
	}
	if got := deadline(ready, 3).Format(time.DateOnly); got != "2026-02-03" {
		t.Fatalf("tenggat kustom: %s", got)
	}
}
