package db

import (
	"encoding/json"
	"testing"
)

func TestGuardrailPolicyAndAuditRoundTrip(t *testing.T) {
	dsn, _, err := DSN()
	if err != nil {
		t.Skip("no PostgreSQL DSN configured")
	}
	d, err := Open(dsn)
	if err != nil {
		t.Skipf("open PostgreSQL: %v", err)
	}
	defer d.Close()

	// Attempt to disable immutable boundaries -> must be forced back to true.
	saved, err := d.SaveGuardrailPolicy(GuardrailPolicy{
		EnforceTaskScope:          false,
		BlockDestructiveCommands:  false,
		AuditAllEvents:            false,
		GlobalAllowedDomains:      []string{"Lab.Local.", "lab.local"},
		GlobalAllowedCIDRs:        []string{"10.10.0.5", "192.168.1.0/24"},
		GlobalAllowedPorts:        []int{80, 443, 80},
		DefaultMaxTaskDurationSec: 600,
		BlockedTools:              []string{"shell_open"},
		BlockedMCPServers:         []string{"scopesentry"},
	})
	if err != nil {
		t.Fatalf("SaveGuardrailPolicy: %v", err)
	}
	if !saved.EnforceTaskScope || !saved.BlockDestructiveCommands || !saved.AuditAllEvents {
		t.Fatalf("immutable boundaries must stay true: %+v", saved)
	}
	if len(saved.GlobalAllowedDomains) != 1 || saved.GlobalAllowedDomains[0] != "lab.local" {
		t.Fatalf("unexpected normalized domains: %+v", saved.GlobalAllowedDomains)
	}
	if len(saved.GlobalAllowedCIDRs) != 2 || saved.GlobalAllowedCIDRs[0] != "10.10.0.5/32" {
		t.Fatalf("unexpected normalized cidrs: %+v", saved.GlobalAllowedCIDRs)
	}

	loaded, err := d.GetGuardrailPolicy()
	if err != nil {
		t.Fatalf("GetGuardrailPolicy: %v", err)
	}
	if loaded.DefaultMaxTaskDurationSec != 600 || len(loaded.GlobalAllowedPorts) != 2 {
		t.Fatalf("loaded policy mismatch: %+v", loaded)
	}

	// Invalid CIDR must be rejected.
	if _, err := d.SaveGuardrailPolicy(GuardrailPolicy{GlobalAllowedCIDRs: []string{"not-a-cidr"}}); err == nil {
		t.Fatal("expected invalid CIDR to be rejected")
	}

	// Insert and query guardrail_audit rows.
	id1, err := d.InsertGuardrailAudit(GuardrailAuditEntry{
		TaskID: 9901, AgentLane: "worker", Category: "scope", Action: "block",
		RuleID: "HARD_SCOPE_VIOLATION", ToolName: "WebFetch", Target: "evil.example",
		Reason: "out of scope", Detail: json.RawMessage(`{"test":true}`),
	})
	if err != nil || id1 <= 0 {
		t.Fatalf("InsertGuardrailAudit(1): id=%d err=%v", id1, err)
	}
	id2, err := d.InsertGuardrailAudit(GuardrailAuditEntry{
		TaskID: 9901, AgentLane: "worker", Category: "skill", Action: "event",
		RuleID: "SKILL_LOAD", ToolName: "Skill", Target: "api-recon",
		Reason: "skill loaded",
	})
	if err != nil || id2 <= id1 {
		t.Fatalf("InsertGuardrailAudit(2): id=%d err=%v", id2, err)
	}

	tid := int64(9901)
	page, err := d.ListGuardrailAudit(GuardrailAuditFilter{TaskID: &tid, Limit: 20})
	if err != nil {
		t.Fatalf("ListGuardrailAudit: %v", err)
	}
	if page.Total != 2 || page.BlockCount != 1 || page.EventCount != 1 || len(page.Items) != 2 {
		t.Fatalf("unexpected audit page: %+v", page)
	}
	if page.Items[0].ID != id2 || page.Items[1].ID != id1 {
		t.Fatalf("expected newest-first order, got %d then %d", page.Items[0].ID, page.Items[1].ID)
	}
}
