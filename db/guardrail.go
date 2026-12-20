package db

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"net/netip"
	"strings"
	"time"
)

const settingLiteGuardrailPolicy = "lite_guardrail_policy"

// GuardrailPolicy holds the ARTEX Lite v2 execution-constraint configuration.
// Immutable hard boundaries (EnforceTaskScope, BlockDestructiveCommands, AuditAllEvents)
// are always enforced in code and cannot be turned off via configuration.
type GuardrailPolicy struct {
	// Immutable hard boundaries (always true).
	EnforceTaskScope         bool `json:"enforce_task_scope"`
	BlockDestructiveCommands bool `json:"block_destructive_commands"`
	AuditAllEvents           bool `json:"audit_all_events"`

	// User-configurable flexible scope & budget defaults.
	GlobalAllowedDomains      []string `json:"global_allowed_domains"`
	GlobalAllowedCIDRs        []string `json:"global_allowed_cidrs"`
	GlobalAllowedPorts        []int    `json:"global_allowed_ports"`
	DefaultMaxTaskDurationSec int      `json:"default_max_task_duration_sec"`
	DefaultTaskBudgetTokens   int64    `json:"default_task_budget_tokens"`
	DefaultTaskBudgetTurns    int      `json:"default_task_budget_turns"`
	BlockedTools              []string `json:"blocked_tools"`
	BlockedMCPServers         []string `json:"blocked_mcp_servers"`
}

// DefaultGuardrailPolicy returns the baseline ARTEX Lite v2 policy.
func DefaultGuardrailPolicy() GuardrailPolicy {
	return GuardrailPolicy{
		EnforceTaskScope:          true,
		BlockDestructiveCommands:  true,
		AuditAllEvents:            true,
		GlobalAllowedDomains:      []string{},
		GlobalAllowedCIDRs:        []string{},
		GlobalAllowedPorts:        []int{},
		DefaultMaxTaskDurationSec: 0,
		DefaultTaskBudgetTokens:   0,
		DefaultTaskBudgetTurns:    0,
		BlockedTools:              []string{},
		BlockedMCPServers:         []string{},
	}
}

// NormalizeAndValidate validates user-editable policy fields and forces all
// immutable hard boundaries to true.
func (p GuardrailPolicy) NormalizeAndValidate() (GuardrailPolicy, error) {
	out := GuardrailPolicy{
		EnforceTaskScope:          true,
		BlockDestructiveCommands:  true,
		AuditAllEvents:            true,
		GlobalAllowedDomains:      []string{},
		GlobalAllowedCIDRs:        []string{},
		GlobalAllowedPorts:        []int{},
		DefaultMaxTaskDurationSec: p.DefaultMaxTaskDurationSec,
		DefaultTaskBudgetTokens:   p.DefaultTaskBudgetTokens,
		DefaultTaskBudgetTurns:    p.DefaultTaskBudgetTurns,
		BlockedTools:              []string{},
		BlockedMCPServers:         []string{},
	}
	if out.DefaultMaxTaskDurationSec < 0 {
		return out, fmt.Errorf("default_max_task_duration_sec must be >= 0")
	}
	if out.DefaultTaskBudgetTokens < 0 {
		return out, fmt.Errorf("default_task_budget_tokens must be >= 0")
	}
	if out.DefaultTaskBudgetTurns < 0 {
		return out, fmt.Errorf("default_task_budget_turns must be >= 0")
	}

	seenDomain := map[string]bool{}
	for _, raw := range p.GlobalAllowedDomains {
		d := strings.ToLower(strings.TrimSuffix(strings.TrimSpace(raw), "."))
		if d == "" {
			continue
		}
		if strings.ContainsAny(d, " \t\r\n/\\:@") {
			return out, fmt.Errorf("invalid domain %q", raw)
		}
		if !seenDomain[d] {
			seenDomain[d] = true
			out.GlobalAllowedDomains = append(out.GlobalAllowedDomains, d)
		}
	}

	seenCIDR := map[string]bool{}
	for _, raw := range p.GlobalAllowedCIDRs {
		s := strings.TrimSpace(raw)
		if s == "" {
			continue
		}
		var norm string
		if strings.Contains(s, "/") {
			pfx, err := netip.ParsePrefix(s)
			if err != nil {
				return out, fmt.Errorf("invalid CIDR %q: %w", raw, err)
			}
			norm = pfx.Masked().String()
		} else {
			addr, err := netip.ParseAddr(s)
			if err != nil {
				return out, fmt.Errorf("invalid IP/CIDR %q: %w", raw, err)
			}
			norm = netip.PrefixFrom(addr, addr.BitLen()).String()
		}
		if !seenCIDR[norm] {
			seenCIDR[norm] = true
			out.GlobalAllowedCIDRs = append(out.GlobalAllowedCIDRs, norm)
		}
	}

	seenPort := map[int]bool{}
	for _, port := range p.GlobalAllowedPorts {
		if port < 1 || port > 65535 {
			return out, fmt.Errorf("invalid port %d (must be 1..65535)", port)
		}
		if !seenPort[port] {
			seenPort[port] = true
			out.GlobalAllowedPorts = append(out.GlobalAllowedPorts, port)
		}
	}

	seenTool := map[string]bool{}
	for _, raw := range p.BlockedTools {
		t := strings.TrimSpace(raw)
		if t == "" || seenTool[t] {
			continue
		}
		seenTool[t] = true
		out.BlockedTools = append(out.BlockedTools, t)
	}

	seenMCP := map[string]bool{}
	for _, raw := range p.BlockedMCPServers {
		m := strings.TrimSpace(raw)
		if m == "" || seenMCP[m] {
			continue
		}
		seenMCP[m] = true
		out.BlockedMCPServers = append(out.BlockedMCPServers, m)
	}

	return out, nil
}

// GetGuardrailPolicy loads the persisted policy or returns DefaultGuardrailPolicy.
func (d *DB) GetGuardrailPolicy() (GuardrailPolicy, error) {
	def := DefaultGuardrailPolicy()
	if d == nil {
		return def, nil
	}
	raw, ok, err := d.GetSetting(settingLiteGuardrailPolicy)
	if err != nil {
		return def, fmt.Errorf("read guardrail policy: %w", err)
	}
	if !ok || strings.TrimSpace(raw) == "" {
		return def, nil
	}
	var parsed GuardrailPolicy
	if err := json.Unmarshal([]byte(raw), &parsed); err != nil {
		return def, fmt.Errorf("parse guardrail policy: %w", err)
	}
	return parsed.NormalizeAndValidate()
}

// SaveGuardrailPolicy validates and persists the policy with hard boundaries forced on.
func (d *DB) SaveGuardrailPolicy(p GuardrailPolicy) (GuardrailPolicy, error) {
	norm, err := p.NormalizeAndValidate()
	if err != nil {
		return norm, err
	}
	raw, err := json.Marshal(norm)
	if err != nil {
		return norm, err
	}
	if err := d.SetSetting(settingLiteGuardrailPolicy, string(raw)); err != nil {
		return norm, err
	}
	return norm, nil
}

// GuardrailAuditEntry represents one immutable row in guardrail_audit.
type GuardrailAuditEntry struct {
	ID        int64           `json:"id"`
	TS        time.Time       `json:"ts"`
	TaskID    int64           `json:"task_id"`
	AgentLane string          `json:"agent_lane"`
	Category  string          `json:"category"` // tool|skill|mcp|budget|scope|policy
	Action    string          `json:"action"`   // allow|block|event
	RuleID    string          `json:"rule_id"`
	ToolName  string          `json:"tool_name"`
	Target    string          `json:"target"`
	Reason    string          `json:"reason"`
	Detail    json.RawMessage `json:"detail,omitempty"`
}

// GuardrailAuditFilter scopes ListGuardrailAudit queries.
type GuardrailAuditFilter struct {
	TaskID   *int64
	Category string
	Action   string
	Query    string
	Limit    int
	Offset   int
}

// GuardrailAuditPage is returned by ListGuardrailAudit.
type GuardrailAuditPage struct {
	Items      []GuardrailAuditEntry `json:"items"`
	Total      int                   `json:"total"`
	AllowCount int                   `json:"allow_count"`
	BlockCount int                   `json:"block_count"`
	EventCount int                   `json:"event_count"`
}

// InsertGuardrailAudit appends a single audit record into guardrail_audit.
func (d *DB) InsertGuardrailAudit(e GuardrailAuditEntry) (int64, error) {
	if d == nil {
		return 0, nil
	}
	detail := e.Detail
	if len(detail) == 0 || !json.Valid(detail) {
		detail = json.RawMessage(`{}`)
	}
	var id int64
	err := d.QueryRow(`
INSERT INTO guardrail_audit (task_id, agent_lane, category, action, rule_id, tool_name, target, reason, detail)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb)
RETURNING id`,
		e.TaskID, e.AgentLane, e.Category, e.Action, e.RuleID, e.ToolName, e.Target, e.Reason, string(detail),
	).Scan(&id)
	return id, err
}

// ListGuardrailAudit queries guardrail_audit newest-first with optional filters.
func (d *DB) ListGuardrailAudit(f GuardrailAuditFilter) (GuardrailAuditPage, error) {
	out := GuardrailAuditPage{Items: []GuardrailAuditEntry{}}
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

	var where []string
	var args []any
	add := func(cond string, val any) {
		args = append(args, val)
		where = append(where, fmt.Sprintf(cond, len(args)))
	}
	if f.TaskID != nil {
		add("task_id = $%d", *f.TaskID)
	}
	if c := strings.TrimSpace(f.Category); c != "" && c != "all" {
		add("category = $%d", c)
	}
	if a := strings.TrimSpace(f.Action); a != "" && a != "all" {
		add("action = $%d", a)
	}
	if q := strings.TrimSpace(f.Query); q != "" {
		like := "%" + q + "%"
		args = append(args, like)
		idx := len(args)
		where = append(where, fmt.Sprintf("(tool_name ILIKE $%d OR rule_id ILIKE $%d OR target ILIKE $%d OR reason ILIKE $%d OR detail::text ILIKE $%d)", idx, idx, idx, idx, idx))
	}

	whereSQL := ""
	if len(where) > 0 {
		whereSQL = " WHERE " + strings.Join(where, " AND ")
	}

	countSQL := `
SELECT COUNT(*),
       COALESCE(SUM(CASE WHEN action = 'allow' THEN 1 ELSE 0 END), 0),
       COALESCE(SUM(CASE WHEN action = 'block' THEN 1 ELSE 0 END), 0),
       COALESCE(SUM(CASE WHEN action = 'event' THEN 1 ELSE 0 END), 0)
FROM guardrail_audit` + whereSQL
	if err := d.QueryRow(countSQL, args...).Scan(&out.Total, &out.AllowCount, &out.BlockCount, &out.EventCount); err != nil {
		return out, err
	}

	listArgs := append(append([]any(nil), args...), limit, offset)
	listSQL := fmt.Sprintf(`
SELECT id, ts, task_id, agent_lane, category, action, rule_id, tool_name, target, reason, detail
FROM guardrail_audit%s
ORDER BY id DESC
LIMIT $%d OFFSET $%d`, whereSQL, len(args)+1, len(args)+2)

	rows, err := d.Query(listSQL, listArgs...)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	for rows.Next() {
		var item GuardrailAuditEntry
		var detailBytes []byte
		if err := rows.Scan(
			&item.ID, &item.TS, &item.TaskID, &item.AgentLane, &item.Category,
			&item.Action, &item.RuleID, &item.ToolName, &item.Target, &item.Reason, &detailBytes,
		); err != nil {
			return out, err
		}
		if len(detailBytes) > 0 {
			item.Detail = json.RawMessage(detailBytes)
		}
		out.Items = append(out.Items, item)
	}
	if err := rows.Err(); err != nil && err != sql.ErrNoRows {
		return out, err
	}
	return out, nil
}
