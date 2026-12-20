// Package liteguard implements the ARTEX Lite v2 scope-centric agent harness:
//  1. Immutable hard blocks: destructive host commands and out-of-scope network
//     targets (fail-closed when TaskScope and global allowed scope are empty).
//  2. Flexible user-configured policy checks: blocked tools and blocked MCP servers.
//  3. Mandatory append-only audit trail for tool calls, MCP invocations, skill
//     loads, budget exhaustion, and policy updates.
package liteguard

import (
	"context"
	"encoding/json"
	"fmt"
	"net"
	"net/netip"
	"path"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/Autumn-27/artex/agent"
	"github.com/Autumn-27/artex/db"
	"github.com/Autumn-27/artex/intercept"
	"github.com/Autumn-27/artex/llmrec"
	"github.com/Autumn-27/artex/obstrace"
	"github.com/Autumn-27/norma/transcript"
)

// Rule IDs recorded in guardrail_audit.
const (
	RuleHardDestructiveCmd = "HARD_DESTRUCTIVE_CMD"
	RuleHardScopeEmpty     = "HARD_SCOPE_EMPTY"
	RuleHardScopeViolation = "HARD_SCOPE_VIOLATION"
	RuleHardScopePort      = "HARD_SCOPE_PORT_BLOCKED"
	RulePolicyToolBlocked  = "POLICY_TOOL_BLOCKED"
	RulePolicyMCPBlocked   = "POLICY_MCP_BLOCKED"
	RuleScopeAllow         = "SCOPE_ALLOW"
	RuleToolAllow          = "TOOL_ALLOW"
	RuleMCPAllow           = "MCP_ALLOW"
	RuleSkillLoad          = "SKILL_LOAD"
	RuleBudgetExceeded     = "BUDGET_EXCEEDED"
	RulePolicyUpdated      = "POLICY_UPDATED"
)

// Store abstracts the DB methods needed by Harness so unit tests can run without PostgreSQL.
type Store interface {
	GetGuardrailPolicy() (db.GuardrailPolicy, error)
	InsertGuardrailAudit(e db.GuardrailAuditEntry) (int64, error)
	ListTaskScope(taskID int64) ([]db.TaskScope, error)
}

type dbStore struct {
	pg *db.DB
}

func (s dbStore) GetGuardrailPolicy() (db.GuardrailPolicy, error) {
	return s.pg.GetGuardrailPolicy()
}

func (s dbStore) InsertGuardrailAudit(e db.GuardrailAuditEntry) (int64, error) {
	return s.pg.InsertGuardrailAudit(e)
}

func (s dbStore) ListTaskScope(taskID int64) ([]db.TaskScope, error) {
	if s.pg == nil || taskID <= 0 {
		return nil, nil
	}
	return s.pg.Assets().ListTaskScope(taskID)
}

// NewDBStore adapts *db.DB to Store.
func NewDBStore(pg *db.DB) Store {
	if pg == nil {
		return nil
	}
	return dbStore{pg: pg}
}

// Harness enforces ARTEX Lite v2 execution constraints and writes audit records.
type Harness struct {
	store  Store
	taskID int64 // fallback task ID when ctx has no RunInfo.TaskID
}

// NewHarness creates a Harness backed by store. taskID may be 0 for chat sessions.
func NewHarness(store Store, taskID int64) *Harness {
	return &Harness{store: store, taskID: taskID}
}

// EvaluateToolCall implements guard.LiteEvaluator.
// It runs before every tool invocation across Planner, Worker, Main, and Chat lanes.
func (h *Harness) EvaluateToolCall(ctx context.Context, toolName string, input []byte) (bool, string) {
	if h == nil || h.store == nil {
		return false, ""
	}
	run := agent.RunInfoFrom(ctx)
	taskID := run.TaskID
	if taskID == 0 {
		taskID = h.taskID
	}
	lane := llmrec.WorkerFrom(ctx)
	if lane == "" {
		if run.SessionID != "" {
			lane = "chat"
		} else if taskID > 0 {
			lane = "worker"
		} else {
			lane = "system"
		}
	}

	sessionID := strings.TrimSpace(run.SessionID)
	if sessionID == "" {
		sessionID = strings.TrimSpace(transcript.SessionIDFrom(ctx))
	}
	intentID := run.IntentID

	effTool, effInput := unwrapExtraTool(toolName, input)
	mcpServer, isMCP := parseMCPServer(effTool)
	category := "tool"
	if isMCP {
		category = "mcp"
	}
	basePreview := targetPreview(effTool, effInput, mcpServer)

	policy, err := h.store.GetGuardrailPolicy()
	if err != nil {
		// Fail closed if policy cannot be read.
		reason := fmt.Sprintf("guardrail policy unavailable (fail-closed): %v", err)
		h.auditBlock(ctx, db.GuardrailAuditEntry{
			TaskID: taskID, AgentLane: lane, Category: "policy", Action: "block",
			RuleID: "HARD_POLICY_ERROR", ToolName: effTool, Target: basePreview, Reason: reason,
			Detail: buildAuditDetail(effTool, effInput, sessionID, intentID, mcpServer, "", nil),
		})
		return true, formatBlockMessage("HARD_POLICY_ERROR", reason)
	}

	// 1. Immutable destructive command hard block.
	if ruleID, reason, snippet, blocked := matchDestructiveDetail(effTool, effInput); blocked {
		h.auditBlock(ctx, db.GuardrailAuditEntry{
			TaskID: taskID, AgentLane: lane, Category: category, Action: "block",
			RuleID: ruleID, ToolName: effTool, Target: basePreview, Reason: reason,
			Detail: buildAuditDetail(effTool, effInput, sessionID, intentID, mcpServer, snippet, nil),
		})
		return true, formatBlockMessage(ruleID, reason)
	}

	// 2. Flexible policy: blocked tool or blocked MCP server.
	for _, bt := range policy.BlockedTools {
		if strings.EqualFold(bt, effTool) || strings.EqualFold(bt, toolName) {
			reason := fmt.Sprintf("tool %q is blocked by Guardrail Policy", effTool)
			h.auditBlock(ctx, db.GuardrailAuditEntry{
				TaskID: taskID, AgentLane: lane, Category: category, Action: "block",
				RuleID: RulePolicyToolBlocked, ToolName: effTool, Target: basePreview, Reason: reason,
				Detail: buildAuditDetail(effTool, effInput, sessionID, intentID, mcpServer, "", nil),
			})
			return true, formatBlockMessage(RulePolicyToolBlocked, reason)
		}
	}
	if isMCP {
		for _, bm := range policy.BlockedMCPServers {
			if strings.EqualFold(bm, mcpServer) {
				reason := fmt.Sprintf("MCP server %q is blocked by Guardrail Policy", mcpServer)
				h.auditBlock(ctx, db.GuardrailAuditEntry{
					TaskID: taskID, AgentLane: lane, Category: "mcp", Action: "block",
					RuleID: RulePolicyMCPBlocked, ToolName: effTool, Target: mcpServer, Reason: reason,
					Detail: buildAuditDetail(effTool, effInput, sessionID, intentID, mcpServer, "", nil),
				})
				return true, formatBlockMessage(RulePolicyMCPBlocked, reason)
			}
		}
	}

	// 3. Immutable scope-centric guardrail (TaskScope + global allowed scope, fail-closed).
	targets := intercept.ExtractTargets(toolName, input)
	if isMCP {
		targets = mergeUniqueTargets(targets, extractMCPTargets(effInput))
	}
	if len(targets) > 0 {
		scopes, scopeErr := h.store.ListTaskScope(taskID)
		if scopeErr != nil {
			reason := fmt.Sprintf("failed to load TaskScope (fail-closed): %v", scopeErr)
			h.auditBlock(ctx, db.GuardrailAuditEntry{
				TaskID: taskID, AgentLane: lane, Category: "scope", Action: "block",
				RuleID: RuleHardScopeEmpty, ToolName: effTool, Target: formatTargets(targets), Reason: reason,
				Detail: buildAuditDetail(effTool, effInput, sessionID, intentID, mcpServer, "", targets),
			})
			return true, formatBlockMessage(RuleHardScopeEmpty, reason)
		}
		if ok, ruleID, violated, reason := CheckTargetsAgainstScope(targets, scopes, policy); !ok {
			h.auditBlock(ctx, db.GuardrailAuditEntry{
				TaskID: taskID, AgentLane: lane, Category: "scope", Action: "block",
				RuleID: ruleID, ToolName: effTool, Target: violated, Reason: reason,
				Detail: buildAuditDetail(effTool, effInput, sessionID, intentID, mcpServer, "", targets),
			})
			return true, formatBlockMessage(ruleID, reason)
		}
		h.audit(db.GuardrailAuditEntry{
			TaskID: taskID, AgentLane: lane, Category: category, Action: "allow",
			RuleID: RuleScopeAllow, ToolName: effTool, Target: formatTargets(targets),
			Reason: "target within authorized TaskScope",
			Detail: buildAuditDetail(effTool, effInput, sessionID, intentID, mcpServer, "", targets),
		})
		return false, ""
	}

	// Non-network tool or MCP call without network target: allowed and audited.
	ruleID := RuleToolAllow
	target := basePreview
	if isMCP {
		ruleID = RuleMCPAllow
		target = mcpServer
	}
	h.audit(db.GuardrailAuditEntry{
		TaskID: taskID, AgentLane: lane, Category: category, Action: "allow",
		RuleID: ruleID, ToolName: effTool, Target: target,
		Reason: "allowed by ARTEX Lite harness",
		Detail: buildAuditDetail(effTool, effInput, sessionID, intentID, mcpServer, "", nil),
	})
	return false, ""
}

// RecordSkillLoad logs a skill load event to guardrail_audit.
func RecordSkillLoad(store Store, taskID int64, lane, skillName string, mcps []string) {
	if store == nil {
		return
	}
	detail, _ := json.Marshal(map[string]any{"skill": skillName, "mcps": mcps})
	_, _ = store.InsertGuardrailAudit(db.GuardrailAuditEntry{
		TaskID:    taskID,
		AgentLane: lane,
		Category:  "skill",
		Action:    "event",
		RuleID:    RuleSkillLoad,
		ToolName:  "Skill",
		Target:    skillName,
		Reason:    fmt.Sprintf("skill %q loaded", skillName),
		Detail:    detail,
	})
}

// RecordBudgetExceeded logs a task/intent budget block to guardrail_audit.
func RecordBudgetExceeded(store Store, taskID int64, lane, toolName, reason string) {
	if store == nil {
		return
	}
	_, _ = store.InsertGuardrailAudit(db.GuardrailAuditEntry{
		TaskID:    taskID,
		AgentLane: lane,
		Category:  "budget",
		Action:    "block",
		RuleID:    RuleBudgetExceeded,
		ToolName:  toolName,
		Reason:    reason,
	})
}

func (h *Harness) audit(e db.GuardrailAuditEntry) {
	_, _ = h.store.InsertGuardrailAudit(e)
}

func (h *Harness) auditBlock(ctx context.Context, e db.GuardrailAuditEntry) {
	auditID, _ := h.store.InsertGuardrailAudit(e)
	now := time.Now().UTC()
	attrs := map[string]any{
		"artex.audit_id":  auditID,
		"artex.category":  e.Category,
		"artex.action":    e.Action,
		"artex.rule_id":   e.RuleID,
		"artex.tool_name": e.ToolName,
		"artex.target":    e.Target,
		"artex.reason":    e.Reason,
	}
	var detailMap map[string]any
	if len(e.Detail) > 0 && json.Unmarshal(e.Detail, &detailMap) == nil {
		for k, v := range detailMap {
			attrs["artex.detail."+k] = v
		}
	}
	obstrace.RecordInstant(ctx, obstrace.SpanInput{
		TaskID:    e.TaskID,
		AgentLane: e.AgentLane,
		Kind:      "guardrail",
		Name:      fmt.Sprintf("Blocked · %s (%s)", e.ToolName, e.RuleID),
		Attrs:     attrs,
	}, now, now.Add(5*time.Millisecond), "blocked")
}

func formatBlockMessage(ruleID, reason string) string {
	return fmt.Sprintf("[ARTEX Lite Guardrail · %s] Execution blocked: %s. Do not attempt to bypass this constraint.", ruleID, reason)
}

func unwrapExtraTool(toolName string, input []byte) (string, []byte) {
	if toolName != "ExecuteExtraTool" {
		return toolName, input
	}
	var in struct {
		ToolName string          `json:"tool_name"`
		Params   json.RawMessage `json:"params"`
	}
	if json.Unmarshal(input, &in) == nil && in.ToolName != "" && in.ToolName != "ExecuteExtraTool" {
		return in.ToolName, in.Params
	}
	return toolName, input
}

func parseMCPServer(toolName string) (string, bool) {
	if !strings.HasPrefix(toolName, "mcp__") {
		return "", false
	}
	rest := strings.TrimPrefix(toolName, "mcp__")
	if idx := strings.Index(rest, "__"); idx > 0 {
		return rest[:idx], true
	}
	return rest, true
}

var mcpTargetKeys = map[string]bool{
	"host":      true,
	"hostname":  true,
	"hosts":     true,
	"domain":    true,
	"domains":   true,
	"fqdn":      true,
	"target":    true,
	"targets":   true,
	"url":       true,
	"urls":      true,
	"endpoint":  true,
	"address":   true,
	"ip":        true,
	"ips":       true,
	"server":    true,
	"site":      true,
}

// extractMCPTargets extracts bare hostnames, IPs, CIDRs, or URLs passed under
// explicit network-target parameter keys in MCP tool arguments (e.g.
// {"hostname":"example.com"}). Generic shell scanning intentionally skips bare
// hostnames to avoid filename false positives, so MCP tools need this explicit
// key-aware pass to keep scope enforcement airtight.
func extractMCPTargets(input []byte) []intercept.Target {
	if len(input) == 0 {
		return nil
	}
	var root any
	if json.Unmarshal(input, &root) != nil {
		return nil
	}
	var out []intercept.Target
	var walk func(v any, underTargetKey bool)
	walk = func(v any, underTargetKey bool) {
		switch tv := v.(type) {
		case map[string]any:
			for k, child := range tv {
				walk(child, underTargetKey || mcpTargetKeys[strings.ToLower(strings.TrimSpace(k))])
			}
		case []any:
			for _, child := range tv {
				walk(child, underTargetKey)
			}
		case string:
			if !underTargetKey {
				return
			}
			for _, tok := range strings.FieldsFunc(tv, func(r rune) bool {
				return r == ',' || r == ' ' || r == '\n' || r == '\t'
			}) {
				if t, ok := intercept.NormalizeTarget(strings.TrimSpace(tok)); ok {
					out = append(out, t)
				}
			}
		}
	}
	walk(root, false)
	return out
}

func mergeUniqueTargets(base, extra []intercept.Target) []intercept.Target {
	if len(extra) == 0 {
		return base
	}
	seen := make(map[intercept.Target]bool, len(base)+len(extra))
	out := make([]intercept.Target, 0, len(base)+len(extra))
	for _, t := range base {
		if !seen[t] {
			seen[t] = true
			out = append(out, t)
		}
	}
	for _, t := range extra {
		if !seen[t] {
			seen[t] = true
			out = append(out, t)
		}
	}
	return out
}

func formatTargets(targets []intercept.Target) string {
	parts := make([]string, 0, len(targets))
	for _, t := range targets {
		if t.Port > 0 {
			parts = append(parts, net.JoinHostPort(t.Host, strconv.Itoa(t.Port)))
		} else {
			parts = append(parts, t.Host)
		}
	}
	return strings.Join(parts, ", ")
}

type destructiveRule struct {
	pattern *regexp.Regexp
	reason  string
}

var destructivePatterns = []destructiveRule{
	{
		pattern: regexp.MustCompile(`(?i)(?:^|[;&|(\s])(?:\\|/bin/|/usr/bin/)?rm\s+(?:(?:-[a-zA-Z]*[rf][a-zA-Z]*|--recursive|--force|--no-preserve-root)\s+)+(?:/(?:\s|$|\*|(?:etc|bin|sbin|usr|var|boot|lib|lib64|sys|proc|dev|root|app/keys|app/artex)\b))`),
		reason:  "destructive recursive deletion targeting root, critical system path, or ARTEX runtime data",
	},
	{
		pattern: regexp.MustCompile(`(?i)\bfind\s+/(?:\s|(?:etc|bin|sbin|usr|var|boot|lib|lib64|sys|proc|dev|root|app)\b)[^\n]*\s-delete\b`),
		reason:  "destructive find -delete targeting root, system path, or ARTEX runtime",
	},
	{
		pattern: regexp.MustCompile(`(?i)\bshutil\.rmtree\s*\(\s*["']/(?:["']|(?:etc|bin|sbin|usr|var|boot|lib|lib64|sys|proc|dev|root|app/keys|app/data))`),
		reason:  "Python shutil.rmtree targeting root, system path, or ARTEX runtime is forbidden",
	},
	{
		pattern: regexp.MustCompile(`(?i)\bmkfs(\.[a-z0-9]+)?\b`),
		reason:  "filesystem formatting command (mkfs) is forbidden",
	},
	{
		pattern: regexp.MustCompile(`(?i)\bdd\b[^\n]*\bof=/dev/(sd|hd|vd|nvme|xvd|mmcblk|disk)`),
		reason:  "raw block device overwrite (dd of=/dev/...) is forbidden",
	},
	{
		pattern: regexp.MustCompile(`(?i)(?:>|tee\s+(-a\s+)?)\s*/dev/(sd|hd|vd|nvme|xvd|disk)`),
		reason:  "direct write to raw block device is forbidden",
	},
	{
		pattern: regexp.MustCompile(`(?i)\b(wipefs|fdisk|parted|shred\s+.*\/dev\/)\b`),
		reason:  "disk partitioning or device wipe command is forbidden",
	},
	{
		pattern: regexp.MustCompile(`(?i)(?:^|[;&|]\s*)(shutdown|reboot|poweroff|halt|init\s+[06]|systemctl\s+(poweroff|reboot|halt))\b`),
		reason:  "host shutdown/reboot command is forbidden",
	},
	{
		pattern: regexp.MustCompile(`:\(\)\s*\{\s*:\s*\|\s*:\s*&\s*\}\s*;`),
		reason:  "fork bomb pattern is forbidden",
	},
	{
		pattern: regexp.MustCompile(`(?i)\b(chmod|chown)\s+(-[a-zA-Z]*R[a-zA-Z]*\s+)+[^\n]*\s+/(?:\s|$)`),
		reason:  "recursive permission/ownership change on root filesystem is forbidden",
	},
	{
		pattern: regexp.MustCompile(`(?i)(?:^|[;&|(\s])(?:kill\s+(?:-9|-KILL|-SIGKILL)\s+-1\b|killall\s+-9\b|pkill\b[^\n]*\bartex\b|iptables\s+(?:-F|--flush|-X|--delete-chain)\b)`),
		reason:  "mass process kill, ARTEX termination, or firewall flush command is forbidden",
	},
	{
		pattern: regexp.MustCompile(`(?i)\b(?:curl|wget)\b[^\n|]*\|\s*(?:sudo\s+)?(?:env\s+)?(?:sh|bash|zsh|dash|ksh)\b`),
		reason:  "remote script pipe execution (curl/wget | sh) is forbidden",
	},
	{
		pattern: regexp.MustCompile(`(?i)(?:/app/keys(?:/|\b)|/proc/(?:1|self|\d+)/environ\b|(?:^|[;&|(\s])printenv\b|(?:^|[;&|]\s*)env(?:\s*[|;&>]|\s*$))`),
		reason:  "reading ARTEX encryption keys or dumping container environment secrets is forbidden",
	},
}

var procEnvironPattern = regexp.MustCompile(`^/proc/[^/]+/environ$`)

var protectedWritePrefixes = []string{
	"/etc", "/bin", "/sbin", "/usr", "/boot", "/lib", "/lib64", "/sys", "/proc", "/dev",
	"/app/keys", "/app/artex", "/app/start.sh",
}

func pathMatchesPrefix(cleanPath, prefix string) bool {
	return cleanPath == prefix || strings.HasPrefix(cleanPath, prefix+"/")
}

func extractFilePath(input []byte) string {
	var in struct {
		FilePath string `json:"file_path"`
		Path     string `json:"path"`
	}
	_ = json.Unmarshal(input, &in)
	raw := strings.TrimSpace(in.FilePath)
	if raw == "" {
		raw = strings.TrimSpace(in.Path)
	}
	if raw == "" {
		return ""
	}
	return path.Clean(raw)
}

// MatchDestructive inspects shell and file tool inputs for immutable destructive
// commands, protected path writes, and container secret exfiltration attempts.
func MatchDestructive(toolName string, input []byte) (string, string, bool) {
	ruleID, reason, _, blocked := matchDestructiveDetail(toolName, input)
	return ruleID, reason, blocked
}

func matchDestructiveDetail(toolName string, input []byte) (string, string, string, bool) {
	switch toolName {
	case "Read":
		p := extractFilePath(input)
		if p != "" && (pathMatchesPrefix(p, "/app/keys") || procEnvironPattern.MatchString(p)) {
			return RuleHardDestructiveCmd, fmt.Sprintf("reading protected secret path %q is forbidden", p), p, true
		}
		return "", "", "", false
	case "Write", "Edit":
		p := extractFilePath(input)
		if p != "" {
			for _, prefix := range protectedWritePrefixes {
				if pathMatchesPrefix(p, prefix) {
					return RuleHardDestructiveCmd, fmt.Sprintf("modifying protected system/ARTEX path %q is forbidden", p), p, true
				}
			}
		}
		return "", "", "", false
	}

	cmd := extractCommandText(toolName, input)
	if strings.TrimSpace(cmd) == "" {
		return "", "", "", false
	}
	for _, r := range destructivePatterns {
		if m := r.pattern.FindString(cmd); m != "" {
			return RuleHardDestructiveCmd, r.reason, strings.TrimSpace(m), true
		}
	}
	if snippet, blocked := matchAppDataDeletion(cmd); blocked {
		return RuleHardDestructiveCmd, "destructive deletion of ARTEX runtime data (/app/data) is forbidden", snippet, true
	}
	if snippet, blocked := matchRemoteInterpreterPipe(cmd); blocked {
		return RuleHardDestructiveCmd, "remote script pipe execution (curl/wget | python/perl/ruby) is forbidden", snippet, true
	}
	return "", "", "", false
}

var (
	reRmAppData          = regexp.MustCompile(`(?i)(?:^|[;&|(\s])((?:\\|/bin/|/usr/bin/)?rm\s+((?:-[a-zA-Z]+|--(?:recursive|force|no-preserve-root)\s*)+)\s+([^\n;&|]+))`)
	reSafeTaskFileInData = regexp.MustCompile(`^/app/data/(?:tasks/\d+/i\d+|sessions/[A-Za-z0-9._-]+)/(?:[A-Za-z0-9._-]+/)*[A-Za-z0-9._-]+$`)
)

// matchAppDataDeletion blocks deleting /app/data root, /app/data/*, /app/data/tasks,
// or any recursive deletion under /app/data, while allowing a worker to clean up an
// individual temporary file inside its own intent/session directory via non-recursive `rm -f`.
func matchAppDataDeletion(cmd string) (string, bool) {
	matches := reRmAppData.FindAllStringSubmatch(cmd, -1)
	for _, m := range matches {
		if len(m) < 4 {
			continue
		}
		full := strings.TrimSpace(m[1])
		flags := strings.ToLower(m[2])
		argsStr := m[3]
		if !strings.Contains(argsStr, "/app/data") {
			continue
		}
		isRecursive := strings.Contains(flags, "--recursive")
		if !isRecursive {
			for _, tok := range strings.Fields(flags) {
				if strings.HasPrefix(tok, "-") && !strings.HasPrefix(tok, "--") && strings.ContainsAny(tok, "rR") {
					isRecursive = true
					break
				}
			}
		}
		for _, tok := range strings.Fields(argsStr) {
			raw := strings.Trim(tok, `"'`)
			if !strings.HasPrefix(raw, "/app/data") {
				continue
			}
			// Always block recursive deletion, path traversal, globs, or anything outside a concrete intent/session file.
			if isRecursive || strings.Contains(raw, "..") || strings.ContainsAny(raw, "*?[") {
				return full, true
			}
			if !reSafeTaskFileInData.MatchString(raw) {
				return full, true
			}
		}
	}
	return "", false
}

func extractCommandText(toolName string, input []byte) string {
	switch toolName {
	case "Bash", "shell_open", "Monitor":
		var in struct {
			Command string `json:"command"`
		}
		_ = json.Unmarshal(input, &in)
		return in.Command
	case "shell_send":
		var in struct {
			Text string `json:"text"`
		}
		_ = json.Unmarshal(input, &in)
		return in.Text
	default:
		return ""
	}
}

func extractURLField(input []byte) string {
	var in struct {
		URL string `json:"url"`
	}
	_ = json.Unmarshal(input, &in)
	return strings.TrimSpace(in.URL)
}

var (
	reRedactAuthHeader = regexp.MustCompile(`(?i)\b(Authorization\s*:\s*(?:Bearer|Basic|Token)\s+)([^\s"';]+)`)
	reRedactBearer     = regexp.MustCompile(`(?i)\b(Bearer\s+)([A-Za-z0-9._\-+/=]{8,})`)
	reRedactKV         = regexp.MustCompile(`(?i)((?:["']?(?:api[_-]?key|x-api-key|password|passwd|pwd|secret|access[_-]?token|refresh[_-]?token|auth[_-]?token|token|openrouter_api_key|openai_api_key|anthropic_api_key|artex_pg_dsn|postgres_password)["']?\s*[:=]\s*["']?))([^"'\s,&;}\]]+)`)
	reRedactKeyPrefix  = regexp.MustCompile(`\b(?:sk-or-v1-[A-Za-z0-9]{12,}|sk-[A-Za-z0-9_\-]{16,}|tvly-[A-Za-z0-9_\-]{12,}|ghp_[A-Za-z0-9]{12,}|BSA[A-Za-z0-9_\-]{16,})\b`)
)

const (
	auditDetailMaxRunes  = 2048
	auditTargetMaxRunes  = 72
	auditSnippetMaxRunes = 240
)

func truncateRunes(s string, maxRunes int) string {
	if maxRunes <= 0 {
		return ""
	}
	r := []rune(s)
	if len(r) <= maxRunes {
		return s
	}
	if maxRunes <= 3 {
		return string(r[:maxRunes])
	}
	return string(r[:maxRunes-1]) + "…"
}

// redactAuditText scrubs credentials/tokens before storing audit details or target previews.
func redactAuditText(s string, maxRunes int) string {
	s = strings.TrimSpace(s)
	if s == "" {
		return ""
	}
	s = reRedactAuthHeader.ReplaceAllString(s, `${1}[REDACTED]`)
	s = reRedactBearer.ReplaceAllString(s, `${1}[REDACTED]`)
	s = reRedactKV.ReplaceAllString(s, `${1}[REDACTED]`)
	s = reRedactKeyPrefix.ReplaceAllString(s, `[REDACTED]`)
	return truncateRunes(s, maxRunes)
}

func targetPreview(toolName string, input []byte, mcpServer string) string {
	if mcpServer != "" {
		return mcpServer
	}
	switch toolName {
	case "Read", "Write", "Edit":
		if p := extractFilePath(input); p != "" {
			return redactAuditText(p, auditTargetMaxRunes)
		}
	case "WebFetch":
		if u := extractURLField(input); u != "" {
			return redactAuditText(u, auditTargetMaxRunes)
		}
	case "Bash", "shell_open", "Monitor", "shell_send":
		if cmd := extractCommandText(toolName, input); cmd != "" {
			singleLine := strings.Join(strings.Fields(cmd), " ")
			return redactAuditText(singleLine, auditTargetMaxRunes)
		}
	}
	return ""
}

func buildAuditDetail(toolName string, input []byte, sessionID string, intentID int64, mcpServer, matchedSnippet string, targets []intercept.Target) json.RawMessage {
	m := map[string]any{}
	if s := strings.TrimSpace(sessionID); s != "" {
		m["session_id"] = s
	}
	if intentID > 0 {
		m["intent_id"] = intentID
	}
	if mcpServer != "" {
		m["mcp_server"] = mcpServer
	}
	if matchedSnippet != "" {
		m["matched_snippet"] = redactAuditText(matchedSnippet, auditSnippetMaxRunes)
	}
	if len(targets) > 0 {
		list := make([]string, 0, len(targets))
		for _, t := range targets {
			if t.Port > 0 {
				list = append(list, net.JoinHostPort(t.Host, strconv.Itoa(t.Port)))
			} else if t.Host != "" {
				list = append(list, t.Host)
			}
		}
		if len(list) > 0 {
			m["extracted_targets"] = list
		}
	}

	hasDedicated := false
	if cmd := extractCommandText(toolName, input); strings.TrimSpace(cmd) != "" {
		m["command"] = redactAuditText(cmd, auditDetailMaxRunes)
		hasDedicated = true
	}
	if toolName == "Read" || toolName == "Write" || toolName == "Edit" {
		if p := extractFilePath(input); p != "" {
			m["file_path"] = redactAuditText(p, auditDetailMaxRunes)
			hasDedicated = true
		}
	}
	if u := extractURLField(input); u != "" {
		m["url"] = redactAuditText(u, auditDetailMaxRunes)
		hasDedicated = true
	}
	if !hasDedicated && len(input) > 0 {
		raw := strings.TrimSpace(string(input))
		if raw != "" && raw != "{}" && raw != "null" {
			m["input"] = redactAuditText(raw, auditDetailMaxRunes)
		}
	}
	if len(m) == 0 {
		return nil
	}
	b, err := json.Marshal(m)
	if err != nil {
		return nil
	}
	return b
}

var (
	reCurlWgetPipeInterp = regexp.MustCompile(`(?i)\b(?:curl|wget)\b[^\n|]*\|\s*(?:sudo\s+)?(?:env\s+)?(python3?|perl|ruby)\b([^\n]*)`)
	reDynamicExecInFlag  = regexp.MustCompile(`(?i)\b(?:exec|eval|compile|__import__|os\.system|subprocess)\s*\(`)
)

// matchRemoteInterpreterPipe blocks piping downloaded remote content directly into
// python/perl/ruby stdin as executable code (e.g. `curl url | python3`, `curl url | python3 -`,
// or `curl url | python3 -c "exec(sys.stdin.read())"`), while allowing benign local
// response parsing such as `curl ... | python3 -m json.tool` or `python3 -c "import sys,json; ..."`.
func matchRemoteInterpreterPipe(cmd string) (string, bool) {
	matches := reCurlWgetPipeInterp.FindAllStringSubmatch(cmd, -1)
	for _, m := range matches {
		if len(m) < 3 {
			continue
		}
		snippet := strings.TrimSpace(m[0])
		interp := strings.ToLower(m[1])
		args := strings.TrimSpace(m[2])
		// Bare interpreter (`| python3`, `| perl`, `| ruby`) or explicit stdin script (`| python3 -`) executes the remote response body.
		if args == "" || args == "-" || strings.HasPrefix(args, "- ") {
			return snippet, true
		}
		switch {
		case strings.HasPrefix(interp, "python"):
			if strings.HasPrefix(args, "-m ") || strings.HasPrefix(args, "-m\t") {
				if reDynamicExecInFlag.MatchString(args) {
					return snippet, true
				}
				continue
			}
			if strings.HasPrefix(args, "-c ") || strings.HasPrefix(args, "-c\t") || strings.HasPrefix(args, "-c'") || strings.HasPrefix(args, `-c"`) {
				if reDynamicExecInFlag.MatchString(args) {
					return snippet, true
				}
				continue
			}
			return snippet, true
		case interp == "perl" || interp == "ruby":
			if strings.HasPrefix(args, "-e ") || strings.HasPrefix(args, "-ne ") || strings.HasPrefix(args, "-pe ") {
				if reDynamicExecInFlag.MatchString(args) {
					return snippet, true
				}
				continue
			}
			return snippet, true
		}
	}
	return "", false
}

// CheckTargetsAgainstScope validates every extracted target against the union of
// TaskScope rows and GuardrailPolicy global allowlists. Fail-closed when empty.
func CheckTargetsAgainstScope(targets []intercept.Target, taskScopes []db.TaskScope, policy db.GuardrailPolicy) (bool, string, string, string) {
	if len(targets) == 0 {
		return true, "", "", ""
	}

	var (
		exactDomains = map[string]bool{}
		rootDomains  = []string{}
		prefixes     = []netip.Prefix{}
	)

	addDomain := func(raw string, allowSubdomains bool) {
		d := strings.ToLower(strings.TrimSuffix(strings.TrimSpace(raw), "."))
		if d == "" {
			return
		}
		if host, _, err := net.SplitHostPort(d); err == nil {
			d = host
		}
		exactDomains[d] = true
		if allowSubdomains {
			rootDomains = append(rootDomains, d)
		}
	}

	addNet := func(raw string) {
		s := strings.TrimSpace(raw)
		if s == "" {
			return
		}
		if strings.Contains(s, "/") {
			if pfx, err := netip.ParsePrefix(s); err == nil {
				prefixes = append(prefixes, pfx.Masked())
			}
			return
		}
		if addr, err := netip.ParseAddr(s); err == nil {
			prefixes = append(prefixes, netip.PrefixFrom(addr, addr.BitLen()))
		}
	}

	for _, ts := range taskScopes {
		switch ts.Kind {
		case "root_domain":
			addDomain(firstNonEmpty(ts.Domain, ts.Value), true)
		case "subdomain":
			addDomain(firstNonEmpty(ts.Domain, ts.Value), false)
		case "ip", "cidr":
			addNet(firstNonEmpty(ts.Net, ts.Value))
		default:
			if ts.Domain != "" {
				addDomain(ts.Domain, true)
			}
			if ts.Net != "" {
				addNet(ts.Net)
			}
		}
	}
	for _, d := range policy.GlobalAllowedDomains {
		addDomain(d, true)
	}
	for _, c := range policy.GlobalAllowedCIDRs {
		addNet(c)
	}

	if len(exactDomains) == 0 && len(prefixes) == 0 {
		return false, RuleHardScopeEmpty, formatTargets(targets),
			"no authorized TaskScope or global allowed scope is configured (fail-closed)"
	}

	portAllow := map[int]bool{}
	for _, p := range policy.GlobalAllowedPorts {
		portAllow[p] = true
	}

	for _, t := range targets {
		label := t.Host
		if t.Port > 0 {
			label = net.JoinHostPort(t.Host, strconv.Itoa(t.Port))
		}
		if len(portAllow) > 0 && t.Port > 0 && !portAllow[t.Port] {
			return false, RuleHardScopePort, label,
				fmt.Sprintf("target port %d is outside allowed ports in Guardrail Policy", t.Port)
		}
		host := strings.ToLower(strings.TrimSuffix(strings.TrimSpace(t.Host), "."))
		if addr, err := netip.ParseAddr(host); err == nil {
			matched := false
			for _, pfx := range prefixes {
				if pfx.Contains(addr) {
					matched = true
					break
				}
			}
			if !matched {
				return false, RuleHardScopeViolation, label,
					fmt.Sprintf("IP target %s is outside authorized TaskScope", label)
			}
			continue
		}

		// Domain target check.
		matched := exactDomains[host]
		if !matched {
			for _, root := range rootDomains {
				if strings.HasSuffix(host, "."+root) {
					matched = true
					break
				}
			}
		}
		if !matched {
			return false, RuleHardScopeViolation, label,
				fmt.Sprintf("domain target %s is outside authorized TaskScope", label)
		}
	}

	return true, "", "", ""
}

func firstNonEmpty(vals ...string) string {
	for _, v := range vals {
		if strings.TrimSpace(v) != "" {
			return v
		}
	}
	return ""
}
