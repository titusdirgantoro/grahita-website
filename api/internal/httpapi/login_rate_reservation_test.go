package httpapi

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/grahita/portal/api/internal/auth"
	"github.com/grahita/portal/api/internal/platform/clock"
	"github.com/grahita/portal/api/internal/platform/httpx"
)

type blockedLoginUsers struct {
	*auth.Memory
	entered chan struct{}
	release <-chan struct{}
	calls   atomic.Int32
}

func (u *blockedLoginUsers) AdminByEmail(ctx context.Context, email string) (auth.Credentials, error) {
	u.calls.Add(1)
	select {
	case u.entered <- struct{}{}:
	default:
	}
	select {
	case <-u.release:
		return u.Memory.AdminByEmail(ctx, email)
	case <-ctx.Done():
		return auth.Credentials{}, ctx.Err()
	}
}

func rateLoginRequest(t *testing.T, router http.Handler, email, password, ip string) *http.Request {
	t.Helper()
	req := httptest.NewRequest(http.MethodPost, "https://"+testConfig().AdminHost+"/api/v1/auth/login",
		strings.NewReader(`{"email":"`+email+`","password":"`+password+`"}`))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Forwarded-For", ip)
	attachRouterCSRF(t, router, req)
	return req
}

func TestLoginReservesLastSlotBeforeCheckingCredentials(t *testing.T) {
	for _, boundary := range []string{"account", "ip"} {
		t.Run(boundary, func(t *testing.T) {
			release := make(chan struct{})
			defer close(release)
			users := &blockedLoginUsers{Memory: auth.NewMemory(), entered: make(chan struct{}, 2), release: release}
			limiter := httpx.NewRateLimiter(5, 15*time.Minute)
			firstEmail, secondEmail := "first@example.test", "first@example.test"
			firstIP, secondIP := "198.51.100.1", "198.51.100.2"
			key := loginAccountKey(firstEmail)
			if boundary == "ip" {
				secondEmail, secondIP, key = "second@example.test", firstIP, "ip:"+firstIP
			}
			for i := 0; i < 4; i++ {
				limiter.Allow(key)
			}
			router := NewRouter(Deps{
				Config: testConfig(), LoginLimiter: limiter,
				Auth: auth.NewService(users, users.Memory, users.Memory, clock.System(), time.Hour, 24*time.Hour),
			})
			ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
			defer cancel()
			first := rateLoginRequest(t, router, firstEmail, "wrong-password", firstIP).WithContext(ctx)
			second := rateLoginRequest(t, router, secondEmail, "wrong-password", secondIP).WithContext(ctx)
			firstResponse, secondResponse := httptest.NewRecorder(), httptest.NewRecorder()
			firstDone, secondDone := make(chan struct{}), make(chan struct{})
			go func() { router.ServeHTTP(firstResponse, first); close(firstDone) }()
			select {
			case <-users.entered:
			case <-ctx.Done():
				t.Fatal("request pertama tidak mencapai pemeriksaan kredensial")
			}
			go func() { router.ServeHTTP(secondResponse, second); close(secondDone) }()
			select {
			case <-secondDone:
			case <-ctx.Done():
				t.Fatal("request kedua harus ditolak selagi pemeriksaan pertama ditahan")
			}
			if secondResponse.Code != http.StatusTooManyRequests {
				t.Fatalf("request bersamaan harus 429, dapat %d: %s", secondResponse.Code, secondResponse.Body)
			}
			if users.calls.Load() != 1 {
				t.Fatal("request yang ditolak tidak boleh memeriksa kredensial")
			}
			if len(secondResponse.Result().Cookies()) != 0 {
				t.Fatal("request yang ditolak tidak boleh menerbitkan sesi")
			}
			// Lepas request pertama; hanya satu verifikasi kredensial yang dijalankan.
			select {
			case release <- struct{}{}:
			case <-ctx.Done():
				t.Fatal("request pertama sudah berakhir sebelum gate dilepas")
			}
			select {
			case <-firstDone:
			case <-ctx.Done():
				t.Fatal("request pertama tidak selesai")
			}
			if firstResponse.Code != http.StatusUnauthorized {
				t.Fatalf("kredensial salah harus 401, dapat %d", firstResponse.Code)
			}
			if !limiter.Exceeded(key) {
				t.Fatal("kegagalan kelima harus tetap memenuhi batas")
			}
		})
	}
}

func TestLoginSuccessReleasesSlotAndKeepsIPFailures(t *testing.T) {
	as := newAuthServer(t, nil)
	account, ip := loginAccountKey("budi@example.test"), "ip:198.51.100.10"
	for i := 0; i < 4; i++ {
		as.loginLimit.Allow(account)
		as.loginLimit.Allow(ip)
	}
	resp := httptest.NewRecorder()
	as.router.ServeHTTP(resp, rateLoginRequest(t, as.router, "budi@example.test", "rahasia123", "198.51.100.10"))
	if resp.Code != http.StatusOK {
		t.Fatalf("slot kelima untuk kredensial benar harus 200: %d %s", resp.Code, resp.Body)
	}
	if as.loginLimit.Exceeded(account) {
		t.Fatal("login sukses harus membersihkan kegagalan akun")
	}
	if !as.loginLimit.Allow(ip) || !as.loginLimit.Exceeded(ip) {
		t.Fatal("login sukses harus melepas slot tanpa menghapus empat kegagalan IP")
	}
}
