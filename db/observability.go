package db

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"math"
	"sort"
	"strconv"
	"strings"
	"time"
)

// ObservabilityFilter scopes Observability queries across llm_usage,
// tool_usage, skill_usage, and guardrail_audit.
type ObservabilityFilter struct {
	Since      *time.Time
	RangeLabel string // 15m|1h|6h|24h|7d|30d|all
	TaskID     *int64
	Agent      string
	Model      string
	Kind       string // all|tool|mcp
	Query      string
	Limit      int
	Offset     int
}

type ObservabilityKPIs struct {
	TotalTasks      int     `json:"total_tasks"`
	LLMCalls        int     `json:"llm_calls"`
	LLMErrors       int     `json:"llm_errors"`
	LLMErrorRate    float64 `json:"llm_error_rate"`
	AvgLatencyMS    int     `json:"avg_latency_ms"`
	P50LatencyMS    int     `json:"p50_latency_ms"`
	P95LatencyMS    int     `json:"p95_latency_ms"`
	InputTokens     int64   `json:"input_tokens"`
	OutputTokens    int64   `json:"output_tokens"`
	CacheReadTokens int64   `json:"cache_read_tokens"`
	CacheWriteTokens int64  `json:"cache_write_tokens"`
	CacheHitRate    float64 `json:"cache_hit_rate"`
	ToolCalls       int     `json:"tool_calls"`
	MCPCalls        int     `json:"mcp_calls"`
	SkillLoads      int     `json:"skill_loads"`
	GuardrailBlocks int      `json:"guardrail_blocks"`
	GuardrailAllows int      `json:"guardrail_allows"`
	EstimatedCost   *float64 `json:"estimated_cost,omitempty"`
}

type ObservabilityPoint struct {
	Bucket          string `json:"bucket"`
	LLMCalls        int    `json:"llm_calls"`
	InputTokens     int64  `json:"input_tokens"`
	OutputTokens    int64  `json:"output_tokens"`
	CacheReadTokens int64  `json:"cache_read_tokens"`
	AvgLatencyMS    int    `json:"avg_latency_ms"`
	ToolCalls       int    `json:"tool_calls"`
	Blocks          int    `json:"blocks"`
}

type ObservabilityModelStat struct {
	Model           string  `json:"model"`
	ProfileName     string  `json:"profile_name"`
	Calls           int     `json:"calls"`
	Errors          int     `json:"errors"`
	ErrorRate       float64 `json:"error_rate"`
	AvgLatencyMS    int     `json:"avg_latency_ms"`
	P50LatencyMS    int     `json:"p50_latency_ms"`
	P95LatencyMS    int     `json:"p95_latency_ms"`
	InputTokens      int64    `json:"input_tokens"`
	OutputTokens     int64    `json:"output_tokens"`
	CacheReadTokens  int64    `json:"cache_read_tokens"`
	CacheWriteTokens int64    `json:"cache_write_tokens"`
	CacheHitRate     float64  `json:"cache_hit_rate"`
	EstimatedCost    *float64 `json:"estimated_cost,omitempty"`
}

type ObservabilityAgentStat struct {
	Agent        string `json:"agent"`
	LLMCalls     int    `json:"llm_calls"`
	ToolCalls    int    `json:"tool_calls"`
	MCPCalls     int    `json:"mcp_calls"`
	Blocks       int    `json:"blocks"`
	InputTokens  int64  `json:"input_tokens"`
	OutputTokens int64  `json:"output_tokens"`
	AvgLatencyMS int    `json:"avg_latency_ms"`
}

type ObservabilityToolStat struct {
	ToolName string    `json:"tool_name"`
	Kind     string    `json:"kind"` // tool|mcp
	Calls    int       `json:"calls"`
	Allows   int       `json:"allows"`
	Blocks   int       `json:"blocks"`
	LastSeen time.Time `json:"last_seen"`
}

type ObservabilityTaskOption struct {
	ID   int64  `json:"id"`
	Name string `json:"name"`
}

type ObservabilitySummary struct {
	Range           string                    `json:"range"`
	KPIs            ObservabilityKPIs         `json:"kpis"`
	Timeseries      []ObservabilityPoint      `json:"timeseries"`
	ByModel         []ObservabilityModelStat  `json:"by_model"`
	ByAgent         []ObservabilityAgentStat  `json:"by_agent"`
	ByTool          []ObservabilityToolStat   `json:"by_tool"`
	AvailableModels []string                  `json:"available_models"`
	AvailableAgents []string                  `json:"available_agents"`
	AvailableTasks  []ObservabilityTaskOption `json:"available_tasks"`
}

type ObservabilityLLMCall struct {
	ID          int64     `json:"id"`
	TS          time.Time `json:"ts"`
	TaskID      string    `json:"task_id"`
	Worker      string    `json:"worker"`
	Model       string    `json:"model"`
	ProfileName string    `json:"profile_name"`
	LatencyMS   int       `json:"latency_ms"`
	InputTokens int       `json:"input_tokens"`
	OutputTokens int      `json:"output_tokens"`
	CacheRead   int       `json:"cache_read"`
	CacheWrite  int       `json:"cache_write"`
	Status      string    `json:"status"`
}

type ObservabilityLLMPage struct {
	Items []ObservabilityLLMCall `json:"items"`
	Total int                    `json:"total"`
}

type ObservabilityToolCall struct {
	ID        int64           `json:"id"`
	TS        time.Time       `json:"ts"`
	TaskID    int64           `json:"task_id"`
	AgentLane string          `json:"agent_lane"`
	Kind      string          `json:"kind"` // tool|mcp
	Category  string          `json:"category"`
	Action    string          `json:"action"`
	RuleID    string          `json:"rule_id"`
	ToolName  string          `json:"tool_name"`
	Target    string          `json:"target"`
	Reason    string          `json:"reason"`
	Detail    json.RawMessage `json:"detail,omitempty"`
}

type ObservabilityToolPage struct {
	Items []ObservabilityToolCall `json:"items"`
	Total int                     `json:"total"`
}

func round1(v float64) float64 {
	return math.Round(v*10) / 10
}

func obsBucketTrunc(rangeLabel string) string {
	switch rangeLabel {
	case "15m", "1h":
		return "minute"
	case "6h", "24h":
		return "hour"
	default:
		return "day"
	}
}

func buildLLMWhere(f ObservabilityFilter) (string, []any) {
	var conds []string
	var args []any
	add := func(expr string, v any) {
		args = append(args, v)
		conds = append(conds, fmt.Sprintf(expr, len(args)))
	}
	if f.Since != nil {
		add("ts >= $%d", *f.Since)
	}
	if f.TaskID != nil {
		add("task_id = $%d", strconv.FormatInt(*f.TaskID, 10))
	}
	if a := strings.TrimSpace(f.Agent); a != "" && a != "all" {
		if a == "chat/other" {
			conds = append(conds, "COALESCE(worker, '') = ''")
		} else {
			add("worker = $%d", a)
		}
	}
	if m := strings.TrimSpace(f.Model); m != "" && m != "all" {
		add("model = $%d", m)
	}
	if len(conds) == 0 {
		return "", args
	}
	return " WHERE " + strings.Join(conds, " AND "), args
}

func buildAuditObsWhere(f ObservabilityFilter, onlyExec bool) (string, []any) {
	var conds []string
	var args []any
	add := func(expr string, v any) {
		args = append(args, v)
		conds = append(conds, fmt.Sprintf(expr, len(args)))
	}
	if onlyExec {
		conds = append(conds, "category IN ('tool','mcp','scope')")
	}
	if f.Since != nil {
		add("ts >= $%d", *f.Since)
	}
	if f.TaskID != nil {
		add("task_id = $%d", *f.TaskID)
	}
	if a := strings.TrimSpace(f.Agent); a != "" && a != "all" {
		if a == "chat/other" {
			conds = append(conds, "COALESCE(agent_lane, '') IN ('', 'chat')")
		} else {
			add("agent_lane = $%d", a)
		}
	}
	switch strings.TrimSpace(f.Kind) {
	case "mcp":
		conds = append(conds, "(category = 'mcp' OR tool_name ILIKE 'mcp__%')")
	case "tool":
		conds = append(conds, "(category <> 'mcp' AND tool_name NOT ILIKE 'mcp__%')")
	}
	if q := strings.TrimSpace(f.Query); q != "" {
		like := "%" + q + "%"
		args = append(args, like)
		idx := len(args)
		conds = append(conds, fmt.Sprintf("(tool_name ILIKE $%d OR rule_id ILIKE $%d OR target ILIKE $%d OR reason ILIKE $%d OR detail::text ILIKE $%d)", idx, idx, idx, idx, idx))
	}
	if len(conds) == 0 {
		return "", args
	}
	return " WHERE " + strings.Join(conds, " AND "), args
}

// GetObservabilitySummary aggregates existing llm_usage, guardrail_audit, skill_usage,
// and tasks tables into a single Step-1 Observability snapshot.
func (d *DB) GetObservabilitySummary(f ObservabilityFilter) (ObservabilitySummary, error) {
	out := ObservabilitySummary{
		Range:           f.RangeLabel,
		Timeseries:      []ObservabilityPoint{},
		ByModel:         []ObservabilityModelStat{},
		ByAgent:         []ObservabilityAgentStat{},
		ByTool:          []ObservabilityToolStat{},
		AvailableModels: []string{},
		AvailableAgents: []string{},
		AvailableTasks:  []ObservabilityTaskOption{},
	}
	if d == nil {
		return out, nil
	}
	if out.Range == "" {
		out.Range = "7d"
	}

	// 1. Task count
	var taskConds []string
	var taskArgs []any
	if f.Since != nil {
		taskArgs = append(taskArgs, *f.Since)
		taskConds = append(taskConds, fmt.Sprintf("created_at >= $%d", len(taskArgs)))
	}
	if f.TaskID != nil {
		taskArgs = append(taskArgs, *f.TaskID)
		taskConds = append(taskConds, fmt.Sprintf("id = $%d", len(taskArgs)))
	}
	taskWhere := ""
	if len(taskConds) > 0 {
		taskWhere = " WHERE " + strings.Join(taskConds, " AND ")
	}
	_ = d.QueryRow("SELECT COUNT(*) FROM tasks"+taskWhere, taskArgs...).Scan(&out.KPIs.TotalTasks)

	// 2. LLM aggregate KPIs
	llmWhere, llmArgs := buildLLMWhere(f)
	var avgLat, p50Lat, p95Lat sql.NullFloat64
	err := d.QueryRow(`
SELECT COUNT(*),
       COALESCE(SUM(CASE WHEN status <> 'ok' THEN 1 ELSE 0 END), 0),
       AVG(latency_ms),
       percentile_cont(0.50) WITHIN GROUP (ORDER BY latency_ms),
       percentile_cont(0.95) WITHIN GROUP (ORDER BY latency_ms),
       COALESCE(SUM(input_tokens), 0),
       COALESCE(SUM(output_tokens), 0),
       COALESCE(SUM(cache_read), 0),
       COALESCE(SUM(cache_write), 0)
FROM llm_usage`+llmWhere, llmArgs...).Scan(
		&out.KPIs.LLMCalls,
		&out.KPIs.LLMErrors,
		&avgLat, &p50Lat, &p95Lat,
		&out.KPIs.InputTokens,
		&out.KPIs.OutputTokens,
		&out.KPIs.CacheReadTokens,
		&out.KPIs.CacheWriteTokens,
	)
	if err != nil {
		return out, fmt.Errorf("observability llm kpis: %w", err)
	}
	if avgLat.Valid {
		out.KPIs.AvgLatencyMS = int(math.Round(avgLat.Float64))
	}
	if p50Lat.Valid {
		out.KPIs.P50LatencyMS = int(math.Round(p50Lat.Float64))
	}
	if p95Lat.Valid {
		out.KPIs.P95LatencyMS = int(math.Round(p95Lat.Float64))
	}
	if out.KPIs.LLMCalls > 0 {
		out.KPIs.LLMErrorRate = round1(float64(out.KPIs.LLMErrors) * 100.0 / float64(out.KPIs.LLMCalls))
	}
	if out.KPIs.InputTokens > 0 {
		out.KPIs.CacheHitRate = round1(float64(out.KPIs.CacheReadTokens) * 100.0 / float64(out.KPIs.InputTokens))
	}

	// 3. Guardrail / Tool / MCP / Skill KPIs
	auditWhere, auditArgs := buildAuditObsWhere(f, false)
	err = d.QueryRow(`
SELECT COALESCE(SUM(CASE WHEN category IN ('tool','scope') AND tool_name NOT ILIKE 'mcp__%' THEN 1 ELSE 0 END), 0),
       COALESCE(SUM(CASE WHEN category = 'mcp' OR tool_name ILIKE 'mcp__%' THEN 1 ELSE 0 END), 0),
       COALESCE(SUM(CASE WHEN category = 'skill' THEN 1 ELSE 0 END), 0),
       COALESCE(SUM(CASE WHEN action = 'block' THEN 1 ELSE 0 END), 0),
       COALESCE(SUM(CASE WHEN action = 'allow' THEN 1 ELSE 0 END), 0)
FROM guardrail_audit`+auditWhere, auditArgs...).Scan(
		&out.KPIs.ToolCalls,
		&out.KPIs.MCPCalls,
		&out.KPIs.SkillLoads,
		&out.KPIs.GuardrailBlocks,
		&out.KPIs.GuardrailAllows,
	)
	if err != nil {
		return out, fmt.Errorf("observability audit kpis: %w", err)
	}

	// 4. Timeseries (merge llm_usage + guardrail_audit buckets)
	trunc := obsBucketTrunc(out.Range)
	bucketMap := map[string]*ObservabilityPoint{}
	fmtBucket := func(t time.Time) string {
		u := t.UTC()
		switch trunc {
		case "minute":
			return u.Format("01-02 15:04")
		case "hour":
			return u.Format("01-02 15:00")
		default:
			return u.Format("2006-01-02")
		}
	}
	getPoint := func(t time.Time) *ObservabilityPoint {
		k := fmtBucket(t)
		p, ok := bucketMap[k]
		if !ok {
			p = &ObservabilityPoint{Bucket: k}
			bucketMap[k] = p
		}
		return p
	}

	if rows, err := d.Query(fmt.Sprintf(`
SELECT date_trunc('%s', ts) AS b,
       COUNT(*),
       COALESCE(SUM(input_tokens), 0),
       COALESCE(SUM(output_tokens), 0),
       COALESCE(SUM(cache_read), 0),
       COALESCE(AVG(latency_ms), 0)
FROM llm_usage%s
GROUP BY b ORDER BY b ASC`, trunc, llmWhere), llmArgs...); err == nil {
		defer rows.Close()
		for rows.Next() {
			var bt time.Time
			var calls int
			var inTok, outTok, cacheTok int64
			var lat float64
			if rows.Scan(&bt, &calls, &inTok, &outTok, &cacheTok, &lat) == nil {
				p := getPoint(bt)
				p.LLMCalls += calls
				p.InputTokens += inTok
				p.OutputTokens += outTok
				p.CacheReadTokens += cacheTok
				p.AvgLatencyMS = int(math.Round(lat))
			}
		}
	}

	if rows, err := d.Query(fmt.Sprintf(`
SELECT date_trunc('%s', ts) AS b,
       COALESCE(SUM(CASE WHEN category IN ('tool','mcp','scope') THEN 1 ELSE 0 END), 0),
       COALESCE(SUM(CASE WHEN action = 'block' THEN 1 ELSE 0 END), 0)
FROM guardrail_audit%s
GROUP BY b ORDER BY b ASC`, trunc, auditWhere), auditArgs...); err == nil {
		defer rows.Close()
		for rows.Next() {
			var bt time.Time
			var tCalls, blocks int
			if rows.Scan(&bt, &tCalls, &blocks) == nil {
				p := getPoint(bt)
				p.ToolCalls += tCalls
				p.Blocks += blocks
			}
		}
	}

	bucketKeys := make([]string, 0, len(bucketMap))
	for k := range bucketMap {
		bucketKeys = append(bucketKeys, k)
	}
	sort.Strings(bucketKeys)
	for _, k := range bucketKeys {
		out.Timeseries = append(out.Timeseries, *bucketMap[k])
	}

	// 5. By Model (with optional estimated cost from llm_profiles pricing)
	type profilePrices struct{ in, outp, cr, cw float64 }
	priceByProfile := map[string]profilePrices{}
	if pRows, err := d.Query(`SELECT name, COALESCE(price_input_per_m,0), COALESCE(price_output_per_m,0), COALESCE(price_cache_read_per_m,0), COALESCE(price_cache_write_per_m,0) FROM llm_profiles`); err == nil {
		defer pRows.Close()
		for pRows.Next() {
			var pname string
			var pr profilePrices
			if pRows.Scan(&pname, &pr.in, &pr.outp, &pr.cr, &pr.cw) == nil {
				if _, exists := priceByProfile[pname]; !exists {
					priceByProfile[pname] = pr
				}
			}
		}
	}

	var totalCost float64
	hasAnyCost := false
	if rows, err := d.Query(`
SELECT COALESCE(NULLIF(model,''), 'unknown'),
       COALESCE(NULLIF(profile_name,''), '—'),
       COUNT(*),
       COALESCE(SUM(CASE WHEN status <> 'ok' THEN 1 ELSE 0 END), 0),
       COALESCE(AVG(latency_ms), 0),
       COALESCE(percentile_cont(0.50) WITHIN GROUP (ORDER BY latency_ms), 0),
       COALESCE(percentile_cont(0.95) WITHIN GROUP (ORDER BY latency_ms), 0),
       COALESCE(SUM(input_tokens), 0),
       COALESCE(SUM(output_tokens), 0),
       COALESCE(SUM(cache_read), 0),
       COALESCE(SUM(cache_write), 0)
FROM llm_usage`+llmWhere+`
GROUP BY 1, 2
ORDER BY 3 DESC`, llmArgs...); err == nil {
		defer rows.Close()
		for rows.Next() {
			var ms ObservabilityModelStat
			var avg, p50, p95 float64
			if rows.Scan(&ms.Model, &ms.ProfileName, &ms.Calls, &ms.Errors, &avg, &p50, &p95, &ms.InputTokens, &ms.OutputTokens, &ms.CacheReadTokens, &ms.CacheWriteTokens) == nil {
				ms.AvgLatencyMS = int(math.Round(avg))
				ms.P50LatencyMS = int(math.Round(p50))
				ms.P95LatencyMS = int(math.Round(p95))
				if ms.Calls > 0 {
					ms.ErrorRate = round1(float64(ms.Errors) * 100.0 / float64(ms.Calls))
				}
				if ms.InputTokens > 0 {
					ms.CacheHitRate = round1(float64(ms.CacheReadTokens) * 100.0 / float64(ms.InputTokens))
				}
				if pr, ok := priceByProfile[ms.ProfileName]; ok && (pr.in > 0 || pr.outp > 0 || pr.cr > 0 || pr.cw > 0) {
					fresh := ms.InputTokens - ms.CacheReadTokens - ms.CacheWriteTokens
					if fresh < 0 {
						fresh = 0
					}
					c := float64(fresh)/1e6*pr.in + float64(ms.OutputTokens)/1e6*pr.outp +
						float64(ms.CacheReadTokens)/1e6*pr.cr + float64(ms.CacheWriteTokens)/1e6*pr.cw
					c = math.Round(c*10000) / 10000
					ms.EstimatedCost = &c
					totalCost += c
					hasAnyCost = true
				}
				out.ByModel = append(out.ByModel, ms)
			}
		}
	}
	if hasAnyCost {
		tc := math.Round(totalCost*10000) / 10000
		out.KPIs.EstimatedCost = &tc
	}

	// 6. By Agent (merge llm_usage + guardrail_audit)
	agentMap := map[string]*ObservabilityAgentStat{}
	getAgent := func(name string) *ObservabilityAgentStat {
		a, ok := agentMap[name]
		if !ok {
			a = &ObservabilityAgentStat{Agent: name}
			agentMap[name] = a
		}
		return a
	}
	if rows, err := d.Query(`
SELECT COALESCE(NULLIF(worker,''), 'chat/other'),
       COUNT(*),
       COALESCE(SUM(input_tokens), 0),
       COALESCE(SUM(output_tokens), 0),
       COALESCE(AVG(latency_ms), 0)
FROM llm_usage`+llmWhere+`
GROUP BY 1`, llmArgs...); err == nil {
		defer rows.Close()
		for rows.Next() {
			var name string
			var calls int
			var inTok, outTok int64
			var avg float64
			if rows.Scan(&name, &calls, &inTok, &outTok, &avg) == nil {
				a := getAgent(name)
				a.LLMCalls = calls
				a.InputTokens = inTok
				a.OutputTokens = outTok
				a.AvgLatencyMS = int(math.Round(avg))
			}
		}
	}
	if rows, err := d.Query(`
SELECT COALESCE(NULLIF(agent_lane,''), 'system'),
       COALESCE(SUM(CASE WHEN category IN ('tool','scope') AND tool_name NOT ILIKE 'mcp__%' THEN 1 ELSE 0 END), 0),
       COALESCE(SUM(CASE WHEN category = 'mcp' OR tool_name ILIKE 'mcp__%' THEN 1 ELSE 0 END), 0),
       COALESCE(SUM(CASE WHEN action = 'block' THEN 1 ELSE 0 END), 0)
FROM guardrail_audit`+auditWhere+`
GROUP BY 1`, auditArgs...); err == nil {
		defer rows.Close()
		for rows.Next() {
			var name string
			var tCalls, mCalls, blocks int
			if rows.Scan(&name, &tCalls, &mCalls, &blocks) == nil {
				a := getAgent(name)
				a.ToolCalls += tCalls
				a.MCPCalls += mCalls
				a.Blocks += blocks
			}
		}
	}
	for _, a := range agentMap {
		out.ByAgent = append(out.ByAgent, *a)
	}
	sort.Slice(out.ByAgent, func(i, j int) bool {
		li := out.ByAgent[i].LLMCalls + out.ByAgent[i].ToolCalls + out.ByAgent[i].MCPCalls
		lj := out.ByAgent[j].LLMCalls + out.ByAgent[j].ToolCalls + out.ByAgent[j].MCPCalls
		if li != lj {
			return li > lj
		}
		return out.ByAgent[i].Agent < out.ByAgent[j].Agent
	})

	// 7. By Tool / MCP
	execWhere, execArgs := buildAuditObsWhere(f, true)
	if rows, err := d.Query(`
SELECT COALESCE(NULLIF(tool_name,''), 'unknown'),
       CASE WHEN BOOL_OR(category = 'mcp' OR tool_name ILIKE 'mcp__%') THEN 'mcp' ELSE 'tool' END,
       COUNT(*),
       COALESCE(SUM(CASE WHEN action = 'allow' THEN 1 ELSE 0 END), 0),
       COALESCE(SUM(CASE WHEN action = 'block' THEN 1 ELSE 0 END), 0),
       MAX(ts)
FROM guardrail_audit`+execWhere+`
GROUP BY 1
ORDER BY 3 DESC, 1 ASC
LIMIT 100`, execArgs...); err == nil {
		defer rows.Close()
		for rows.Next() {
			var ts ObservabilityToolStat
			if rows.Scan(&ts.ToolName, &ts.Kind, &ts.Calls, &ts.Allows, &ts.Blocks, &ts.LastSeen) == nil {
				out.ByTool = append(out.ByTool, ts)
			}
		}
	}

	// 8. Filter options (global unfiltered lists so selectors stay useful)
	if rows, err := d.Query(`SELECT DISTINCT model FROM llm_usage WHERE COALESCE(model,'') <> '' ORDER BY model`); err == nil {
		defer rows.Close()
		for rows.Next() {
			var m string
			if rows.Scan(&m) == nil {
				out.AvailableModels = append(out.AvailableModels, m)
			}
		}
	}
	agentSet := map[string]bool{}
	if rows, err := d.Query(`SELECT DISTINCT COALESCE(NULLIF(worker,''), 'chat/other') FROM llm_usage UNION SELECT DISTINCT COALESCE(NULLIF(agent_lane,''), 'system') FROM guardrail_audit`); err == nil {
		defer rows.Close()
		for rows.Next() {
			var a string
			if rows.Scan(&a) == nil && a != "" {
				agentSet[a] = true
			}
		}
	}
	for a := range agentSet {
		out.AvailableAgents = append(out.AvailableAgents, a)
	}
	sort.Strings(out.AvailableAgents)

	if rows, err := d.Query(`SELECT id, COALESCE(NULLIF(name,''), LEFT(description, 60), 'Task #' || id::text) FROM tasks ORDER BY id DESC LIMIT 50`); err == nil {
		defer rows.Close()
		for rows.Next() {
			var opt ObservabilityTaskOption
			if rows.Scan(&opt.ID, &opt.Name) == nil {
				out.AvailableTasks = append(out.AvailableTasks, opt)
			}
		}
	}

	return out, nil
}

// ListObservabilityLLMCalls returns paginated llm_usage entries newest-first.
func (d *DB) ListObservabilityLLMCalls(f ObservabilityFilter) (ObservabilityLLMPage, error) {
	out := ObservabilityLLMPage{Items: []ObservabilityLLMCall{}}
	if d == nil {
		return out, nil
	}
	limit := f.Limit
	if limit <= 0 {
		limit = 50
	}
	if limit > 200 {
		limit = 200
	}
	offset := f.Offset
	if offset < 0 {
		offset = 0
	}
	whereSQL, args := buildLLMWhere(f)
	if err := d.QueryRow("SELECT COUNT(*) FROM llm_usage"+whereSQL, args...).Scan(&out.Total); err != nil {
		return out, err
	}
	listArgs := append(append([]any(nil), args...), limit, offset)
	rows, err := d.Query(fmt.Sprintf(`
SELECT id, ts, COALESCE(task_id,''), COALESCE(worker,''), COALESCE(model,''),
       COALESCE(profile_name,''), latency_ms, input_tokens, output_tokens,
       cache_read, cache_write, COALESCE(status,'ok')
FROM llm_usage%s
ORDER BY id DESC
LIMIT $%d OFFSET $%d`, whereSQL, len(args)+1, len(args)+2), listArgs...)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	for rows.Next() {
		var c ObservabilityLLMCall
		if err := rows.Scan(
			&c.ID, &c.TS, &c.TaskID, &c.Worker, &c.Model, &c.ProfileName,
			&c.LatencyMS, &c.InputTokens, &c.OutputTokens, &c.CacheRead, &c.CacheWrite, &c.Status,
		); err != nil {
			return out, err
		}
		out.Items = append(out.Items, c)
	}
	return out, rows.Err()
}

// ListObservabilityToolCalls returns paginated tool & MCP executions from guardrail_audit.
func (d *DB) ListObservabilityToolCalls(f ObservabilityFilter) (ObservabilityToolPage, error) {
	out := ObservabilityToolPage{Items: []ObservabilityToolCall{}}
	if d == nil {
		return out, nil
	}
	limit := f.Limit
	if limit <= 0 {
		limit = 50
	}
	if limit > 200 {
		limit = 200
	}
	offset := f.Offset
	if offset < 0 {
		offset = 0
	}
	whereSQL, args := buildAuditObsWhere(f, true)
	if err := d.QueryRow("SELECT COUNT(*) FROM guardrail_audit"+whereSQL, args...).Scan(&out.Total); err != nil {
		return out, err
	}
	listArgs := append(append([]any(nil), args...), limit, offset)
	rows, err := d.Query(fmt.Sprintf(`
SELECT id, ts, task_id, agent_lane,
       CASE WHEN category = 'mcp' OR tool_name ILIKE 'mcp__%%' THEN 'mcp' ELSE 'tool' END,
       category, action, rule_id, tool_name, target, reason, detail
FROM guardrail_audit%s
ORDER BY id DESC
LIMIT $%d OFFSET $%d`, whereSQL, len(args)+1, len(args)+2), listArgs...)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	for rows.Next() {
		var item ObservabilityToolCall
		var detailBytes []byte
		if err := rows.Scan(
			&item.ID, &item.TS, &item.TaskID, &item.AgentLane, &item.Kind,
			&item.Category, &item.Action, &item.RuleID, &item.ToolName, &item.Target, &item.Reason, &detailBytes,
		); err != nil {
			return out, err
		}
		if len(detailBytes) > 0 {
			item.Detail = json.RawMessage(detailBytes)
		}
		out.Items = append(out.Items, item)
	}
	return out, rows.Err()
}
