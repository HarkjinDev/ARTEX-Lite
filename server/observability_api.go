package server

import (
	"context"
	"encoding/json"
	"log"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/Autumn-27/artex/db"
	"github.com/Autumn-27/artex/obstrace"
)

func parseObservabilityFilter(r *http.Request) db.ObservabilityFilter {
	q := r.URL.Query()
	rangeLabel := strings.TrimSpace(q.Get("range"))
	if rangeLabel == "" {
		rangeLabel = "7d"
	}
	var since *time.Time
	now := time.Now().UTC()
	switch rangeLabel {
	case "15m":
		t := now.Add(-15 * time.Minute)
		since = &t
	case "1h":
		t := now.Add(-1 * time.Hour)
		since = &t
	case "6h":
		t := now.Add(-6 * time.Hour)
		since = &t
	case "24h":
		t := now.Add(-24 * time.Hour)
		since = &t
	case "7d":
		t := now.Add(-7 * 24 * time.Hour)
		since = &t
	case "30d":
		t := now.Add(-30 * 24 * time.Hour)
		since = &t
	case "all":
		since = nil
	default:
		rangeLabel = "7d"
		t := now.Add(-7 * 24 * time.Hour)
		since = &t
	}

	f := db.ObservabilityFilter{
		Since:      since,
		RangeLabel: rangeLabel,
		Agent:      strings.TrimSpace(q.Get("agent")),
		Model:      strings.TrimSpace(q.Get("model")),
		Kind:       strings.TrimSpace(q.Get("kind")),
		Query:      strings.TrimSpace(q.Get("q")),
		Limit:      atoiDefault(q.Get("limit"), 50),
		Offset:     atoiDefault(q.Get("offset"), 0),
	}
	if rawTID := strings.TrimSpace(q.Get("task_id")); rawTID != "" && rawTID != "all" {
		if n, err := strconv.ParseInt(rawTID, 10, 64); err == nil && n >= 0 {
			f.TaskID = &n
		}
	}
	return f
}

// GET /api/observability/summary
func (s *Server) getObservabilitySummary(w http.ResponseWriter, r *http.Request) {
	pg := s.pg(w)
	if pg == nil {
		return
	}
	summary, err := pg.GetObservabilitySummary(parseObservabilityFilter(r))
	if err != nil {
		writeErr(w, 500, err.Error())
		return
	}
	writeJSON(w, 200, summary)
}

// GET /api/observability/llm
func (s *Server) listObservabilityLLM(w http.ResponseWriter, r *http.Request) {
	pg := s.pg(w)
	if pg == nil {
		return
	}
	page, err := pg.ListObservabilityLLMCalls(parseObservabilityFilter(r))
	if err != nil {
		writeErr(w, 500, err.Error())
		return
	}
	writeJSON(w, 200, page)
}

// GET /api/observability/tools
func (s *Server) listObservabilityTools(w http.ResponseWriter, r *http.Request) {
	pg := s.pg(w)
	if pg == nil {
		return
	}
	page, err := pg.ListObservabilityToolCalls(parseObservabilityFilter(r))
	if err != nil {
		writeErr(w, 500, err.Error())
		return
	}
	writeJSON(w, 200, page)
}

// GET /api/observability/traces
func (s *Server) listObservabilityTraces(w http.ResponseWriter, r *http.Request) {
	pg := s.pg(w)
	if pg == nil {
		return
	}
	page, err := pg.ListObsTraces(parseObservabilityFilter(r))
	if err != nil {
		writeErr(w, 500, err.Error())
		return
	}
	writeJSON(w, 200, page)
}

// GET /api/observability/traces/{traceId}
func (s *Server) getObservabilityTrace(w http.ResponseWriter, r *http.Request) {
	pg := s.pg(w)
	if pg == nil {
		return
	}
	traceID := strings.TrimSpace(r.PathValue("traceId"))
	if traceID == "" {
		writeErr(w, 400, "traceId is required")
		return
	}
	detail, err := pg.GetObsTraceDetail(traceID)
	if err != nil {
		writeErr(w, 500, err.Error())
		return
	}
	if detail == nil {
		writeErr(w, 404, "trace not found")
		return
	}
	writeJSON(w, 200, detail)
}

// initObservability loads persisted observability config into obstrace and starts
// a lightweight background goroutine that periodically prunes expired obs_spans
// (never touching guardrail_audit, llm_usage, or task/finding data).
func (s *Server) initObservability(ctx context.Context) {
	if s.m == nil || s.m.pg == nil {
		return
	}
	pg := s.m.pg
	obstrace.SetRecorder(pg.InsertObsSpan)
	if cfg, err := pg.GetObservabilitySettings(); err == nil {
		obstrace.SetEnabled(cfg.Enabled)
		obstrace.ConfigureOTLP(cfg.OTLPExportEnabled, cfg.OTLPEndpoint)
	}
	go func() {
		// Initial check 1 minute after startup, then every 6 hours.
		initial := time.NewTimer(1 * time.Minute)
		defer initial.Stop()
		select {
		case <-ctx.Done():
			return
		case <-initial.C:
			s.runObsSpanPrune(pg)
		}
		ticker := time.NewTicker(6 * time.Hour)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				s.runObsSpanPrune(pg)
			}
		}
	}()
}

func (s *Server) runObsSpanPrune(pg *db.DB) {
	cfg, err := pg.GetObservabilitySettings()
	if err != nil {
		return
	}
	if n, err := pg.PruneExpiredObsSpans(cfg.TraceRetentionDay); err == nil && n > 0 {
		log.Printf("[observability] pruned %d expired obs_spans older than %d days", n, cfg.TraceRetentionDay)
	}
}

// GET /api/observability/settings
func (s *Server) getObservabilitySettings(w http.ResponseWriter, r *http.Request) {
	pg := s.pg(w)
	if pg == nil {
		return
	}
	cfg, err := pg.GetObservabilitySettings()
	if err != nil {
		writeErr(w, 500, err.Error())
		return
	}
	storage, err := pg.GetObservabilityStorageStats()
	if err != nil {
		writeErr(w, 500, err.Error())
		return
	}
	pricing, err := pg.ListObsModelPricing()
	if err != nil {
		writeErr(w, 500, err.Error())
		return
	}
	writeJSON(w, 200, map[string]any{
		"settings":    cfg,
		"storage":     storage,
		"pricing":     pricing,
		"otlp_status": obstrace.GetOTLPStatus(),
	})
}

// PUT /api/observability/settings
func (s *Server) saveObservabilitySettings(w http.ResponseWriter, r *http.Request) {
	pg := s.pg(w)
	if pg == nil {
		return
	}
	var req db.ObservabilitySettings
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, 400, "invalid JSON payload")
		return
	}
	if strings.TrimSpace(req.OTLPEndpoint) != "" {
		cleanEP, err := obstrace.ValidateOTLPEndpoint(req.OTLPEndpoint)
		if err != nil {
			writeErr(w, 400, err.Error())
			return
		}
		req.OTLPEndpoint = cleanEP
	}
	saved, err := pg.SaveObservabilitySettings(req)
	if err != nil {
		writeErr(w, 500, err.Error())
		return
	}
	obstrace.SetEnabled(saved.Enabled)
	obstrace.ConfigureOTLP(saved.OTLPExportEnabled, saved.OTLPEndpoint)
	writeJSON(w, 200, map[string]any{
		"settings":    saved,
		"otlp_status": obstrace.GetOTLPStatus(),
	})
}

// POST /api/observability/prune
func (s *Server) pruneObservabilitySpans(w http.ResponseWriter, r *http.Request) {
	pg := s.pg(w)
	if pg == nil {
		return
	}
	cfg, err := pg.GetObservabilitySettings()
	if err != nil {
		writeErr(w, 500, err.Error())
		return
	}
	days := cfg.TraceRetentionDay
	var body struct {
		RetentionDays int `json:"retention_days"`
	}
	if r.Body != nil {
		_ = json.NewDecoder(r.Body).Decode(&body)
		if body.RetentionDays >= 1 && body.RetentionDays <= 365 {
			days = body.RetentionDays
		}
	}
	deleted, err := pg.PruneExpiredObsSpans(days)
	if err != nil {
		writeErr(w, 500, err.Error())
		return
	}
	storage, _ := pg.GetObservabilityStorageStats()
	writeJSON(w, 200, map[string]any{
		"deleted":        deleted,
		"retention_days": days,
		"storage":        storage,
	})
}

// PUT /api/observability/pricing/{id}
func (s *Server) updateObservabilityPricing(w http.ResponseWriter, r *http.Request) {
	pg := s.pg(w)
	if pg == nil {
		return
	}
	id, err := strconv.ParseInt(strings.TrimSpace(r.PathValue("id")), 10, 64)
	if err != nil || id <= 0 {
		writeErr(w, 400, "invalid profile id")
		return
	}
	var req struct {
		PriceInputPerM      float64 `json:"price_input_per_m"`
		PriceOutputPerM     float64 `json:"price_output_per_m"`
		PriceCacheReadPerM  float64 `json:"price_cache_read_per_m"`
		PriceCacheWritePerM float64 `json:"price_cache_write_per_m"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, 400, "invalid JSON payload")
		return
	}
	if err := pg.UpdateProfilePricing(id, req.PriceInputPerM, req.PriceOutputPerM, req.PriceCacheReadPerM, req.PriceCacheWritePerM); err != nil {
		if err == db.ErrLLMProfileNotFound {
			writeErr(w, 404, err.Error())
			return
		}
		writeErr(w, 400, err.Error())
		return
	}
	pricing, _ := pg.ListObsModelPricing()
	writeJSON(w, 200, map[string]any{"ok": true, "pricing": pricing})
}

// POST /api/observability/otlp/test
func (s *Server) testObservabilityOTLP(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Endpoint string `json:"endpoint"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, 400, "invalid JSON payload")
		return
	}
	lat, err := obstrace.TestOTLPEndpoint(r.Context(), req.Endpoint)
	if err != nil {
		writeJSON(w, 200, map[string]any{
			"ok":         false,
			"latency_ms": lat,
			"error":      err.Error(),
		})
		return
	}
	writeJSON(w, 200, map[string]any{
		"ok":         true,
		"latency_ms": lat,
	})
}
