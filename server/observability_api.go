package server

import (
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/Autumn-27/artex/db"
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
