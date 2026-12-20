package obstrace

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/Autumn-27/artex/db"
)

func TestBuildOTLPPayloadAndTestEndpoint(t *testing.T) {
	var received map[string]any
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Content-Type") != "application/json" {
			t.Errorf("unexpected content-type: %s", r.Header.Get("Content-Type"))
		}
		if err := json.NewDecoder(r.Body).Decode(&received); err != nil {
			t.Errorf("decode otlp json: %v", err)
		}
		w.WriteHeader(http.StatusOK)
	}))
	defer srv.Close()

	_, err := TestOTLPEndpoint(context.Background(), srv.URL)
	if err != nil {
		t.Fatalf("TestOTLPEndpoint failed: %v", err)
	}
	rs, ok := received["resourceSpans"].([]any)
	if !ok || len(rs) != 1 {
		t.Fatalf("expected 1 resourceSpan, got %#v", received)
	}
}

func TestEnabledToggleSkipsRecording(t *testing.T) {
	var count int
	SetRecorder(func(s db.ObsSpan) error {
		count++
		return nil
	})
	defer func() {
		SetEnabled(true)
		SetRecorder(nil)
	}()

	SetEnabled(false)
	RecordInstant(context.Background(), SpanInput{Kind: "llm", Name: "skipped"}, time.Now(), time.Now(), "ok")
	if count != 0 {
		t.Fatalf("expected 0 spans when disabled, got %d", count)
	}

	SetEnabled(true)
	RecordInstant(context.Background(), SpanInput{Kind: "llm", Name: "recorded"}, time.Now(), time.Now(), "ok")
	if count != 1 {
		t.Fatalf("expected 1 span when enabled, got %d", count)
	}
}
