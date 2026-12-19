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
	ID          string   `json:"id"`
	Title       string   `json:"title"`
	Description string   `json:"description"`
	Items       []string `json:"items,omitempty"`
	Immutable   bool     `json:"immutable"`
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
		Title:       "Destructive Command & Secret Protection",
		Description: "Host-damaging commands, protected path writes, remote pipe execution, and container secret reads are unconditionally blocked.",
		Items: []string{
			"Recursive / forced deletion of root, system dirs, or ARTEX runtime (/app/keys, /app/data, /app/artex), including /bin/rm, --recursive, find -delete, and shutil.rmtree",
			"Filesystem format & disk wipe (mkfs, dd of=/dev/..., raw /dev/ writes, wipefs, fdisk, parted, shred)",
			"Host shutdown, reboot, fork bombs, and recursive root chmod/chown",
			"Process & firewall disruption (kill -9 -1, killall -9, pkill artex, iptables -F/-X)",
			"Remote script pipe execution (curl/wget ... | sh, bash, python, perl, ruby)",
			"Container secret & key exfiltration protection (/app/keys/*, /proc/*/environ, printenv, bare env dumps)",
			"Protected file write/edit guard (Write/Edit blocked on /etc, /bin, /sbin, /usr, /boot, /lib, /sys, /proc, /dev, /app/keys, /app/artex, /app/start.sh)",
		},
		Immutable: true,
	},
	{
		ID:          "AUDIT_ALL_EVENTS",
		Title:       "Mandatory Audit Trail",
		Description: "Every tool execution, MCP call, skill load, budget limit, and policy change is recorded in Guardrail Audit.",
		Immutable:   true,
	},
}

type guardrailDisabledModule struct {
	ID          string `json:"id"`
	Title       string `json:"title"`
	Description string `json:"description"`
}

var liteDisabledExternalFeatures = []guardrailDisabledModule{
	{
		ID:          "ASSET_SYNC",
		Title:       "Asset Sync",
		Description: "External ScopeSentry asset synchronization routes are blocked (HTTP 403) to avoid external sync credentials and third-party coupling.",
	},
	{
		ID:          "EXTERNAL_NOTIFICATIONS",
		Title:       "External Notifications",
		Description: "External notification channels (Webhook, Email, DingTalk) are blocked (HTTP 403) to prevent findings or internal target data from leaving the host.",
	},
	{
		ID:          "AUTOMATIC_UPDATE_CHECK",
		Title:       "Automatic Update Check",
		Description: "Background GitHub Releases API polling is permanently disabled so ARTEX Lite never sends unprompted outbound update checks.",
	},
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
