package httpx

import (
	"net/http"
	"sync"
	"time"

	"github.com/grahita/portal/api/internal/platform/apierr"
)

// RateLimiter adalah pembatas laju sederhana berbasis jendela tetap.
//
// Dipakai untuk login, lupa password, validasi token, dan unggahan
// (Architecture.md §6). Karena hanya ada satu proses API, penyimpanan di
// memori cukup; bila kelak ada beberapa instance, ganti ke Redis.
type RateLimiter struct {
	mu      sync.Mutex
	limit   int
	window  time.Duration
	buckets map[string]*bucket
	now     func() time.Time
}

type bucket struct {
	count    int
	inFlight int
	reset    time.Time
}

// RateReservation menahan jatah beberapa key sampai hasil request diketahui.
// Satu reservasi hanya boleh diselesaikan sekali; Release aman dipakai defer.
type RateReservation struct {
	limiter *RateLimiter
	entries map[string]*bucket
	done    bool
}

// expireLocked mempertahankan request yang masih berjalan melewati pergantian
// jendela. Yang dibersihkan hanya hitungan kegagalan dari jendela sebelumnya.
func (l *RateLimiter) expireLocked(now time.Time) {
	for key, b := range l.buckets {
		if !now.Before(b.reset) {
			if b.inFlight == 0 {
				delete(l.buckets, key)
			} else {
				b.count = 0
				b.reset = now.Add(l.window)
			}
		}
	}
}

// Reserve memesan satu jatah pada seluruh key secara atomik. Bila salah satu
// penuh, tidak ada key yang ditambah. Request aktif ikut memakai kapasitas.
func (l *RateLimiter) Reserve(keys ...string) (*RateReservation, bool) {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := l.now()
	l.expireLocked(now)
	if l.limit <= 0 {
		return nil, false
	}
	for _, key := range keys {
		if b := l.buckets[key]; b != nil && b.count+b.inFlight >= l.limit {
			return nil, false
		}
	}
	r := &RateReservation{limiter: l, entries: make(map[string]*bucket, len(keys))}
	for _, key := range keys {
		if _, exists := r.entries[key]; exists {
			continue
		}
		b := l.buckets[key]
		if b == nil {
			b = &bucket{reset: now.Add(l.window)}
			l.buckets[key] = b
		}
		b.inFlight++
		r.entries[key] = b
	}
	return r, true
}

// Fail menyelesaikan request dan mencatat satu kegagalan pada setiap key.
func (r *RateReservation) Fail() { r.finish(true, "") }

// Succeed melepas request dan membersihkan kegagalan key akun yang dipesan.
// Key lain, termasuk IP dan reservasi request lain, tetap dipertahankan.
func (r *RateReservation) Succeed(accountKey string) { r.finish(false, accountKey) }

// Release melepas request tanpa mencatat kegagalan atau membersihkan key akun.
func (r *RateReservation) Release() { r.finish(false, "") }

func (r *RateReservation) finish(failed bool, resetKey string) {
	if r == nil {
		return
	}
	l := r.limiter
	l.mu.Lock()
	defer l.mu.Unlock()
	if r.done {
		return
	}
	r.done = true
	now := l.now()
	l.expireLocked(now)
	for key, b := range r.entries {
		b.inFlight--
		if failed {
			if b.count == 0 {
				b.reset = now.Add(l.window)
			}
			b.count++
		} else if resetKey != "" && key == resetKey {
			b.count = 0
			b.reset = now.Add(l.window)
		}
		if b.count == 0 && b.inFlight == 0 {
			delete(l.buckets, key)
		}
	}
}

// NewRateLimiter membuat limiter "limit request per window".
func NewRateLimiter(limit int, window time.Duration) *RateLimiter {
	return &RateLimiter{
		limit:   limit,
		window:  window,
		buckets: make(map[string]*bucket),
		now:     time.Now,
	}
}

// Allow mencatat satu percobaan untuk key dan melaporkan apakah masih diizinkan.
func (l *RateLimiter) Allow(key string) bool {
	l.mu.Lock()
	defer l.mu.Unlock()

	now := l.now()
	l.expireLocked(now)

	b, ok := l.buckets[key]
	if !ok {
		l.buckets[key] = &bucket{count: 1, reset: now.Add(l.window)}
		return true
	}
	if b.count+b.inFlight >= l.limit {
		return false
	}
	b.count++
	return true
}

// Exceeded melaporkan apakah key sudah mencapai batas TANPA menambah
// hitungan. Kapasitas mencakup kegagalan dan request yang masih memegang
// reservasi. Gunakan Reserve untuk pemeriksaan sekaligus pemesanan jatah.
func (l *RateLimiter) Exceeded(key string) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.expireLocked(l.now())
	b, ok := l.buckets[key]
	if !ok {
		return false
	}
	return b.count+b.inFlight >= l.limit
}

// Reset membersihkan hitungan key tanpa melepas reservasi request yang aktif.
func (l *RateLimiter) Reset(key string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if b := l.buckets[key]; b != nil && b.inFlight > 0 {
		b.count = 0
		b.reset = l.now().Add(l.window)
	} else {
		delete(l.buckets, key)
	}
}

// Middleware membatasi request per key yang dihasilkan keyFn.
func (l *RateLimiter) Middleware(keyFn func(*http.Request) string) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if !l.Allow(keyFn(r)) {
				Fail(w, r, apierr.RateLimited("Terlalu banyak percobaan. Coba lagi beberapa saat lagi."))
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}

// ByIP menandai limit per alamat IP; selalu dipakai bersama limit per akun.
func ByIP(r *http.Request) string { return "ip:" + ClientIP(r) }
