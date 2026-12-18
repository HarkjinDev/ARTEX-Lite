package server

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/Autumn-27/artex/db"
	"github.com/Autumn-27/artex/liteguard"
)

func newLiteTestServerNoDB() *Server {
	return &Server{
		m: &Manager{tasks: map[string]*Task{}},
	}
}

func TestLiteLoopbackNoAuthAndDisabledExternalRoutes(t *testing.T) {
	srv := newLiteTestServerNoDB()
	h := srv.Handler()

	// 1. /api/health works without auth and reports artex-lite mode without update check.
	req := httptest.NewRequest(http.MethodGet, "http://127.0.0.1:8787/api/health", nil)
	req.RemoteAddr = "127.0.0.1:54321"
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != 200 {
		t.Fatalf("GET /api/health status=%d body=%s", rec.Code, rec.Body.String())
	}
	var health map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &health); err != nil {
		t.Fatalf("decode health: %v", err)
	}
	if health["service"] != "artex-lite" || health["mode"] != "lite-local" {
		t.Fatalf("unexpected health body: %+v", health)
	}
	if _, hasLatest := health["latest_version"]; hasLatest {
		t.Fatalf("external update check must not emit latest_version: %+v", health)
	}

	// 2. /api/auth/status reports auth_disabled=true; /api/auth/login returns 410 Gone.
	req = httptest.NewRequest(http.MethodGet, "http://127.0.0.1:8787/api/auth/status", nil)
	req.RemoteAddr = "127.0.0.1:54321"
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != 200 || !strings.Contains(rec.Body.String(), `"auth_disabled":true`) {
		t.Fatalf("GET /api/auth/status status=%d body=%s", rec.Code, rec.Body.String())
	}

	for _, authPath := range []string{"/api/auth/login", "/api/auth/init", "/api/auth/change-password"} {
		req = httptest.NewRequest(http.MethodPost, "http://127.0.0.1:8787"+authPath, strings.NewReader(`{}`))
		req.RemoteAddr = "127.0.0.1:54321"
		rec = httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		if rec.Code != 410 {
			t.Fatalf("POST %s status=%d, want 410", authPath, rec.Code)
		}
	}

	// 3. Non-loopback host + non-loopback remote address is rejected with 403.
	req = httptest.NewRequest(http.MethodGet, "http://evil.example.com:8787/api/health", nil)
	req.RemoteAddr = "203.0.113.10:54321"
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != 403 {
		t.Fatalf("non-loopback request status=%d, want 403", rec.Code)
	}

	// 4. Disabled external features return 403.
	disabledCalls := []struct {
		method string
		path   string
		body   string
	}{
		{http.MethodGet, "/api/sync/scopesentry/status", ""},
		{http.MethodPost, "/api/sync/scopesentry/sync", `{}`},
		{http.MethodPost, "/api/notify/channels", `{}`},
		{http.MethodPost, "/api/notify/channels/1/test", `{}`},
		{http.MethodPost, "/api/notify/deliveries/1/retry", `{}`},
		{http.MethodPut, "/api/settings", `{"web_search_enabled":true}`},
		{http.MethodPut, "/api/settings", `{"notify_enabled":true}`},
		{http.MethodPost, "/api/settings/web-search/test", `{}`},
	}
	for _, tc := range disabledCalls {
		req = httptest.NewRequest(tc.method, "http://127.0.0.1:8787"+tc.path, strings.NewReader(tc.body))
		req.RemoteAddr = "127.0.0.1:54321"
		rec = httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		if rec.Code != 403 {
			t.Fatalf("%s %s status=%d, want 403 (body=%s)", tc.method, tc.path, rec.Code, rec.Body.String())
		}
	}

	// 5. Update check is permanently disabled.
	if updateCheckEnabled() {
		t.Fatal("updateCheckEnabled() must always be false in ARTEX Lite")
	}
	if got := updates.newerVersion(context.Background(), time.Now(), "v0.1.0"); got != "" {
		t.Fatalf("newerVersion()=%q, want empty", got)
	}
}

func TestLiteGuardrailPolicyAndAuditAPI(t *testing.T) {
	dsn, _, err := db.DSN()
	if err != nil {
		t.Skip("no PostgreSQL DSN configured")
	}
	pg, err := db.Open(dsn)
	if err != nil {
		t.Skipf("open PostgreSQL: %v", err)
	}
	defer pg.Close()

	srv := &Server{
		m: &Manager{pg: pg, tasks: map[string]*Task{}},
	}
	h := srv.Handler()

	// 1. GET /api/guardrail/policy without any auth header.
	req := httptest.NewRequest(http.MethodGet, "http://127.0.0.1:8787/api/guardrail/policy", nil)
	req.RemoteAddr = "127.0.0.1:54321"
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != 200 {
		t.Fatalf("GET /api/guardrail/policy status=%d body=%s", rec.Code, rec.Body.String())
	}

	// 2. PUT /api/guardrail/policy trying to disable hard boundaries -> forced true + audit recorded.
	body := `{"enforce_task_scope":false,"block_destructive_commands":false,"global_allowed_domains":["lab.local"],"global_allowed_cidrs":["10.0.0.0/24"],"global_allowed_ports":[80,443],"default_max_task_duration_sec":300}`
	req = httptest.NewRequest(http.MethodPut, "http://127.0.0.1:8787/api/guardrail/policy", strings.NewReader(body))
	req.RemoteAddr = "127.0.0.1:54321"
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != 200 {
		t.Fatalf("PUT /api/guardrail/policy status=%d body=%s", rec.Code, rec.Body.String())
	}
	var resp struct {
		Policy db.GuardrailPolicy `json:"policy"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
		t.Fatalf("decode policy response: %v", err)
	}
	if !resp.Policy.EnforceTaskScope || !resp.Policy.BlockDestructiveCommands || !resp.Policy.AuditAllEvents {
		t.Fatalf("hard boundaries must remain true: %+v", resp.Policy)
	}

	// 3. Trigger a real harness evaluation against the PG store and verify GET /api/guardrail/audit.
	harness := liteguard.NewHarness(liteguard.NewDBStore(pg), 42)
	if blocked, _ := harness.EvaluateToolCall(context.Background(), "WebFetch", []byte(`{"url":"https://outside.invalid/"}`)); !blocked {
		t.Fatal("expected outside.invalid to be blocked by harness")
	}

	req = httptest.NewRequest(http.MethodGet, "http://127.0.0.1:8787/api/guardrail/audit?task_id=42", nil)
	req.RemoteAddr = "127.0.0.1:54321"
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != 200 {
		t.Fatalf("GET /api/guardrail/audit status=%d body=%s", rec.Code, rec.Body.String())
	}
	var page db.GuardrailAuditPage
	if err := json.Unmarshal(rec.Body.Bytes(), &page); err != nil {
		t.Fatalf("decode audit page: %v", err)
	}
	if page.Total < 1 || page.BlockCount < 1 || page.Items[0].RuleID != liteguard.RuleHardScopeViolation {
		t.Fatalf("unexpected audit page for task 42: %+v", page)
	}
}
