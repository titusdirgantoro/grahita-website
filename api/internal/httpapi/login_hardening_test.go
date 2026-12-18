package httpapi

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/grahita/portal/api/internal/auth"
	"github.com/grahita/portal/api/internal/platform/httpx"
)

func attachRouterCSRF(t *testing.T, handler http.Handler, req *http.Request) {
	t.Helper()
	bootstrap := httptest.NewRequest(http.MethodGet, "https://"+req.Host+"/api/v1/meta", nil)
	resp := httptest.NewRecorder()
	handler.ServeHTTP(resp, bootstrap)
	for _, c := range resp.Result().Cookies() {
		if c.Name == httpx.CSRFCookieName {
			req.AddCookie(c)
			req.Header.Set(httpx.CSRFHeader, c.Value)
			return
		}
	}
	t.Fatal("bootstrap tidak menerbitkan CSRF")
}

func TestLoginRequiresCSRFJSONAndSameOrigin(t *testing.T) {
	for _, tc := range []struct {
		name, media, origin, site, csrf string
		status                          int
	}{
		{"tanpa CSRF", "application/json", "", "", "none", 403},
		{"CSRF berbeda", "application/json", "", "", "wrong", 403},
		{"form text plain", "text/plain", "", "", "valid", 415},
		{"Origin asing", "application/json", "https://attacker.example", "", "valid", 403},
		{"subdomain asing", "application/json", "https://other.example.test", "same-site", "valid", 403},
		{"metadata lintas situs", "application/json", "", "cross-site", "valid", 403},
		{"JSON normal", "application/json; charset=utf-8", "same", "same-origin", "valid", 200},
		{"klien bertoken tanpa Origin", "application/json", "", "", "valid", 200},
	} {
		t.Run(tc.name, func(t *testing.T) {
			as := newAuthServer(t, nil)
			hash, err := auth.HashPassword("Dummy1234=")
			if err != nil {
				t.Fatal(err)
			}
			as.store.PutAdmin(auth.Credentials{UserID: "attacker", Kind: auth.KindAdmin, Role: auth.RoleManager, Email: "attacker@example.test", PasswordHash: hash, Active: true})
			host := testConfig().AdminHost
			req := httptest.NewRequest(http.MethodPost, "https://"+host+"/api/v1/auth/login", strings.NewReader(`{"email":"attacker@example.test","password":"Dummy1234="}`))
			req.Header.Set("Content-Type", tc.media)
			if tc.csrf != "none" {
				attachRouterCSRF(t, as.router, req)
			}
			if tc.csrf == "wrong" {
				req.Header.Set(httpx.CSRFHeader, "berbeda")
			}
			origin := tc.origin
			if origin == "same" {
				origin = "https://" + host
			}
			req.Header.Set("Origin", origin)
			req.Header.Set("Sec-Fetch-Site", tc.site)
			resp := httptest.NewRecorder()
			as.router.ServeHTTP(resp, req)
			if resp.Code != tc.status {
				t.Fatalf("status %d, ingin %d: %s", resp.Code, tc.status, resp.Body)
			}
			if tc.status != http.StatusOK {
				if as.store.SessionCount() != 0 {
					t.Fatal("request ditolak tidak boleh membuat sesi")
				}
				for _, c := range resp.Result().Cookies() {
					if c.Name == testConfig().CookieName {
						t.Fatal("request ditolak menerbitkan sesi")
					}
				}
			}
		})
	}
}
