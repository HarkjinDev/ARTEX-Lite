package obstrace

import (
	"context"
	"encoding/json"
	"testing"
	"time"

	"github.com/Autumn-27/artex/db"
)

func TestNestedSpanPropagationAndTaskTraceID(t *testing.T) {
	var recorded []db.ObsSpan
	SetRecorder(func(s db.ObsSpan) error {
		recorded = append(recorded, s)
		return nil
	})
	defer SetRecorder(nil)

	tid := TaskTraceID(42)
	if len(tid) != 32 {
		t.Fatalf("expected 32-hex W3C trace id, got %q (%d)", tid, len(tid))
	}

	parentCtx, endAgent := StartSpan(context.Background(), SpanInput{
		TaskID:    42,
		IntentID:  7,
		AgentLane: "worker",
		Kind:      "agent",
		Name:      "Worker · intent #7",
	})
	now := time.Now().UTC()
	RecordInstant(parentCtx, SpanInput{
		Kind: "llm",
		Name: "LLM · gemma4:e2b",
		Attrs: map[string]any{
			"gen_ai.request.model":       "gemma4:e2b",
			"gen_ai.usage.input_tokens":  1200,
			"gen_ai.usage.output_tokens": 250,
		},
	}, now.Add(-300*time.Millisecond), now, "ok")
	endAgent("ok", nil)

	if len(recorded) != 2 {
		t.Fatalf("expected 2 spans, got %d", len(recorded))
	}
	llmSpan, agentSpan := recorded[0], recorded[1]
	if llmSpan.TraceID != tid || agentSpan.TraceID != tid {
		t.Fatalf("trace ids did not match TaskTraceID: %q vs %q", llmSpan.TraceID, agentSpan.TraceID)
	}
	if llmSpan.ParentSpanID != agentSpan.SpanID {
		t.Fatalf("expected llm span parent %q to equal agent span %q", llmSpan.ParentSpanID, agentSpan.SpanID)
	}
	if llmSpan.TaskID != 42 || llmSpan.IntentID != 7 || llmSpan.AgentLane != "worker" {
		t.Fatalf("expected inherited metadata, got %+v", llmSpan)
	}
	var attrs map[string]any
	if err := json.Unmarshal(llmSpan.Attrs, &attrs); err != nil || attrs["gen_ai.request.model"] != "gemma4:e2b" {
		t.Fatalf("unexpected llm attrs: %s (%v)", string(llmSpan.Attrs), err)
	}
}
