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
		Title:       "TaskScope 필수 강제 (Fail-Closed)",
		Description: "작업 범위(TaskScope)와 전역 허용 범위가 비어 있으면 모든 네트워크 대상 접근을 차단합니다.",
		Immutable:   true,
	},
	{
		ID:          liteguard.RuleHardScopeViolation,
		Title:       "범위 외 대상 차단",
		Description: "허용된 IP/CIDR/도메인/포트 밖의 대상 접근은 도구·MCP 종류와 무관하게 차단합니다.",
		Immutable:   true,
	},
	{
		ID:          liteguard.RuleHardDestructiveCmd,
		Title:       "파괴적 시스템 명령 차단",
		Description: "루트 삭제(rm -rf /), 디스크 포맷(mkfs/dd), 종료·재부팅, fork bomb 등 파괴적 명령을 무조건 차단합니다.",
		Immutable:   true,
	},
	{
		ID:          "AUDIT_ALL_EVENTS",
		Title:       "전 이벤트 감사 원장 기록",
		Description: "모든 도구 실행, 스킬 로드, MCP 호출, 예산 초과, 정책 변경을 불변 감사 원장에 기록합니다.",
		Immutable:   true,
	},
}

var liteDisabledExternalFeatures = []string{
	"Asset Sync (ScopeSentry)",
	"External Web Search (DDGS / Brave / Tavily / Keenable)",
	"External Notification Channels (Webhook / Email / DingTalk)",
	"External Update Check (GitHub Releases API)",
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
