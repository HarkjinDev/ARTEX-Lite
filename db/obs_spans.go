package db

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"sort"
	"strconv"
	"strings"
	"time"
)

// ObsSpan is one OpenTelemetry-compatible execution span stored in obs_spans.
type ObsSpan struct {
	ID           int64           `json:"id"`
	TraceID      string          `json:"trace_id"`
	SpanID       string          `json:"span_id"`
	ParentSpanID string          `json:"parent_span_id"`
	TaskID       int64           `json:"task_id"`
	IntentID     int64           `json:"intent_id"`
	SessionID    string          `json:"session_id"`
	AgentLane    string          `json:"agent_lane"`
	Kind         string          `json:"kind"` // task|agent|llm|tool|mcp|skill|guardrail
	Name         string          `json:"name"`
	Status       string          `json:"status"` // ok|error|blocked
	StartTS      time.Time       `json:"start_ts"`
	EndTS        time.Time       `json:"end_ts"`
	DurationMS   int             `json:"duration_ms"`
	Attrs        json.RawMessage `json:"attrs,omitempty"`
}

// ObsTraceSummary represents one trace row in Trace Explorer.
type ObsTraceSummary struct {
	TraceID     string    `json:"trace_id"`
	Source      string    `json:"source"` // otel|reconstructed
	TaskID      int64     `json:"task_id"`
	SessionID   string    `json:"session_id,omitempty"`
	Title       string    `json:"title"`
	Status      string    `json:"status"` // ok|error|blocked
	StartTS     time.Time `json:"start_ts"`
	EndTS       time.Time `json:"end_ts"`
	DurationMS  int64     `json:"duration_ms"`
	SpanCount   int       `json:"span_count"`
	LLMCalls    int       `json:"llm_calls"`
	ToolCalls   int       `json:"tool_calls"`
	ErrorCount  int       `json:"error_count"`
	BlockCount  int       `json:"block_count"`
	TotalTokens int64     `json:"total_tokens"`
}

type ObsTracePage struct {
	Items []ObsTraceSummary `json:"items"`
	Total int               `json:"total"`
}

type ObsTraceDetail struct {
	Trace ObsTraceSummary `json:"trace"`
	Spans []ObsSpan       `json:"spans"`
}

// InsertObsSpan persists one span into obs_spans (best-effort; never blocks execution).
func (d *DB) InsertObsSpan(s ObsSpan) error {
	if d == nil || strings.TrimSpace(s.TraceID) == "" || strings.TrimSpace(s.SpanID) == "" {
		return nil
	}
	if s.StartTS.IsZero() {
		s.StartTS = time.Now().UTC()
	}
	if s.EndTS.IsZero() || s.EndTS.Before(s.StartTS) {
		s.EndTS = s.StartTS.Add(time.Duration(max(0, s.DurationMS)) * time.Millisecond)
	}
	if s.DurationMS <= 0 {
		s.DurationMS = int(s.EndTS.Sub(s.StartTS).Milliseconds())
	}
	if s.Status == "" {
		s.Status = "ok"
	}
	attrs := s.Attrs
	if len(attrs) == 0 || !json.Valid(attrs) {
		attrs = json.RawMessage(`{}`)
	}
	_, err := d.Exec(`
INSERT INTO obs_spans (
    trace_id, span_id, parent_span_id, task_id, intent_id, session_id,
    agent_lane, kind, name, status, start_ts, end_ts, duration_ms, attrs
) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb)`,
		s.TraceID, s.SpanID, s.ParentSpanID, s.TaskID, s.IntentID, s.SessionID,
		s.AgentLane, s.Kind, s.Name, s.Status, s.StartTS, s.EndTS, s.DurationMS, string(attrs),
	)
	return err
}

// ListObsTraces returns native OTel traces from obs_spans merged with reconstructed
// historical task traces for tasks that completed before obs_spans was enabled.
func (d *DB) ListObsTraces(f ObservabilityFilter) (ObsTracePage, error) {
	out := ObsTracePage{Items: []ObsTraceSummary{}}
	if d == nil {
		return out, nil
	}
	limit := f.Limit
	if limit <= 0 {
		limit = 30
	}
	if limit > 100 {
		limit = 100
	}
	offset := f.Offset
	if offset < 0 {
		offset = 0
	}

	taskNames := map[int64]string{}
	if rows, err := d.Query(`SELECT id, COALESCE(NULLIF(name,''), LEFT(description, 80), 'Task #' || id::text) FROM tasks`); err == nil {
		defer rows.Close()
		for rows.Next() {
			var id int64
			var name string
			if rows.Scan(&id, &name) == nil {
				taskNames[id] = name
			}
		}
	}

	var all []ObsTraceSummary
	nativeTaskIDs := map[int64]bool{}

	// 1. Native traces from obs_spans
	var conds []string
	var args []any
	add := func(expr string, v any) {
		args = append(args, v)
		conds = append(conds, fmt.Sprintf(expr, len(args)))
	}
	if f.Since != nil {
		add("start_ts >= $%d", *f.Since)
	}
	if f.TaskID != nil {
		add("task_id = $%d", *f.TaskID)
	}
	if a := strings.TrimSpace(f.Agent); a != "" && a != "all" {
		add("agent_lane = $%d", a)
	}
	whereSQL := ""
	if len(conds) > 0 {
		whereSQL = " WHERE " + strings.Join(conds, " AND ")
	}
	if rows, err := d.Query(`
SELECT trace_id,
       MAX(task_id),
       MAX(session_id),
       MIN(start_ts),
       MAX(end_ts),
       COUNT(*),
       COALESCE(SUM(CASE WHEN kind = 'llm' THEN 1 ELSE 0 END), 0),
       COALESCE(SUM(CASE WHEN kind IN ('tool','mcp') THEN 1 ELSE 0 END), 0),
       COALESCE(SUM(CASE WHEN status = 'error' THEN 1 ELSE 0 END), 0),
       COALESCE(SUM(CASE WHEN status = 'blocked' THEN 1 ELSE 0 END), 0),
       COALESCE(SUM(COALESCE((attrs->>'gen_ai.usage.input_tokens')::bigint, 0) + COALESCE((attrs->>'gen_ai.usage.output_tokens')::bigint, 0)), 0),
       MIN(name) FILTER (WHERE parent_span_id = '')
FROM obs_spans`+whereSQL+`
GROUP BY trace_id
ORDER BY MIN(start_ts) DESC`, args...); err == nil {
		defer rows.Close()
		for rows.Next() {
			var t ObsTraceSummary
			var rootName sql.NullString
			if rows.Scan(
				&t.TraceID, &t.TaskID, &t.SessionID, &t.StartTS, &t.EndTS,
				&t.SpanCount, &t.LLMCalls, &t.ToolCalls, &t.ErrorCount, &t.BlockCount, &t.TotalTokens,
				&rootName,
			) == nil {
				t.Source = "otel"
				t.DurationMS = max(0, t.EndTS.Sub(t.StartTS).Milliseconds())
				if t.TaskID > 0 {
					nativeTaskIDs[t.TaskID] = true
					t.Title = taskNames[t.TaskID]
					if t.Title == "" {
						t.Title = fmt.Sprintf("Task #%d", t.TaskID)
					}
				} else if rootName.Valid && strings.TrimSpace(rootName.String) != "" {
					t.Title = rootName.String
				} else if t.SessionID != "" {
					t.Title = "Session " + t.SessionID
				} else {
					t.Title = "Trace " + t.TraceID[:min(8, len(t.TraceID))]
				}
				switch {
				case t.ErrorCount > 0:
					t.Status = "error"
				case t.BlockCount > 0:
					t.Status = "blocked"
				default:
					t.Status = "ok"
				}
				all = append(all, t)
			}
		}
	}

	// 2. Reconstructed historical task traces for tasks without native obs_spans yet.
	var tConds []string
	var tArgs []any
	if f.Since != nil {
		tArgs = append(tArgs, *f.Since)
		tConds = append(tConds, fmt.Sprintf("created_at >= $%d", len(tArgs)))
	}
	if f.TaskID != nil {
		tArgs = append(tArgs, *f.TaskID)
		tConds = append(tConds, fmt.Sprintf("id = $%d", len(tArgs)))
	}
	tWhere := ""
	if len(tConds) > 0 {
		tWhere = " WHERE " + strings.Join(tConds, " AND ")
	}
	if rows, err := d.Query(`
SELECT id, COALESCE(NULLIF(name,''), LEFT(description, 80), 'Task #' || id::text),
       status, created_at, COALESCE(completed_at, updated_at, created_at)
FROM tasks`+tWhere+`
ORDER BY id DESC LIMIT 50`, tArgs...); err == nil {
		defer rows.Close()
		for rows.Next() {
			var id int64
			var name, status string
			var createdAt, endAt time.Time
			if rows.Scan(&id, &name, &status, &createdAt, &endAt) != nil {
				continue
			}
			if nativeTaskIDs[id] {
				continue
			}
			t := d.summarizeReconstructedTaskTrace(id, name, status, createdAt, endAt)
			if t.SpanCount > 0 {
				all = append(all, t)
			}
		}
	}

	// Apply optional text filter q
	if q := strings.ToLower(strings.TrimSpace(f.Query)); q != "" {
		filtered := all[:0]
		for _, t := range all {
			if strings.Contains(strings.ToLower(t.Title), q) ||
				strings.Contains(strings.ToLower(t.TraceID), q) ||
				strings.Contains(strconv.FormatInt(t.TaskID, 10), q) ||
				strings.Contains(strings.ToLower(t.SessionID), q) {
				filtered = append(filtered, t)
			}
		}
		all = filtered
	}

	sort.Slice(all, func(i, j int) bool {
		return all[i].StartTS.After(all[j].StartTS)
	})
	out.Total = len(all)
	if offset >= len(all) {
		return out, nil
	}
	end := min(len(all), offset+limit)
	out.Items = all[offset:end]
	return out, nil
}

func (d *DB) summarizeReconstructedTaskTrace(taskID int64, name, taskStatus string, createdAt, endAt time.Time) ObsTraceSummary {
	t := ObsTraceSummary{
		TraceID: fmt.Sprintf("task-%d", taskID),
		Source:  "reconstructed",
		TaskID:  taskID,
		Title:   name,
		Status:  "ok",
		StartTS: createdAt,
		EndTS:   endAt,
	}
	var llmErrs int
	var inTok, outTok int64
	_ = d.QueryRow(`
SELECT COUNT(*),
       COALESCE(SUM(CASE WHEN status <> 'ok' THEN 1 ELSE 0 END), 0),
       COALESCE(SUM(input_tokens), 0),
       COALESCE(SUM(output_tokens), 0)
FROM llm_usage WHERE task_id = $1`, strconv.FormatInt(taskID, 10)).Scan(&t.LLMCalls, &llmErrs, &inTok, &outTok)
	t.ErrorCount = llmErrs
	t.TotalTokens = inTok + outTok

	var toolAll, blocks, skills int
	_ = d.QueryRow(`
SELECT COALESCE(SUM(CASE WHEN category IN ('tool','mcp','scope') THEN 1 ELSE 0 END), 0),
       COALESCE(SUM(CASE WHEN action = 'block' THEN 1 ELSE 0 END), 0),
       COALESCE(SUM(CASE WHEN category = 'skill' THEN 1 ELSE 0 END), 0)
FROM guardrail_audit WHERE task_id = $1`, taskID).Scan(&toolAll, &blocks, &skills)
	t.ToolCalls = toolAll
	t.BlockCount = blocks
	t.SpanCount = 1 + t.LLMCalls + t.ToolCalls + skills
	if t.EndTS.Before(t.StartTS) {
		t.EndTS = t.StartTS
	}
	t.DurationMS = max(0, t.EndTS.Sub(t.StartTS).Milliseconds())
	if t.ErrorCount > 0 || taskStatus == "failed" {
		t.Status = "error"
	} else if t.BlockCount > 0 {
		t.Status = "blocked"
	}
	return t
}

// GetObsTraceDetail returns a trace summary and its ordered spans.
// Supports both native OTel trace IDs (from obs_spans) and reconstructed "task-<id>" traces.
func (d *DB) GetObsTraceDetail(traceID string) (*ObsTraceDetail, error) {
	if d == nil {
		return nil, nil
	}
	traceID = strings.TrimSpace(traceID)
	if traceID == "" {
		return nil, nil
	}

	// Check native obs_spans first.
	rows, err := d.Query(`
SELECT id, trace_id, span_id, parent_span_id, task_id, intent_id, session_id,
       agent_lane, kind, name, status, start_ts, end_ts, duration_ms, attrs
FROM obs_spans
WHERE trace_id = $1
ORDER BY start_ts ASC, id ASC
LIMIT 1500`, traceID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var spans []ObsSpan
	for rows.Next() {
		var s ObsSpan
		var attrsBytes []byte
		if err := rows.Scan(
			&s.ID, &s.TraceID, &s.SpanID, &s.ParentSpanID, &s.TaskID, &s.IntentID, &s.SessionID,
			&s.AgentLane, &s.Kind, &s.Name, &s.Status, &s.StartTS, &s.EndTS, &s.DurationMS, &attrsBytes,
		); err != nil {
			return nil, err
		}
		if len(attrsBytes) > 0 {
			s.Attrs = json.RawMessage(attrsBytes)
		}
		spans = append(spans, s)
	}
	if len(spans) > 0 {
		summary := summarizeSpans(traceID, "otel", spans)
		if summary.TaskID > 0 {
			var name string
			if d.QueryRow(`SELECT COALESCE(NULLIF(name,''), LEFT(description, 80), 'Task #' || id::text) FROM tasks WHERE id=$1`, summary.TaskID).Scan(&name) == nil && name != "" {
				summary.Title = name
			}
		}
		return &ObsTraceDetail{Trace: summary, Spans: spans}, nil
	}

	// Fallback: reconstructed historical task trace ("task-<id>").
	if strings.HasPrefix(traceID, "task-") {
		if tid, err := strconv.ParseInt(strings.TrimPrefix(traceID, "task-"), 10, 64); err == nil && tid > 0 {
			return d.reconstructTaskTrace(tid)
		}
	}
	return nil, nil
}

func summarizeSpans(traceID, source string, spans []ObsSpan) ObsTraceSummary {
	out := ObsTraceSummary{
		TraceID:   traceID,
		Source:    source,
		Status:    "ok",
		SpanCount: len(spans),
	}
	for i, s := range spans {
		if i == 0 || s.StartTS.Before(out.StartTS) {
			out.StartTS = s.StartTS
		}
		if i == 0 || s.EndTS.After(out.EndTS) {
			out.EndTS = s.EndTS
		}
		if s.TaskID > 0 && out.TaskID == 0 {
			out.TaskID = s.TaskID
		}
		if s.SessionID != "" && out.SessionID == "" {
			out.SessionID = s.SessionID
		}
		if s.ParentSpanID == "" && out.Title == "" {
			out.Title = s.Name
		}
		switch s.Kind {
		case "llm":
			out.LLMCalls++
			var attrs map[string]any
			if json.Unmarshal(s.Attrs, &attrs) == nil {
				if v, ok := attrs["gen_ai.usage.input_tokens"].(float64); ok {
					out.TotalTokens += int64(v)
				}
				if v, ok := attrs["gen_ai.usage.output_tokens"].(float64); ok {
					out.TotalTokens += int64(v)
				}
			}
		case "tool", "mcp":
			out.ToolCalls++
		}
		if s.Status == "error" {
			out.ErrorCount++
		} else if s.Status == "blocked" {
			out.BlockCount++
		}
	}
	out.DurationMS = max(0, out.EndTS.Sub(out.StartTS).Milliseconds())
	if out.ErrorCount > 0 {
		out.Status = "error"
	} else if out.BlockCount > 0 {
		out.Status = "blocked"
	}
	if out.Title == "" {
		out.Title = traceID
	}
	return out
}

func (d *DB) reconstructTaskTrace(taskID int64) (*ObsTraceDetail, error) {
	var name, status string
	var createdAt, endAt time.Time
	err := d.QueryRow(`
SELECT COALESCE(NULLIF(name,''), LEFT(description, 80), 'Task #' || id::text),
       status, created_at, COALESCE(completed_at, updated_at, created_at)
FROM tasks WHERE id = $1`, taskID).Scan(&name, &status, &createdAt, &endAt)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}

	traceID := fmt.Sprintf("task-%d", taskID)
	rootSpanID := fmt.Sprintf("task-root-%d", taskID)
	spans := make([]ObsSpan, 0, 256)

	rootAttrs, _ := json.Marshal(map[string]any{
		"artex.task_id": taskID,
		"artex.status":  status,
		"artex.source":  "reconstructed",
	})
	rootStatus := "ok"
	if status == "failed" {
		rootStatus = "error"
	}
	spans = append(spans, ObsSpan{
		ID:         1,
		TraceID:    traceID,
		SpanID:     rootSpanID,
		TaskID:     taskID,
		AgentLane:  "system",
		Kind:       "task",
		Name:       name,
		Status:     rootStatus,
		StartTS:    createdAt,
		EndTS:      endAt,
		DurationMS: int(max(0, endAt.Sub(createdAt).Milliseconds())),
		Attrs:      rootAttrs,
	})

	// Group lanes (goals / planner / worker / chat) as synthetic parent spans so the waterfall shows hierarchy.
	laneSpans := map[string]*ObsSpan{}
	ensureLane := func(lane string, st, en time.Time) string {
		if lane == "" {
			lane = "worker"
		}
		ls, ok := laneSpans[lane]
		if !ok {
			ls = &ObsSpan{
				TraceID:      traceID,
				SpanID:       "lane-" + lane,
				ParentSpanID: rootSpanID,
				TaskID:       taskID,
				AgentLane:    lane,
				Kind:         "agent",
				Name:         "Agent · " + lane,
				Status:       "ok",
				StartTS:      st,
				EndTS:        en,
			}
			laneSpans[lane] = ls
		} else {
			if st.Before(ls.StartTS) {
				ls.StartTS = st
			}
			if en.After(ls.EndTS) {
				ls.EndTS = en
			}
		}
		return ls.SpanID
	}

	var childSpans []ObsSpan
	var seqID int64 = 100

	// LLM spans from llm_usage
	if rows, err := d.Query(`
SELECT id, ts, COALESCE(NULLIF(worker,''), 'chat/other'), COALESCE(model,''),
       COALESCE(profile_name,''), latency_ms, input_tokens, output_tokens, cache_read, cache_write, COALESCE(status,'ok')
FROM llm_usage
WHERE task_id = $1
ORDER BY ts ASC, id ASC
LIMIT 600`, strconv.FormatInt(taskID, 10)); err == nil {
		defer rows.Close()
		for rows.Next() {
			var id int64
			var ts time.Time
			var worker, model, prof, st string
			var lat, inTok, outTok, cRead, cWrite int
			if rows.Scan(&id, &ts, &worker, &model, &prof, &lat, &inTok, &outTok, &cRead, &cWrite, &st) != nil {
				continue
			}
			dur := max(1, lat)
			start := ts.Add(-time.Duration(dur) * time.Millisecond)
			parentID := ensureLane(worker, start, ts)
			spanStatus := "ok"
			if st != "ok" {
				spanStatus = "error"
			}
			attrs, _ := json.Marshal(map[string]any{
				"gen_ai.request.model":              model,
				"gen_ai.usage.input_tokens":         inTok,
				"gen_ai.usage.output_tokens":        outTok,
				"gen_ai.usage.cache_read.input_tokens": cRead,
				"gen_ai.usage.cache_creation.input_tokens": cWrite,
				"artex.profile":                     prof,
				"artex.llm_usage_id":                id,
			})
			seqID++
			childSpans = append(childSpans, ObsSpan{
				ID:           seqID,
				TraceID:      traceID,
				SpanID:       fmt.Sprintf("llm-%d", id),
				ParentSpanID: parentID,
				TaskID:       taskID,
				AgentLane:    worker,
				Kind:         "llm",
				Name:         fmt.Sprintf("LLM · %s", model),
				Status:       spanStatus,
				StartTS:      start,
				EndTS:        ts,
				DurationMS:   dur,
				Attrs:        attrs,
			})
		}
	}

	// Tool / MCP / Skill / Guardrail spans from guardrail_audit
	if rows, err := d.Query(`
SELECT id, ts, COALESCE(NULLIF(agent_lane,''), 'worker'), category, action, rule_id, tool_name, target, reason, detail
FROM guardrail_audit
WHERE task_id = $1
ORDER BY ts ASC, id ASC
LIMIT 800`, taskID); err == nil {
		defer rows.Close()
		for rows.Next() {
			var id int64
			var ts time.Time
			var lane, cat, action, ruleID, toolName, target, reason string
			var detailBytes []byte
			if rows.Scan(&id, &ts, &lane, &cat, &action, &ruleID, &toolName, &target, &reason, &detailBytes) != nil {
				continue
			}
			kind := "tool"
			if action == "block" {
				kind = "guardrail"
			} else if cat == "skill" {
				kind = "skill"
			} else if cat == "mcp" || strings.HasPrefix(strings.ToLower(toolName), "mcp__") {
				kind = "mcp"
			}
			spanStatus := "ok"
			if action == "block" {
				spanStatus = "blocked"
			}
			end := ts.Add(150 * time.Millisecond)
			parentID := ensureLane(lane, ts, end)
			attrMap := map[string]any{
				"artex.audit_id":  id,
				"artex.category":  cat,
				"artex.action":    action,
				"artex.rule_id":   ruleID,
				"artex.tool_name": toolName,
				"artex.target":    target,
				"artex.reason":    reason,
			}
			var detailMap map[string]any
			if len(detailBytes) > 0 && json.Unmarshal(detailBytes, &detailMap) == nil {
				for k, v := range detailMap {
					attrMap["artex.detail."+k] = v
				}
			}
			attrs, _ := json.Marshal(attrMap)
			label := toolName
			if label == "" {
				label = ruleID
			}
			if kind == "skill" && target != "" {
				label = "Skill · " + target
			} else if kind == "guardrail" {
				label = fmt.Sprintf("Blocked · %s (%s)", toolName, ruleID)
			}
			seqID++
			childSpans = append(childSpans, ObsSpan{
				ID:           seqID,
				TraceID:      traceID,
				SpanID:       fmt.Sprintf("audit-%d", id),
				ParentSpanID: parentID,
				TaskID:       taskID,
				AgentLane:    lane,
				Kind:         kind,
				Name:         label,
				Status:       spanStatus,
				StartTS:      ts,
				EndTS:        end,
				DurationMS:   150,
				Attrs:        attrs,
			})
		}
	}

	// Append lane spans ordered by start_ts, then children ordered by start_ts.
	var laneList []ObsSpan
	for _, ls := range laneSpans {
		ls.DurationMS = int(max(1, ls.EndTS.Sub(ls.StartTS).Milliseconds()))
		if ls.StartTS.Before(spans[0].StartTS) {
			spans[0].StartTS = ls.StartTS
		}
		if ls.EndTS.After(spans[0].EndTS) {
			spans[0].EndTS = ls.EndTS
		}
		seqID++
		ls.ID = seqID
		laneList = append(laneList, *ls)
	}
	spans[0].DurationMS = int(max(1, spans[0].EndTS.Sub(spans[0].StartTS).Milliseconds()))

	sort.Slice(laneList, func(i, j int) bool { return laneList[i].StartTS.Before(laneList[j].StartTS) })
	sort.Slice(childSpans, func(i, j int) bool { return childSpans[i].StartTS.Before(childSpans[j].StartTS) })

	spans = append(spans, laneList...)
	spans = append(spans, childSpans...)
	summary := summarizeSpans(traceID, "reconstructed", spans)
	summary.Title = name
	summary.TaskID = taskID
	return &ObsTraceDetail{Trace: summary, Spans: spans}, nil
}
