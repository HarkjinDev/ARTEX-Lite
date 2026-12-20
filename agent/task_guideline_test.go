package agent

import (
	"regexp"
	"strings"
	"testing"
)

func TestTaskGuidelineChatSystemUsesGuidelinePrompt(t *testing.T) {
	if !regexp.MustCompile(`^[a-z][a-z0-9_]*$`).MatchString(TaskGuidelineAgentKey) {
		t.Fatalf("TaskGuidelineAgentKey %q violates agents_key_check", TaskGuidelineAgentKey)
	}
	got := chatSystem(TaskGuidelineAgentKey, "/app/data", "/app/data/sessions/conv-1")
	for _, want := range []string{
		"Task Guideline",
		"host.docker.internal",
		"Global Scope Allowlist",
		"Guardrail Policy",
		"Worker Concurrency",
	} {
		if !strings.Contains(got, want) {
			t.Errorf("chatSystem(%q) missing %q", TaskGuidelineAgentKey, want)
		}
	}
	if strings.Contains(got, "File output rules") {
		t.Errorf("chatSystem(%q) should not append file-writing rules", TaskGuidelineAgentKey)
	}
}
