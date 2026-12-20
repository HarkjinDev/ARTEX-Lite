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

	"github.com/Autumn-27/artex/agent"
	"github.com/Autumn-27/artex/db"
	"github.com/Autumn-27/artex/intercept"
	"github.com/Autumn-27/artex/llmrec"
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

	effTool, effInput := unwrapExtraTool(toolName, input)
	mcpServer, isMCP := parseMCPServer(effTool)
	category := "tool"
	if isMCP {
		category = "mcp"
	}

	policy, err := h.store.GetGuardrailPolicy()
	if err != nil {
		// Fail closed if policy cannot be read.
		reason := fmt.Sprintf("guardrail policy unavailable (fail-closed): %v", err)
		h.audit(db.GuardrailAuditEntry{
			TaskID: taskID, AgentLane: lane, Category: "policy", Action: "block",
			RuleID: "HARD_POLICY_ERROR", ToolName: effTool, Reason: reason,
		})
		return true, formatBlockMessage("HARD_POLICY_ERROR", reason)
	}

	// 1. Immutable destructive command hard block.
	if ruleID, reason, blocked := MatchDestructive(effTool, effInput); blocked {
		h.audit(db.GuardrailAuditEntry{
			TaskID: taskID, AgentLane: lane, Category: category, Action: "block",
			RuleID: ruleID, ToolName: effTool, Reason: reason,
		})
		return true, formatBlockMessage(ruleID, reason)
	}

	// 2. Flexible policy: blocked tool or blocked MCP server.
	for _, bt := range policy.BlockedTools {
		if strings.EqualFold(bt, effTool) || strings.EqualFold(bt, toolName) {
			reason := fmt.Sprintf("tool %q is blocked by Guardrail Policy", effTool)
			h.audit(db.GuardrailAuditEntry{
				TaskID: taskID, AgentLane: lane, Category: category, Action: "block",
				RuleID: RulePolicyToolBlocked, ToolName: effTool, Reason: reason,
			})
			return true, formatBlockMessage(RulePolicyToolBlocked, reason)
		}
	}
	if isMCP {
		for _, bm := range policy.BlockedMCPServers {
			if strings.EqualFold(bm, mcpServer) {
				reason := fmt.Sprintf("MCP server %q is blocked by Guardrail Policy", mcpServer)
				h.audit(db.GuardrailAuditEntry{
					TaskID: taskID, AgentLane: lane, Category: "mcp", Action: "block",
					RuleID: RulePolicyMCPBlocked, ToolName: effTool, Target: mcpServer, Reason: reason,
				})
				return true, formatBlockMessage(RulePolicyMCPBlocked, reason)
			}
		}
	}

	// 3. Immutable scope-centric guardrail (TaskScope + global allowed scope, fail-closed).
	targets := intercept.ExtractTargets(toolName, input)
	if len(targets) > 0 {
		scopes, scopeErr := h.store.ListTaskScope(taskID)
		if scopeErr != nil {
			reason := fmt.Sprintf("failed to load TaskScope (fail-closed): %v", scopeErr)
			h.audit(db.GuardrailAuditEntry{
				TaskID: taskID, AgentLane: lane, Category: "scope", Action: "block",
				RuleID: RuleHardScopeEmpty, ToolName: effTool, Target: formatTargets(targets), Reason: reason,
			})
			return true, formatBlockMessage(RuleHardScopeEmpty, reason)
		}
		if ok, ruleID, violated, reason := CheckTargetsAgainstScope(targets, scopes, policy); !ok {
			h.audit(db.GuardrailAuditEntry{
				TaskID: taskID, AgentLane: lane, Category: "scope", Action: "block",
				RuleID: ruleID, ToolName: effTool, Target: violated, Reason: reason,
			})
			return true, formatBlockMessage(ruleID, reason)
		}
		h.audit(db.GuardrailAuditEntry{
			TaskID: taskID, AgentLane: lane, Category: category, Action: "allow",
			RuleID: RuleScopeAllow, ToolName: effTool, Target: formatTargets(targets),
			Reason: "target within authorized TaskScope",
		})
		return false, ""
	}

	// Non-network tool or MCP call without network target: allowed and audited.
	ruleID := RuleToolAllow
	target := ""
	if isMCP {
		ruleID = RuleMCPAllow
		target = mcpServer
	}
	h.audit(db.GuardrailAuditEntry{
		TaskID: taskID, AgentLane: lane, Category: category, Action: "allow",
		RuleID: ruleID, ToolName: effTool, Target: target,
		Reason: "allowed by ARTEX Lite harness",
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
		pattern: regexp.MustCompile(`(?i)(?:^|[;&|(\s])(?:\\|/bin/|/usr/bin/)?rm\s+(?:(?:-[a-zA-Z]*[rf][a-zA-Z]*|--recursive|--force|--no-preserve-root)\s+)+(?:/(?:\s|$|\*|(?:etc|bin|sbin|usr|var|boot|lib|lib64|sys|proc|dev|root|app/keys|app/data|app/artex)\b))`),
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
	switch toolName {
	case "Read":
		p := extractFilePath(input)
		if p != "" && (pathMatchesPrefix(p, "/app/keys") || procEnvironPattern.MatchString(p)) {
			return RuleHardDestructiveCmd, fmt.Sprintf("reading protected secret path %q is forbidden", p), true
		}
		return "", "", false
	case "Write", "Edit":
		p := extractFilePath(input)
		if p != "" {
			for _, prefix := range protectedWritePrefixes {
				if pathMatchesPrefix(p, prefix) {
					return RuleHardDestructiveCmd, fmt.Sprintf("modifying protected system/ARTEX path %q is forbidden", p), true
				}
			}
		}
		return "", "", false
	}

	var cmd string
	switch toolName {
	case "Bash", "shell_open", "Monitor":
		var in struct {
			Command string `json:"command"`
		}
		_ = json.Unmarshal(input, &in)
		cmd = in.Command
	case "shell_send":
		var in struct {
			Text string `json:"text"`
		}
		_ = json.Unmarshal(input, &in)
		cmd = in.Text
	default:
		return "", "", false
	}
	if strings.TrimSpace(cmd) == "" {
		return "", "", false
	}
	for _, r := range destructivePatterns {
		if r.pattern.MatchString(cmd) {
			return RuleHardDestructiveCmd, r.reason, true
		}
	}
	if isRemoteInterpreterPipe(cmd) {
		return RuleHardDestructiveCmd, "remote script pipe execution (curl/wget | python/perl/ruby) is forbidden", true
	}
	return "", "", false
}

var (
	reCurlWgetPipeInterp = regexp.MustCompile(`(?i)\b(?:curl|wget)\b[^\n|]*\|\s*(?:sudo\s+)?(?:env\s+)?(python3?|perl|ruby)\b([^\n]*)`)
	reDynamicExecInFlag  = regexp.MustCompile(`(?i)\b(?:exec|eval|compile|__import__|os\.system|subprocess)\s*\(`)
)

// isRemoteInterpreterPipe blocks piping downloaded remote content directly into
// python/perl/ruby stdin as executable code (e.g. `curl url | python3`, `curl url | python3 -`,
// or `curl url | python3 -c "exec(sys.stdin.read())"`), while allowing benign local
// response parsing such as `curl ... | python3 -m json.tool` or `python3 -c "import sys,json; ..."`.
func isRemoteInterpreterPipe(cmd string) bool {
	matches := reCurlWgetPipeInterp.FindAllStringSubmatch(cmd, -1)
	for _, m := range matches {
		if len(m) < 3 {
			continue
		}
		interp := strings.ToLower(m[1])
		args := strings.TrimSpace(m[2])
		// Bare interpreter (`| python3`, `| perl`, `| ruby`) or explicit stdin script (`| python3 -`) executes the remote response body.
		if args == "" || args == "-" || strings.HasPrefix(args, "- ") {
			return true
		}
		switch {
		case strings.HasPrefix(interp, "python"):
			if strings.HasPrefix(args, "-m ") || strings.HasPrefix(args, "-m\t") {
				// Allow safe stdlib formatters like `python3 -m json.tool`; still block dynamic code flags.
				if reDynamicExecInFlag.MatchString(args) {
					return true
				}
				continue
			}
			if strings.HasPrefix(args, "-c ") || strings.HasPrefix(args, "-c\t") || strings.HasPrefix(args, "-c'") || strings.HasPrefix(args, `-c"`) {
				if reDynamicExecInFlag.MatchString(args) {
					return true
				}
				continue
			}
			// Any other flag combo (e.g. `-u -`) may execute stdin as a script.
			return true
		case interp == "perl" || interp == "ruby":
			if strings.HasPrefix(args, "-e ") || strings.HasPrefix(args, "-ne ") || strings.HasPrefix(args, "-pe ") {
				if reDynamicExecInFlag.MatchString(args) {
					return true
				}
				continue
			}
			return true
		}
	}
	return false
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
