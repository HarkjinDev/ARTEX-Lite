package server

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/Autumn-27/artex/agent"
)

func TestOpenRouterConfigFromAndEnv(t *testing.T) {
	c := agent.ConfigFrom("openrouter", "", "", "sk-or-v1-test", "")
	if c.Format != agent.FormatOpenRouter {
		t.Fatalf("format=%q want %q", c.Format, agent.FormatOpenRouter)
	}
	if c.Provider() != "openrouter" {
		t.Fatalf("provider=%q want openrouter", c.Provider())
	}
	if !c.NeedsAPIKey() {
		t.Fatalf("openrouter must require an API key")
	}
	if c.BaseURL != agent.DefaultOpenRouterBaseURL {
		t.Fatalf("baseURL=%q want %q", c.BaseURL, agent.DefaultOpenRouterBaseURL)
	}
	if c.Model == "" {
		t.Fatalf("expected non-empty default model")
	}

	stripped := agent.ConfigFrom("openrouter", "openai/gpt-4o-mini", "https://openrouter.ai/api/v1/chat/completions", "sk-or-v1-test", "")
	if stripped.BaseURL != agent.DefaultOpenRouterBaseURL {
		t.Fatalf("stripped baseURL=%q want %q", stripped.BaseURL, agent.DefaultOpenRouterBaseURL)
	}

	if sameLLMEndpoint("openrouter", "", "openai", "") {
		t.Fatalf("openrouter and openai must not match as same endpoint")
	}
	if !sameLLMEndpoint("openrouter", "", "openrouter", "https://openrouter.ai/api/v1/chat/completions") {
		t.Fatalf("normalized openrouter endpoints should match")
	}

	t.Setenv("ARTEX_LLM_PROVIDER", "openrouter")
	t.Setenv("OPENROUTER_API_KEY", "sk-or-v1-env")
	t.Setenv("OPENAI_API_KEY", "")
	t.Setenv("ANTHROPIC_API_KEY", "")
	t.Setenv("ARTEX_LLM_BASE_URL", "")
	t.Setenv("ARTEX_LLM_MODEL", "qwen/qwen-2.5-72b-instruct")
	envCfg, ok := agent.FromEnv()
	if !ok {
		t.Fatalf("FromEnv returned ok=false")
	}
	if envCfg.Format != agent.FormatOpenRouter || envCfg.APIKey != "sk-or-v1-env" || envCfg.BaseURL != agent.DefaultOpenRouterBaseURL {
		t.Fatalf("unexpected FromEnv config: %+v", envCfg)
	}
}

func TestOpenRouterListModels(t *testing.T) {
	var gotPath, gotAuth string
	fake := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotPath = r.URL.Path
		gotAuth = r.Header.Get("Authorization")
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"data":[{"id":"anthropic/claude-sonnet-4"},{"id":"openai/gpt-4o-mini"}]}`))
	}))
	defer fake.Close()

	srv := &Server{m: &Manager{tasks: map[string]*Task{}}}
	body, _ := json.Marshal(map[string]any{
		"provider": "openrouter",
		"base_url": fake.URL + "/api/v1/chat/completions",
		"api_key":  "sk-or-v1-abc",
	})
	req := httptest.NewRequest(http.MethodPost, "http://127.0.0.1:8787/api/llm/models", bytes.NewReader(body))
	rec := httptest.NewRecorder()
	srv.pgListModels(rec, req)
	if rec.Code != 200 {
		t.Fatalf("status=%d body=%s", rec.Code, rec.Body.String())
	}
	if gotPath != "/api/v1/models" {
		t.Fatalf("path=%q want /api/v1/models", gotPath)
	}
	if gotAuth != "Bearer sk-or-v1-abc" {
		t.Fatalf("auth=%q want Bearer sk-or-v1-abc", gotAuth)
	}
	var resp struct {
		OK     bool     `json:"ok"`
		Models []string `json:"models"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
		t.Fatalf("unmarshal: %v", err)
	}
	if !resp.OK || len(resp.Models) != 2 {
		t.Fatalf("unexpected response: %+v", resp)
	}
}

func TestConnectionSendsNoTools(t *testing.T) {
	var sawTools bool
	fake := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body map[string]any
		_ = json.NewDecoder(r.Body).Decode(&body)
		if tools, ok := body["tools"]; ok && tools != nil {
			sawTools = true
		}
		if stream, _ := body["stream"].(bool); stream {
			w.Header().Set("Content-Type", "text/event-stream")
			_, _ = w.Write([]byte("data: {\"id\":\"c1\",\"object\":\"chat.completion.chunk\",\"choices\":[{\"index\":0,\"delta\":{\"role\":\"assistant\",\"content\":\"OK\"},\"finish_reason\":null}]}\n\n"))
			_, _ = w.Write([]byte("data: {\"id\":\"c1\",\"object\":\"chat.completion.chunk\",\"choices\":[{\"index\":0,\"delta\":{},\"finish_reason\":\"stop\"}]}\n\n"))
			_, _ = w.Write([]byte("data: [DONE]\n\n"))
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"id":"c1","object":"chat.completion","choices":[{"index":0,"message":{"role":"assistant","content":"OK"},"finish_reason":"stop"}]}`))
	}))
	defer fake.Close()

	for _, stream := range []bool{true, false} {
		cfg := agent.ConfigFrom("ollama", "gemma4:e2b", fake.URL+"/v1", "", "")
		cfg.Stream = stream
		_, reply, err := agent.TestConnection(t.Context(), cfg)
		if err != nil {
			t.Fatalf("stream=%v TestConnection failed: %v", stream, err)
		}
		if reply != "OK" {
			t.Fatalf("stream=%v reply=%q want OK", stream, reply)
		}
	}
	if sawTools {
		t.Fatalf("TestConnection must not send tool definitions on the wire")
	}
}
