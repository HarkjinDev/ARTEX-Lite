// Package obstrace implements ARTEX Lite's lightweight, zero-dependency,
// in-process OpenTelemetry-compatible span/trace recorder.
//
// Design principles:
//  1. Zero external sidecars (no agentgateway or OTel Collector required).
//  2. W3C Trace Context format (32-hex trace_id, 16-hex span_id) and OpenTelemetry
//     GenAI semantic convention attribute names.
//  3. Strict isolation: recording failures are swallowed so observability never
//     interferes with Guardrail enforcement or agent execution.
package obstrace

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"sync"
	"sync/atomic"
	"time"

	"github.com/Autumn-27/artex/db"
)

type traceCtxKey struct{}

// TraceContext carries the active W3C trace/span correlation through Go contexts.
type TraceContext struct {
	TraceID      string
	ParentSpanID string
	TaskID       int64
	IntentID     int64
	SessionID    string
	AgentLane    string
}

var (
	recMu    sync.RWMutex
	recorder func(db.ObsSpan) error
	enabled  atomic.Bool
)

func init() {
	enabled.Store(true)
}

// SetEnabled toggles span recording on or off at runtime.
// Disabling never affects Guardrail enforcement or guardrail_audit.
func SetEnabled(on bool) {
	enabled.Store(on)
}

// Enabled reports whether native span collection is currently active.
func Enabled() bool {
	return enabled.Load()
}

// SetRecorder registers the persistent span sink (called once at server startup).
func SetRecorder(fn func(db.ObsSpan) error) {
	recMu.Lock()
	recorder = fn
	recMu.Unlock()
}

// Record persists one completed span (best-effort; no-op when unconfigured or disabled).
func Record(s db.ObsSpan) {
	if !enabled.Load() {
		return
	}
	recMu.RLock()
	fn := recorder
	recMu.RUnlock()
	if fn != nil {
		_ = fn(s)
	}
	enqueueOTLP(s)
}

// NewSpanID returns a random 16-hex W3C span identifier.
func NewSpanID() string {
	var b [8]byte
	_, _ = rand.Read(b[:])
	return hex.EncodeToString(b[:])
}

// NewTraceID returns a random 32-hex W3C trace identifier.
func NewTraceID() string {
	var b [16]byte
	_, _ = rand.Read(b[:])
	return hex.EncodeToString(b[:])
}

// TaskTraceID returns a deterministic 32-hex W3C trace ID for a task so all
// goals/planner/worker/mainagent runs for the same task share one unified trace.
func TaskTraceID(taskID int64) string {
	sum := sha256.Sum256([]byte(fmt.Sprintf("artex-lite-task-%d", taskID)))
	return hex.EncodeToString(sum[:16])
}

// SessionTraceID returns a deterministic 32-hex W3C trace ID for a standalone chat session.
func SessionTraceID(sessionID string) string {
	sum := sha256.Sum256([]byte("artex-lite-session-" + sessionID))
	return hex.EncodeToString(sum[:16])
}

// WithTrace attaches tc to ctx.
func WithTrace(ctx context.Context, tc TraceContext) context.Context {
	return context.WithValue(ctx, traceCtxKey{}, tc)
}

// FromContext returns the active TraceContext from ctx, if any.
func FromContext(ctx context.Context) (TraceContext, bool) {
	if ctx == nil {
		return TraceContext{}, false
	}
	tc, ok := ctx.Value(traceCtxKey{}).(TraceContext)
	return tc, ok
}

// SpanInput configures a newly started span.
type SpanInput struct {
	TraceID   string
	TaskID    int64
	IntentID  int64
	SessionID string
	AgentLane string
	Kind      string // task|agent|llm|tool|mcp|skill|guardrail
	Name      string
	Attrs     map[string]any
}

// StartSpan starts a child span under any active TraceContext on ctx, returning
// a derived context carrying this span as the new parent and an end callback.
func StartSpan(ctx context.Context, in SpanInput) (context.Context, func(status string, extra map[string]any)) {
	parent, hasParent := FromContext(ctx)
	traceID := in.TraceID
	parentSpanID := ""
	taskID := in.TaskID
	intentID := in.IntentID
	sessionID := in.SessionID
	lane := in.AgentLane

	if hasParent {
		if traceID == "" {
			traceID = parent.TraceID
		}
		parentSpanID = parent.ParentSpanID
		if taskID == 0 {
			taskID = parent.TaskID
		}
		if intentID == 0 {
			intentID = parent.IntentID
		}
		if sessionID == "" {
			sessionID = parent.SessionID
		}
		if lane == "" {
			lane = parent.AgentLane
		}
	}
	if traceID == "" {
		switch {
		case taskID > 0:
			traceID = TaskTraceID(taskID)
		case sessionID != "":
			traceID = SessionTraceID(sessionID)
		default:
			traceID = NewTraceID()
		}
	}
	spanID := NewSpanID()
	start := time.Now().UTC()

	child := WithTrace(ctx, TraceContext{
		TraceID:      traceID,
		ParentSpanID: spanID,
		TaskID:       taskID,
		IntentID:     intentID,
		SessionID:    sessionID,
		AgentLane:    lane,
	})

	var once sync.Once
	end := func(status string, extra map[string]any) {
		once.Do(func() {
			now := time.Now().UTC()
			if status == "" {
				status = "ok"
			}
			merged := map[string]any{}
			for k, v := range in.Attrs {
				merged[k] = v
			}
			for k, v := range extra {
				merged[k] = v
			}
			var raw json.RawMessage
			if len(merged) > 0 {
				if b, err := json.Marshal(merged); err == nil {
					raw = b
				}
			}
			Record(db.ObsSpan{
				TraceID:      traceID,
				SpanID:       spanID,
				ParentSpanID: parentSpanID,
				TaskID:       taskID,
				IntentID:     intentID,
				SessionID:    sessionID,
				AgentLane:    lane,
				Kind:         in.Kind,
				Name:         in.Name,
				Status:       status,
				StartTS:      start,
				EndTS:        now,
				DurationMS:   int(max(0, now.Sub(start).Milliseconds())),
				Attrs:        raw,
			})
		})
	}
	return child, end
}

// RecordInstant emits a completed span with known start/end timestamps (used for
// LLM calls or guardrail blocks where start/latency are already known).
func RecordInstant(ctx context.Context, in SpanInput, start, end time.Time, status string) {
	parent, hasParent := FromContext(ctx)
	traceID := in.TraceID
	parentSpanID := ""
	taskID := in.TaskID
	intentID := in.IntentID
	sessionID := in.SessionID
	lane := in.AgentLane
	if hasParent {
		if traceID == "" {
			traceID = parent.TraceID
		}
		parentSpanID = parent.ParentSpanID
		if taskID == 0 {
			taskID = parent.TaskID
		}
		if intentID == 0 {
			intentID = parent.IntentID
		}
		if sessionID == "" {
			sessionID = parent.SessionID
		}
		if lane == "" {
			lane = parent.AgentLane
		}
	}
	if traceID == "" {
		switch {
		case taskID > 0:
			traceID = TaskTraceID(taskID)
		case sessionID != "":
			traceID = SessionTraceID(sessionID)
		default:
			traceID = NewTraceID()
		}
	}
	if end.Before(start) {
		end = start
	}
	if status == "" {
		status = "ok"
	}
	var raw json.RawMessage
	if len(in.Attrs) > 0 {
		if b, err := json.Marshal(in.Attrs); err == nil {
			raw = b
		}
	}
	Record(db.ObsSpan{
		TraceID:      traceID,
		SpanID:       NewSpanID(),
		ParentSpanID: parentSpanID,
		TaskID:       taskID,
		IntentID:     intentID,
		SessionID:    sessionID,
		AgentLane:    lane,
		Kind:         in.Kind,
		Name:         in.Name,
		Status:       status,
		StartTS:      start.UTC(),
		EndTS:        end.UTC(),
		DurationMS:   int(max(0, end.Sub(start).Milliseconds())),
		Attrs:        raw,
	})
}
