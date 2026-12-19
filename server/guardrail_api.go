package server

import (
	"encoding/json"
	"net/http"
	"strconv"
	"strings"

	"github.com/Autumn-27/artex/db"
	"github.com/Autumn-27/artex/liteguard"
)

type guardrailHardBoundary struct {
	ID          string `json:"id"`
	Title       string `json:"title"`
	Description string `json:"description"`
	Immutable   bool   `json:"immutable"`
}

var liteHardBoundaries = []guardrailHardBoundary{
	{
		ID:          liteguard.RuleHardScopeEmpty,
		Title:       "Mandatory Scope Enforcement (Fail-Closed)",
		Description: "All outbound network targets are blocked unless authorized by TaskScope or Global Scope Allowlist.",
		Immutable:   true,
	},
	{
		ID:          liteguard.RuleHardScopeViolation,
		Title:       "Out-of-Scope Target Block",
		Description: "Requests outside authorized domains, IPs/CIDRs, or ports are blocked across all tools and MCP servers.",
		Immutable:   true,
	},
	{
		ID:          liteguard.RuleHardDestructiveCmd,
		Title:       "Destructive Command Block",
		Description: "System-damaging commands (rm -rf /, mkfs, dd to raw disks, shutdown/reboot, fork bombs) are unconditionally blocked.",
		Immutable:   true,
	},
	{
		ID:          "AUDIT_ALL_EVENTS",
		Title:       "Mandatory Audit Trail",
		Description: "Every tool execution, MCP call, skill load, budget limit, and policy change is recorded in Guardrail Audit.",
		Immutable:   true,
	},
}

var liteDisabledExternalFeatures = []string{
	"Asset Sync",
	"External Web Search",
	"External Notifications",
	"Automatic Update Check",
}

// GET /api/guardrail/policy
func (s *Server) getGuardrailPolicy(w http.ResponseWriter, _ *http.Request) {
	pg := s.pg(w)
	if pg == nil {
		return
	}
	policy, err := pg.GetGuardrailPolicy()
	if err != nil {
		writeErr(w, 500, err.Error())
		return
	}
	writeJSON(w, 200, map[string]any{
		"mode":                      "lite-v2",
		"policy":                    policy,
		"hard_boundaries":           liteHardBoundaries,
		"disabled_external_modules": liteDisabledExternalFeatures,
	})
}

// PUT /api/guardrail/policy
func (s *Server) saveGuardrailPolicy(w http.ResponseWriter, r *http.Request) {
	pg := s.pg(w)
	if pg == nil {
		return
	}
	var incoming db.GuardrailPolicy
	if err := json.NewDecoder(r.Body).Decode(&incoming); err != nil {
		writeErr(w, 400, "invalid JSON: "+err.Error())
		return
	}
	saved, err := pg.SaveGuardrailPolicy(incoming)
	if err != nil {
		writeErr(w, 400, err.Error())
		return
	}
	detail, _ := json.Marshal(saved)
	_, _ = pg.InsertGuardrailAudit(db.GuardrailAuditEntry{
		TaskID:    0,
		AgentLane: "local-user",
		Category:  "policy",
		Action:    "event",
		RuleID:    liteguard.RulePolicyUpdated,
		ToolName:  "guardrail_policy",
		Reason:    "guardrail policy updated",
		Detail:    detail,
	})
	writeJSON(w, 200, map[string]any{
		"mode":                      "lite-v2",
		"policy":                    saved,
		"hard_boundaries":           liteHardBoundaries,
		"disabled_external_modules": liteDisabledExternalFeatures,
	})
}

// GET /api/guardrail/audit
func (s *Server) listGuardrailAudit(w http.ResponseWriter, r *http.Request) {
	pg := s.pg(w)
	if pg == nil {
		return
	}
	q := r.URL.Query()
	filter := db.GuardrailAuditFilter{
		Category: strings.TrimSpace(q.Get("category")),
		Action:   strings.TrimSpace(q.Get("action")),
		Query:    strings.TrimSpace(q.Get("q")),
	}
	if rawTask := strings.TrimSpace(q.Get("task_id")); rawTask != "" && rawTask != "all" {
		id, err := strconv.ParseInt(rawTask, 10, 64)
		if err != nil || id < 0 {
			writeErr(w, 400, "invalid task_id")
			return
		}
		filter.TaskID = &id
	}
	if rawLimit := strings.TrimSpace(q.Get("limit")); rawLimit != "" {
		n, err := strconv.Atoi(rawLimit)
		if err != nil || n <= 0 {
			writeErr(w, 400, "invalid limit")
			return
		}
		filter.Limit = n
	}
	if rawOffset := strings.TrimSpace(q.Get("offset")); rawOffset != "" {
		n, err := strconv.Atoi(rawOffset)
		if err != nil || n < 0 {
			writeErr(w, 400, "invalid offset")
			return
		}
		filter.Offset = n
	}
	page, err := pg.ListGuardrailAudit(filter)
	if err != nil {
		writeErr(w, 500, err.Error())
		return
	}
	writeJSON(w, 200, page)
}
