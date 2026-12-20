package obstrace

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/Autumn-27/artex/db"
)

// OTLPStatus reports runtime counters for the optional background OTLP/HTTP JSON exporter.
type OTLPStatus struct {
	Enabled   bool   `json:"enabled"`
	Endpoint  string `json:"endpoint"`
	Exported  int64  `json:"exported"`
	Dropped   int64  `json:"dropped"`
	LastError string `json:"last_error,omitempty"`
	LastSent  string `json:"last_sent,omitempty"`
}

type otlpExporter struct {
	mu       sync.RWMutex
	enabled  bool
	endpoint string
	lastErr  string
	lastSent time.Time
	exported atomic.Int64
	dropped  atomic.Int64
	ch       chan db.ObsSpan
	once     sync.Once
	client   *http.Client
}

var defaultOTLP = &otlpExporter{
	ch:     make(chan db.ObsSpan, 256),
	client: &http.Client{Timeout: 3 * time.Second},
}

// ConfigureOTLP updates the optional OTLP/HTTP JSON exporter target at runtime.
// When disabled or endpoint is empty, zero outbound network calls are made.
func ConfigureOTLP(enabled bool, endpoint string) {
	ep := strings.TrimSpace(endpoint)
	if ep == "" {
		enabled = false
	}
	defaultOTLP.mu.Lock()
	defaultOTLP.enabled = enabled
	defaultOTLP.endpoint = ep
	if !enabled {
		defaultOTLP.lastErr = ""
	}
	defaultOTLP.mu.Unlock()
	if enabled {
		defaultOTLP.once.Do(func() {
			go defaultOTLP.worker()
		})
	}
}

// GetOTLPStatus returns a snapshot of the OTLP exporter state.
func GetOTLPStatus() OTLPStatus {
	defaultOTLP.mu.RLock()
	defer defaultOTLP.mu.RUnlock()
	st := OTLPStatus{
		Enabled:   defaultOTLP.enabled,
		Endpoint:  defaultOTLP.endpoint,
		Exported:  defaultOTLP.exported.Load(),
		Dropped:   defaultOTLP.dropped.Load(),
		LastError: defaultOTLP.lastErr,
	}
	if !defaultOTLP.lastSent.IsZero() {
		st.LastSent = defaultOTLP.lastSent.UTC().Format(time.RFC3339)
	}
	return st
}

func enqueueOTLP(s db.ObsSpan) {
	defaultOTLP.mu.RLock()
	on := defaultOTLP.enabled && defaultOTLP.endpoint != ""
	defaultOTLP.mu.RUnlock()
	if !on {
		return
	}
	select {
	case defaultOTLP.ch <- s:
	default:
		defaultOTLP.dropped.Add(1)
	}
}

func (e *otlpExporter) worker() {
	for s := range e.ch {
		e.mu.RLock()
		on := e.enabled
		ep := e.endpoint
		e.mu.RUnlock()
		if !on || ep == "" {
			continue
		}
		if err := sendOTLPBatch(context.Background(), e.client, ep, []db.ObsSpan{s}); err != nil {
			e.dropped.Add(1)
			e.mu.Lock()
			e.lastErr = err.Error()
			e.mu.Unlock()
		} else {
			e.exported.Add(1)
			e.mu.Lock()
			e.lastErr = ""
			e.lastSent = time.Now().UTC()
			e.mu.Unlock()
		}
	}
}

// ValidateOTLPEndpoint ensures the user-supplied endpoint is a valid http/https URL.
func ValidateOTLPEndpoint(raw string) (string, error) {
	ep := strings.TrimSpace(raw)
	if ep == "" {
		return "", nil
	}
	u, err := url.Parse(ep)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
		return "", fmt.Errorf("OTLP endpoint must be a valid http:// or https:// URL")
	}
	return ep, nil
}

// TestOTLPEndpoint sends one synthetic ping span to endpoint and returns latency or error.
func TestOTLPEndpoint(ctx context.Context, rawEndpoint string) (int64, error) {
	ep, err := ValidateOTLPEndpoint(rawEndpoint)
	if err != nil {
		return 0, err
	}
	if ep == "" {
		return 0, fmt.Errorf("OTLP endpoint is empty")
	}
	now := time.Now().UTC()
	ping := db.ObsSpan{
		TraceID:    NewTraceID(),
		SpanID:     NewSpanID(),
		AgentLane:  "system",
		Kind:       "task",
		Name:       "artex.otlp.connectivity_test",
		Status:     "ok",
		StartTS:    now,
		EndTS:      now.Add(1 * time.Millisecond),
		DurationMS: 1,
		Attrs:      json.RawMessage(`{"artex.test":true}`),
	}
	t0 := time.Now()
	if err := sendOTLPBatch(ctx, &http.Client{Timeout: 4 * time.Second}, ep, []db.ObsSpan{ping}); err != nil {
		return time.Since(t0).Milliseconds(), err
	}
	return time.Since(t0).Milliseconds(), nil
}

// BuildOTLPPayload encodes spans as a standard OpenTelemetry ExportTraceServiceRequest JSON body.
func BuildOTLPPayload(spans []db.ObsSpan) ([]byte, error) {
	type anyValue struct {
		StringValue *string  `json:"stringValue,omitempty"`
		IntValue    *string  `json:"intValue,omitempty"`
		DoubleValue *float64 `json:"doubleValue,omitempty"`
		BoolValue   *bool    `json:"boolValue,omitempty"`
	}
	type kv struct {
		Key   string   `json:"key"`
		Value anyValue `json:"value"`
	}
	strVal := func(s string) anyValue { return anyValue{StringValue: &s} }
	intVal := func(n int64) anyValue {
		s := strconv.FormatInt(n, 10)
		return anyValue{IntValue: &s}
	}
	boolVal := func(b bool) anyValue { return anyValue{BoolValue: &b} }

	type otlpStatus struct {
		Code    int    `json:"code"` // 1=OK, 2=ERROR
		Message string `json:"message,omitempty"`
	}
	type otlpSpan struct {
		TraceID           string     `json:"traceId"`
		SpanID            string     `json:"spanId"`
		ParentSpanID      string     `json:"parentSpanId,omitempty"`
		Name              string     `json:"name"`
		Kind              int        `json:"kind"` // 1=INTERNAL, 3=CLIENT
		StartTimeUnixNano string     `json:"startTimeUnixNano"`
		EndTimeUnixNano   string     `json:"endTimeUnixNano"`
		Attributes        []kv       `json:"attributes,omitempty"`
		Status            otlpStatus `json:"status"`
	}

	outSpans := make([]otlpSpan, 0, len(spans))
	for _, s := range spans {
		attrs := []kv{
			{Key: "artex.span.kind", Value: strVal(s.Kind)},
			{Key: "artex.agent.lane", Value: strVal(s.AgentLane)},
		}
		if s.TaskID > 0 {
			attrs = append(attrs, kv{Key: "artex.task_id", Value: intVal(s.TaskID)})
		}
		if s.IntentID > 0 {
			attrs = append(attrs, kv{Key: "artex.intent_id", Value: intVal(s.IntentID)})
		}
		if s.SessionID != "" {
			attrs = append(attrs, kv{Key: "artex.session_id", Value: strVal(s.SessionID)})
		}
		if len(s.Attrs) > 0 {
			var m map[string]any
			if json.Unmarshal(s.Attrs, &m) == nil {
				for k, v := range m {
					switch tv := v.(type) {
					case string:
						attrs = append(attrs, kv{Key: k, Value: strVal(tv)})
					case bool:
						attrs = append(attrs, kv{Key: k, Value: boolVal(tv)})
					case float64:
						if tv == float64(int64(tv)) {
							attrs = append(attrs, kv{Key: k, Value: intVal(int64(tv))})
						} else {
							f := tv
							attrs = append(attrs, kv{Key: k, Value: anyValue{DoubleValue: &f}})
						}
					default:
						b, _ := json.Marshal(tv)
						attrs = append(attrs, kv{Key: k, Value: strVal(string(b))})
					}
				}
			}
		}
		spanKind := 1 // SPAN_KIND_INTERNAL
		if s.Kind == "llm" || s.Kind == "mcp" {
			spanKind = 3 // SPAN_KIND_CLIENT
		}
		st := otlpStatus{Code: 1}
		if s.Status == "error" || s.Status == "blocked" {
			st = otlpStatus{Code: 2, Message: s.Status}
		}
		outSpans = append(outSpans, otlpSpan{
			TraceID:           s.TraceID,
			SpanID:            s.SpanID,
			ParentSpanID:      s.ParentSpanID,
			Name:              s.Name,
			Kind:              spanKind,
			StartTimeUnixNano: strconv.FormatInt(s.StartTS.UTC().UnixNano(), 10),
			EndTimeUnixNano:   strconv.FormatInt(s.EndTS.UTC().UnixNano(), 10),
			Attributes:        attrs,
			Status:            st,
		})
	}

	payload := map[string]any{
		"resourceSpans": []map[string]any{
			{
				"resource": map[string]any{
					"attributes": []kv{
						{Key: "service.name", Value: strVal("artex-lite")},
					},
				},
				"scopeSpans": []map[string]any{
					{
						"scope": map[string]any{
							"name":    "artex.obstrace",
							"version": "1.0.0",
						},
						"spans": outSpans,
					},
				},
			},
		},
	}
	return json.Marshal(payload)
}

func sendOTLPBatch(ctx context.Context, client *http.Client, endpoint string, spans []db.ObsSpan) error {
	body, err := BuildOTLPPayload(spans)
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := client.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		snippet, _ := io.ReadAll(io.LimitReader(resp.Body, 256))
		return fmt.Errorf("OTLP HTTP %d: %s", resp.StatusCode, strings.TrimSpace(string(snippet)))
	}
	return nil
}
