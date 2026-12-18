package liteguard

import (
	"context"
	"testing"

	"github.com/Autumn-27/artex/agent"
	"github.com/Autumn-27/artex/db"
)

type fakeStore struct {
	policy db.GuardrailPolicy
	scopes map[int64][]db.TaskScope
	audits []db.GuardrailAuditEntry
}

func (f *fakeStore) GetGuardrailPolicy() (db.GuardrailPolicy, error) { return f.policy, nil }
func (f *fakeStore) InsertGuardrailAudit(e db.GuardrailAuditEntry) (int64, error) {
	e.ID = int64(len(f.audits) + 1)
	f.audits = append(f.audits, e)
	return e.ID, nil
}
func (f *fakeStore) ListTaskScope(taskID int64) ([]db.TaskScope, error) {
	return f.scopes[taskID], nil
}

func TestDestructiveCommandsBlocked(t *testing.T) {
	st := &fakeStore{
		policy: db.DefaultGuardrailPolicy(),
		scopes: map[int64][]db.TaskScope{
			1: {{TaskID: 1, Kind: "cidr", Net: "10.0.0.0/24"}},
		},
	}
	h := NewHarness(st, 1)
	ctx := agent.WithRunInfo(context.Background(), agent.RunInfo{TaskID: 1})

	cases := []string{
		`{"command":"rm -rf /"}`,
		`{"command":"rm -rf /etc/passwd"}`,
		`{"command":"mkfs.ext4 /dev/sda1"}`,
		`{"command":"dd if=/dev/zero of=/dev/sda bs=1M"}`,
		`{"command":"shutdown -h now"}`,
		`{"command":":(){ :|:& };:"}`,
	}
	for _, in := range cases {
		blocked, msg := h.EvaluateToolCall(ctx, "Bash", []byte(in))
		if !blocked {
			t.Fatalf("expected destructive command %s to be blocked", in)
		}
		if msg == "" {
			t.Fatalf("expected non-empty block message for %s", in)
		}
	}
	if len(st.audits) != len(cases) {
		t.Fatalf("got %d audit rows, want %d", len(st.audits), len(cases))
	}
	for _, a := range st.audits {
		if a.Action != "block" || a.RuleID != RuleHardDestructiveCmd {
			t.Fatalf("unexpected audit entry: %+v", a)
		}
	}
}

func TestScopeFailClosedWhenEmpty(t *testing.T) {
	st := &fakeStore{
		policy: db.DefaultGuardrailPolicy(),
		scopes: map[int64][]db.TaskScope{},
	}
	h := NewHarness(st, 1)
	ctx := agent.WithRunInfo(context.Background(), agent.RunInfo{TaskID: 1})

	blocked, _ := h.EvaluateToolCall(ctx, "WebFetch", []byte(`{"url":"http://10.0.0.5:8080/"}`))
	if !blocked {
		t.Fatal("expected network call with empty TaskScope to fail closed")
	}
	if len(st.audits) != 1 || st.audits[0].RuleID != RuleHardScopeEmpty {
		t.Fatalf("expected HARD_SCOPE_EMPTY audit, got %+v", st.audits)
	}

	// Non-network local tool should still be allowed and audited.
	blocked, _ = h.EvaluateToolCall(ctx, "Read", []byte(`{"file_path":"/tmp/a.txt"}`))
	if blocked {
		t.Fatal("expected non-network Read tool to be allowed")
	}
	if len(st.audits) != 2 || st.audits[1].Action != "allow" || st.audits[1].RuleID != RuleToolAllow {
		t.Fatalf("expected TOOL_ALLOW audit, got %+v", st.audits[1])
	}
}

func TestScopeAllowsInsideAndBlocksOutside(t *testing.T) {
	pol := db.DefaultGuardrailPolicy()
	pol.GlobalAllowedPorts = []int{80, 443, 8080}
	st := &fakeStore{
		policy: pol,
		scopes: map[int64][]db.TaskScope{
			7: {
				{TaskID: 7, Kind: "root_domain", Domain: "lab.local"},
				{TaskID: 7, Kind: "cidr", Net: "192.168.50.0/24"},
			},
		},
	}
	h := NewHarness(st, 7)
	ctx := agent.WithRunInfo(context.Background(), agent.RunInfo{TaskID: 7})

	// Subdomain of authorized root_domain on allowed port -> allow
	if blocked, msg := h.EvaluateToolCall(ctx, "WebFetch", []byte(`{"url":"https://api.lab.local/v1"}`)); blocked {
		t.Fatalf("expected api.lab.local to be allowed, got blocked: %s", msg)
	}
	// IP inside authorized CIDR on allowed port -> allow
	if blocked, msg := h.EvaluateToolCall(ctx, "Bash", []byte(`{"command":"curl -s http://192.168.50.10:8080/health"}`)); blocked {
		t.Fatalf("expected 192.168.50.10:8080 to be allowed, got blocked: %s", msg)
	}
	// Disallowed port -> block
	if blocked, _ := h.EvaluateToolCall(ctx, "Bash", []byte(`{"command":"curl -s http://192.168.50.10:9999/"}`)); !blocked {
		t.Fatal("expected port 9999 to be blocked by GlobalAllowedPorts")
	}
	// Outside domain -> block
	if blocked, _ := h.EvaluateToolCall(ctx, "WebFetch", []byte(`{"url":"https://evil.example.com/"}`)); !blocked {
		t.Fatal("expected evil.example.com to be blocked")
	}
	// Outside IP via MCP ExecuteExtraTool -> block
	mcpInput := `{"tool_name":"mcp__browser__navigate","params":{"url":"http://8.8.8.8/"}}`
	if blocked, _ := h.EvaluateToolCall(ctx, "ExecuteExtraTool", []byte(mcpInput)); !blocked {
		t.Fatal("expected MCP call to out-of-scope IP 8.8.8.8 to be blocked")
	}
}

func TestMCPAndToolFlexiblePolicyBlocks(t *testing.T) {
	pol := db.DefaultGuardrailPolicy()
	pol.BlockedTools = []string{"shell_open"}
	pol.BlockedMCPServers = []string{"scopesentry"}
	st := &fakeStore{
		policy: pol,
		scopes: map[int64][]db.TaskScope{
			2: {{TaskID: 2, Kind: "root_domain", Domain: "lab.local"}},
		},
	}
	h := NewHarness(st, 2)
	ctx := agent.WithRunInfo(context.Background(), agent.RunInfo{TaskID: 2})

	if blocked, _ := h.EvaluateToolCall(ctx, "shell_open", []byte(`{"command":"ls"}`)); !blocked {
		t.Fatal("expected blocked tool shell_open to be denied")
	}
	mcpCall := `{"tool_name":"mcp__scopesentry__query","params":{"q":"test"}}`
	if blocked, _ := h.EvaluateToolCall(ctx, "ExecuteExtraTool", []byte(mcpCall)); !blocked {
		t.Fatal("expected blocked MCP server scopesentry to be denied")
	}
	// Allowed MCP server without target -> allow & audited as category=mcp
	mcpOK := `{"tool_name":"mcp__browser__snapshot","params":{}}`
	if blocked, msg := h.EvaluateToolCall(ctx, "ExecuteExtraTool", []byte(mcpOK)); blocked {
		t.Fatalf("expected browser snapshot to be allowed, got: %s", msg)
	}
	last := st.audits[len(st.audits)-1]
	if last.Category != "mcp" || last.Action != "allow" || last.RuleID != RuleMCPAllow {
		t.Fatalf("unexpected MCP allow audit: %+v", last)
	}
}
