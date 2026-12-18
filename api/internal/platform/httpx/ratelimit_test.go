package httpx

import (
	"testing"
	"time"
)

func reserve(t *testing.T, l *RateLimiter, keys ...string) *RateReservation {
	t.Helper()
	r, ok := l.Reserve(keys...)
	if !ok {
		t.Fatal("reservasi seharusnya masih tersedia")
	}
	t.Cleanup(r.Release)
	return r
}

func TestRateReservationLastSlotIsAtomic(t *testing.T) {
	l := NewRateLimiter(5, 15*time.Minute)
	for i := 0; i < 4; i++ {
		l.Allow("akun:a")
		l.Allow("ip:1")
	}
	start := make(chan struct{})
	results := make(chan *RateReservation, 2)
	for i := 0; i < 2; i++ {
		go func() { <-start; r, _ := l.Reserve("akun:a", "ip:1"); results <- r }()
	}
	close(start)
	a, b := <-results, <-results
	if (a == nil) == (b == nil) {
		t.Fatalf("tepat satu dari dua request boleh memakai slot terakhir: %v %v", a != nil, b != nil)
	}
	if a == nil {
		a = b
	}
	defer a.Release()
	if !l.Exceeded("akun:a") || !l.Exceeded("ip:1") {
		t.Fatal("request aktif harus ikut memakai kapasitas")
	}
	a.Fail()
	if !l.Exceeded("akun:a") || !l.Exceeded("ip:1") {
		t.Fatal("hasil gagal harus tercatat pada kedua key")
	}
}

func TestRateReservationDenialDoesNotChargeOtherKey(t *testing.T) {
	for _, full := range []string{"akun:blocked", "ip:blocked"} {
		t.Run(full, func(t *testing.T) {
			l := NewRateLimiter(1, time.Minute)
			l.Allow(full)
			if r, ok := l.Reserve(full, "fresh"); ok {
				r.Release()
				t.Fatal("key penuh harus menolak seluruh reservasi")
			}
			reserve(t, l, "fresh", "other").Release()
		})
	}
}

func TestRateReservationSuccessResetsOnlyAccount(t *testing.T) {
	l := NewRateLimiter(2, time.Minute)
	l.Allow("akun:a")
	l.Allow("ip:1")
	r := reserve(t, l, "akun:a", "ip:1")
	r.Succeed("akun:a")
	if !l.Allow("ip:1") || !l.Exceeded("ip:1") {
		t.Fatal("sukses tidak boleh menghapus kegagalan IP sebelumnya")
	}
	reserve(t, l, "akun:a", "ip:2").Fail()
	reserve(t, l, "akun:a", "ip:3").Release()
}

func TestRateReservationSuccessPreservesOtherInFlightRequests(t *testing.T) {
	l := NewRateLimiter(2, time.Minute)
	a := reserve(t, l, "akun:a", "ip:1")
	b := reserve(t, l, "akun:a", "ip:2")
	a.Succeed("akun:a")
	c := reserve(t, l, "akun:a", "ip:3")
	if r, ok := l.Reserve("akun:a", "ip:4"); ok {
		r.Release()
		t.Fatal("sukses tidak boleh melepas reservasi request lain")
	}
	b.Fail()
	c.Release()
	d := reserve(t, l, "akun:a", "ip:4")
	if r, ok := l.Reserve("akun:a", "ip:5"); ok {
		r.Release()
		t.Fatal("kegagalan request yang selesai belakangan harus tetap dihitung")
	}
	d.Release()
}

func TestRateReservationExpiryPreservesInFlightCapacity(t *testing.T) {
	now := time.Date(2026, 12, 18, 0, 0, 0, 0, time.UTC)
	l := NewRateLimiter(1, time.Minute)
	l.now = func() time.Time { return now }
	a := reserve(t, l, "akun:a", "ip:1")
	now = now.Add(time.Minute)
	if r, ok := l.Reserve("akun:a", "ip:2"); ok {
		r.Release()
		t.Fatal("request aktif tidak boleh hilang saat jendela berganti")
	}
	a.Fail()
	if !l.Exceeded("akun:a") {
		t.Fatal("kegagalan yang baru selesai harus tercatat")
	}
	now = now.Add(time.Minute)
	reserve(t, l, "akun:a", "ip:2").Release()
}

func TestRateReservationFinishIsIdempotent(t *testing.T) {
	l := NewRateLimiter(2, time.Minute)
	a := reserve(t, l, "akun:a", "ip:1")
	b := reserve(t, l, "akun:a", "ip:2")
	a.Fail()
	a.Fail()
	a.Succeed("akun:a")
	a.Release()
	if !l.Exceeded("akun:a") {
		t.Fatal("penyelesaian ganda tidak boleh melepas atau mereset request lain")
	}
	b.Release()
	reserve(t, l, "akun:a", "ip:3").Release()
	var nilReservation *RateReservation
	nilReservation.Release()
	nilReservation.Fail()
	nilReservation.Succeed("akun:a")
}

func TestRateReservationDeduplicatesKeysAndPreservesPendingOnReset(t *testing.T) {
	l := NewRateLimiter(1, time.Minute)
	a := reserve(t, l, "akun:a", "akun:a")
	l.Reset("akun:a")
	if !l.Exceeded("akun:a") {
		t.Fatal("Reset tidak boleh menghapus request aktif")
	}
	a.Release()
	reserve(t, l, "akun:a").Fail()
	if !l.Exceeded("akun:a") {
		t.Fatal("key berulang hanya boleh menyumbang satu kegagalan")
	}
}

func TestRateLimiterAllowAndResetWithoutReservations(t *testing.T) {
	now := time.Date(2026, 12, 18, 0, 0, 0, 0, time.UTC)
	l := NewRateLimiter(2, time.Minute)
	l.now = func() time.Time { return now }
	if !l.Allow("ip:1") || !l.Allow("ip:1") || l.Allow("ip:1") {
		t.Fatal("Allow harus tetap membatasi dua request per jendela")
	}
	now = now.Add(time.Minute)
	if !l.Allow("ip:1") {
		t.Fatal("jatah harus tersedia kembali saat jendela berakhir")
	}
	l.Reset("ip:1")
	if l.Exceeded("ip:1") {
		t.Fatal("Reset harus menghapus hitungan tanpa reservasi")
	}
}
