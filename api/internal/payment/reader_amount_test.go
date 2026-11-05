package payment

import (
	"context"
	"encoding/json"
	"github.com/grahita/portal/api/internal/settings"
	"math"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestParseNominalRupiah(t *testing.T) {
	valid := map[string]int64{
		"IDR 83,000,000.00": 83000000, "Rp10.000.000": 10000000,
		"Rp83.000.000,00": 83000000, "83,000,000": 83000000,
		"Rp. 1.250.000,00": 1250000, "IDR 1,250,000.00": 1250000,
		"1250000": 1250000, "1250000.00": 1250000, "1250000,00": 1250000,
		"1.000": 1000, "1,000": 1000, "0.00": 0, "Rp0": 0,
		"  Rp\u00a010.000.000  ": 10000000, "9223372036854775807": math.MaxInt64,
	}
	for input, want := range valid {
		t.Run(input, func(t *testing.T) {
			got, ok := parseNominalRupiah(input)
			if !ok || got != want {
				t.Fatalf("got %d/%v, want %d", got, ok, want)
			}
		})
	}
	for _, input := range []string{"", "null", "83,00,000.00", "83.000.00", "83,000,000.50", "Rp83.000.000,50", "1.2", "1,2", "1.2345", "1e6", "NaN", "+1000", "-1000", "(1000)", "Rp10.000 Rp20.000", "83 000 000", "83,000.000,00", "USD 100.00", "10 juta", "9223372036854775808", strings.Repeat("0", 129)} {
		t.Run("reject "+input, func(t *testing.T) {
			if n, ok := parseNominalRupiah(input); ok {
				t.Fatalf("accepted %q as %d", input, n)
			}
		})
	}
}

func TestGeminiTranscribedAmountAndReviewGuards(t *testing.T) {
	cases := []struct {
		name, response string
		amount         *int64
		confidence     float64
	}{
		{"BCA decimal", `{"nominal_teks":"IDR 83,000,000.00","nominal_teks_rincian":"IDR 83,000,000.00","keyakinan":0.96}`, amountPtr(83000000), 0.96},
		{"BRI grouping", `{"nominal_teks":"Rp10.000.000","nominal_teks_rincian":"Rp10.000.000","keyakinan":0.9}`, amountPtr(10000000), 0.9},
		{"optional detail", `{"nominal_teks":"Rp10.000.000","nominal_teks_rincian":null,"keyakinan":0.9}`, amountPtr(10000000), 0.9},
		{"mismatched detail", `{"nominal_teks":"Rp10.000.000","nominal_teks_rincian":"Rp100.000.000","keyakinan":1}`, nil, 1},
		{"malformed detail", `{"nominal_teks":"Rp10.000.000","nominal_teks_rincian":"Rp10.00.000","keyakinan":1}`, nil, 1},
		{"fractional amount", `{"nominal_teks":"IDR 83,000,000.50","keyakinan":1}`, nil, 1},
		{"legacy numeric has no fallback", `{"nominal":8300000000,"keyakinan":1}`, nil, 1},
		{"never trust generated numeric", `{"nominal":8300000000,"nominal_teks":"IDR 83,000,000.00","keyakinan":0.96}`, amountPtr(83000000), 0.96},
		{"invalid confidence", `{"nominal_teks":"IDR 83,000,000.00","keyakinan":1.9}`, amountPtr(83000000), 0},
		{"negative confidence", `{"nominal_teks":"Rp10.000.000","keyakinan":-0.5}`, amountPtr(10000000), 0},
		{"missing confidence", `{"nominal_teks":"Rp10.000.000"}`, amountPtr(10000000), 0},
		{"below threshold stays below", `{"nominal_teks":"Rp10.000.000","keyakinan":0.89999}`, amountPtr(10000000), 0.899},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				var request geminiRequest
				if err := json.NewDecoder(r.Body).Decode(&request); err != nil {
					t.Error(err)
				}
				prompt := request.Contents[0].Parts[1].Text
				if !strings.Contains(prompt, "nominal_teks") || !strings.Contains(prompt, "PERSIS") {
					t.Error("transcription contract not requested")
				}
				_ = json.NewEncoder(w).Encode(map[string]any{"candidates": []any{map[string]any{"content": map[string]any{"parts": []any{map[string]string{"text": tc.response}}}}}})
			}))
			defer srv.Close()
			reader := NewGeminiReader(GeminiConfig{Keys: geminiTestKey("test-key"), BaseURL: srv.URL, HTTP: srv.Client()})
			got, err := reader.Read(context.Background(), ReadInput{Content: []byte("fixture"), MimeType: MimeJPEG})
			if err != nil {
				t.Fatal(err)
			}
			if (got.Nominal == nil) != (tc.amount == nil) || (got.Nominal != nil && *got.Nominal != *tc.amount) {
				t.Fatalf("nominal=%v expected=%v", got.Nominal, tc.amount)
			}
			if got.Confidence != tc.confidence {
				t.Fatalf("confidence=%v expected=%v", got.Confidence, tc.confidence)
			}
			if string(got.Raw) != tc.response {
				t.Error("raw transcription must be retained for audit")
			}
			if tc.amount == nil || tc.confidence < 0.9 {
				result := Nilai(83000000, time.Now(), []PembacaanBukti{{Nominal: got.Nominal, Confidence: got.Confidence}}, nil, settings.AISettings{MinKeyakinan: 0.9})
				if result.Hasil != VerifPerluReview || result.Alasan != AlasanTidakTerbaca {
					t.Fatalf("unsafe result did not go to review: %+v", result)
				}
			}
		})
	}
}
func amountPtr(n int64) *int64 { return &n }
func TestInvalidConfidenceNeverBecomesCertain(t *testing.T) {
	for _, f := range []float64{math.NaN(), math.Inf(1), math.Inf(-1), -0.1, 1.9} {
		if batasiKeyakinan(f) != 0 {
			t.Errorf("invalid %v must be zero", f)
		}
	}
}
