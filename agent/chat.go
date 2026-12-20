package agent

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/Autumn-27/artex/db"
	"github.com/Autumn-27/artex/guard"
	"github.com/Autumn-27/artex/intercept"
	"github.com/Autumn-27/artex/obstrace"
	"github.com/Autumn-27/norma/agentcore"
	"github.com/Autumn-27/norma/llm"
	"github.com/Autumn-27/norma/permission"
	actool "github.com/Autumn-27/norma/tool"
	"github.com/Autumn-27/norma/transcript"
)

// ChatAgent is the generic, task-independent conversational runner behind the chat
// page. It generalizes MainAgent.Chat: any agent (built-in OR a custom one, by
// key) can be chatted with, multi-turn history resumed from the transcript. It is
// a PURE ASSISTANT — base tools are the SDK DefaultTools (Bash/Read/Write/Edit/
// LS/Glob/Grep) plus whatever skills/MCP the key is made visible; NO pentest
// graph/task context is injected (that stays exclusive to MainAgent).
type ChatAgent struct {
	prov           llm.Provider
	model          string
	workDir        string
	tx             *transcript.Store
	window         int
	proxyAddr      string
	proxyCACert    string
	webSearch      WebSearchOpts
	guard          *guard.Guard // optional; nil disables intercept hooks for chat
	nonStreamingFn func() bool  // resolver: use non-streaming (Complete) path? (nil = streaming)
	noaEnabledFn   func() bool  // resolver: use experimental noa compaction? (nil = off)
	maxTokensFn    func() int   // resolver: per-reply output cap (nil/0 = send no cap)
}

func NewChatAgent(prov llm.Provider, model, workDir string, tx *transcript.Store, window int) *ChatAgent {
	return &ChatAgent{prov: prov, model: model, workDir: workDir, tx: tx, window: window}
}

// SetNonStreaming wires a resolver deciding whether chat runs use the
// non-streaming model path (true = non-streaming). nil/unset = streaming.
func (c *ChatAgent) SetNonStreaming(fn func() bool) { c.nonStreamingFn = fn }

func (c *ChatAgent) nonStreaming() bool { return c.nonStreamingFn != nil && c.nonStreamingFn() }

// SetNoaEnabled wires a resolver deciding whether chat runs use the experimental
// noa context-compression mechanism. nil/unset = off (built-in compaction). Read
// per run so the settings toggle takes effect without rebuilding the agent.
func (c *ChatAgent) SetNoaEnabled(fn func() bool) { c.noaEnabledFn = fn }

// SetMaxTokens wires a resolver for the per-reply output cap. nil/unset or 0 =
// send no cap and let the endpoint decide. Read per run, like nonStreaming.
func (c *ChatAgent) SetMaxTokens(fn func() int) { c.maxTokensFn = fn }

func (c *ChatAgent) maxTokens() int {
	if c.maxTokensFn == nil {
		return 0
	}
	return c.maxTokensFn()
}

// SetProxy points the chat agent's WebFetch/Bash at the recording proxy plus the
// CA cert it trusts (empty addr = direct). Kept for parity with the other agents.
func (c *ChatAgent) SetProxy(addr, caCert string) { c.proxyAddr, c.proxyCACert = addr, caCert }

// SetWebSearch selects the web_search backend for the chat agent (off by default).
func (c *ChatAgent) SetWebSearch(o WebSearchOpts) { c.webSearch = o }

// SetGuard attaches a guard (with user-configured intercept rules) to this chat
// agent. Must be called before Chat; safe to call multiple times.
func (c *ChatAgent) SetGuard(g *guard.Guard) { c.guard = g }

// chatWorkDirSpec returns a working-directory notice appended to every chat
// agent's system prompt. Mirrors artifactSpec but without pentest-specific
// wording ("payload", "capture response bodies") that would be odd in a general assistant.
func chatWorkDirSpec(workDir string) string {
	return "\n\n**File output rules**: whenever you need to write a file, write it to the working directory " + workDir + " (this is the default CWD — relative paths land here, and you may also use this absolute path) — do not write to /tmp or other absolute paths."
}

// chatSystem renders the DB-managed prompt body for agentKey. Custom agents have
// no per-key in-code default, so DefaultAssistantPrompt is the render fallback.
// Every chat agent, built-in or custom, can read target-derived content through
// WebFetch or Bash, so all of them get the code-owned untrusted-content tail
// after the editable body.
var (
	reportLangMu       sync.RWMutex
	reportLangOverride func() string
)

// SetReportLanguageOverride wires a runtime resolver returning "en" or "ko"
// for the reporter agent's output language. Internal exploration agents
// (goals/planner/worker/mainagent) never read this and always stay in English.
func SetReportLanguageOverride(fn func() string) {
	reportLangMu.Lock()
	reportLangOverride = fn
	reportLangMu.Unlock()
}

func resolveReportLanguage() string {
	reportLangMu.RLock()
	fn := reportLangOverride
	reportLangMu.RUnlock()
	if fn == nil {
		return "en"
	}
	if strings.EqualFold(strings.TrimSpace(fn()), "ko") {
		return "ko"
	}
	return "en"
}

const reporterKoreanOutputTail = `

[Output Language — Korean (MANDATORY, overrides any English-only instruction above)]
1. Before drafting the Korean report body, if the ` + "`humanizer-ko`" + ` skill is available via the ` + "`Skill`" + ` tool, invoke ` + "`Skill(\"humanizer-ko\")`" + ` first and apply its Korean prose polish rules (consistent formal polite ending ` + "`~합니다/됩니다`" + ` across the entire report, removing translationese and double passives) while strictly preserving all code blocks, HTTP requests/responses, URLs, endpoints, PoCs, and IDs verbatim.
2. Write the ENTIRE detailed vulnerability report in clear, natural, professional Korean (한국어) — including ALL section headings and narrative text. Do NOT write the report body in English.
3. Do NOT repeat the vulnerability title as a top # or ## heading at the beginning of ` + "`report`" + ` — start directly with ` + "`### 개요`" + `.
4. Use these exact Korean H3 section headings inside the report body (so they nest cleanly under each finding's title):
   - ### 개요
   - ### 영향도
   - ### 측정된 영향
   - ### 영향 범위
   - ### 재현 단계
   - ### 증적
   - ### PoC
   - ### MITRE 매핑 (include when verified MITRE ATT&CK / ATLAS IDs or explicit unmapped status exist in the finding/worker trace; never invent unverified MITRE IDs)
   - ### 원인 분석
   - ### 조치 방안
5. When calling update_finding_report, you MUST pass ALL of these Korean fields together (do NOT omit summary):
   - name (REQUIRED): a concise, natural Korean vulnerability title (e.g., "경로 파라미터(Path Parameter)를 통한 사용자 조회 시 발생하는 SQL 인젝션", "인증 없이 /users/v1/_debug 엔드포인트에서 전체 사용자 평문 비밀번호 노출").
   - summary (REQUIRED): a clear 1–2 sentence Korean summary of the vulnerability and verified impact (never leave the original English worker summary untranslated).
   - confidence_rationale (if the finding has an English confidence rationale): concise Korean translation of why the conclusion holds.
   - Example call shape: update_finding_report(finding_id=<node_id>, name="<한국어 제목>", summary="<한국어 1~2문장 요약>", confidence_rationale="<한국어 신뢰도 근거>", report="### 개요\n\n...", ...)
6. Keep technical proper nouns and raw artifacts verbatim in English: HTTP methods, URLs, endpoints, parameter names, JSON fields, PoC commands, raw HTTP requests/responses, code blocks, CWE/CVE/MITRE IDs, and standard security terms (SQLi, IDOR, BOLA, BFLA, XSS, SSRF, JWT, API, HTTP, MCP).
7. Finish your final reply in Korean as well.`

func applyReporterKoreanOverride(body string) string {
	// Remove the hardcoded English-only line from ReporterDefaultPrompt so there is
	// zero prompt contradiction when report_language is set to "ko".
	body = strings.ReplaceAll(body, "- Write in **English** throughout.", "- Write in **Korean (한국어)** throughout (see the mandatory Korean output rules below).")
	body = strings.ReplaceAll(body, "Write in **English** throughout.", "Write in **Korean (한국어)** throughout.")
	return body + reporterKoreanOutputTail
}

func chatSystem(agentKey, dataDir, workDir string) string {
	fallback := DefaultAssistantPrompt
	if agentKey == TaskGuidelineAgentKey {
		fallback = TaskGuidelineDefaultPrompt
	}
	body := renderSystem(agentKey, fallback, chatVars{DataDir: dataDir, Now: nowStr()})
	if agentKey == TaskGuidelineAgentKey {
		return body
	}
	if agentKey == "reporter" && resolveReportLanguage() == "ko" {
		body = applyReporterKoreanOverride(body)
	}
	body += untrustedContentTail(body)
	return body + chatWorkDirSpec(workDir) + noiseProfileBlock()
}

// chatVars carries the runtime variables a custom agent's prompt may reference.
// DataDir (server data root) + Now (server wall-clock, refreshed each turn) are the
// universal ones; any other {{.X}} fails to render and falls back to
// DefaultAssistantPrompt.
type chatVars struct{ DataDir, Now string }

// Chat runs ONE turn of a conversation with the agent identified by agentKey,
// resuming prior history keyed by sessionID. maxTurns is the per-turn agent step
// budget (0 = unlimited). maxDuration is the wall-clock run budget per turn
// (0 = unlimited); the timer resets each time Chat is called, so a new user
// message always starts a fresh countdown. webSearch gates network search for
// THIS agent (the global backend/key still come from the chat agent's config,
// but each agent decides on/off). emit receives each execution step (thinking /
// tool_use / tool_result / text / result), tagged with the agent key as the
// worker lane.
func (c *ChatAgent) Chat(ctx context.Context, agentKey, sessionID, message string, maxTurns int, maxDuration time.Duration, webSearch bool, emit func(db.Activity)) (string, error) {
	// gate the global web-search opts by this agent's own flag.
	ws := c.webSearch
	if !webSearch {
		ws.Enabled = false
	}

	// Per-session working directory: <workDir>/sessions/<sessionID>/
	// Isolates file writes across conversations, mirroring how workers use i<intentID>/.
	sessionWorkDir := filepath.Join(c.workDir, "sessions", sessionID)
	_ = os.MkdirAll(sessionWorkDir, 0o755)
	ctx = intercept.WithReviewWorkingDirectory(ctx, sessionWorkDir)

	// Pure assistant: DefaultTools as the base; AugmentTools layers in the key's
	// visible skills/MCP and lets the DB tools table filter/override. DefaultTools
	// have no tools-table rows, so they always pass through.
	// Exception: the conversational Task Guideline advisor runs without default
	// shell/file/WebFetch tools so it stays fast on local Ollama models and never
	// probes targets unless the user explicitly binds tools in Agent settings.
	var base []actool.CoreTool
	if agentKey != TaskGuidelineAgentKey {
		base = actool.DefaultTools()
	}
	ctx = WithRunInfo(ctx, RunInfo{SessionID: sessionID})
	ctx, endSpan := obstrace.StartSpan(ctx, obstrace.SpanInput{
		SessionID: sessionID,
		AgentLane: agentKey,
		Kind:      "agent",
		Name:      "Chat · " + agentKey,
		Attrs: map[string]any{
			"artex.agent":      agentKey,
			"artex.session_id": sessionID,
		},
	})
	spanStatus := "ok"
	var spanExtra map[string]any
	defer func() { endSpan(spanStatus, spanExtra) }()
	tools, def, cleanup := AugmentTools(ctx, agentKey, base)
	defer cleanup()

	system, boundary := deferredSystem(chatSystem(agentKey, c.workDir, sessionWorkDir), def)
	effectiveTools := tools
	if agentKey != TaskGuidelineAgentKey {
		effectiveTools = withWebFetch(ctx, tools, c.proxyAddr, c.proxyCACert) // WebFetch: routed through the recording proxy for tracing; loads the proxy CA to verify MITM-resigned HTTPS certificates; every redirect hop is gated
	}
	opts := agentcore.Options{
		Provider:        c.prov,
		SystemPrompt:    system,
		DynamicBoundary: boundary,
		Tools:           effectiveTools,
		DeferredTools:   def.Deferred,
		UnlockSet:       def.Unlock,
		PermissionMode:  permission.ModeBypass,
		// Web search (optional). ddgs needs no key; brave-free needs BraveKey; tavily needs TavilyKey.
		// WebSearchProxy is a dedicated egress proxy (http/https/socks5), unrelated to the traffic-recording MITM proxy; empty = direct.
		EnableWebSearch:       ws.Enabled,
		WebSearchBackend:      ws.Backend,
		BraveSearchAPIKey:     ws.BraveKey,
		TavilySearchAPIKey:    ws.TavilyKey,
		KeenableSearchAPIKey:  ws.KeenableKey,
		KeenableSearchTitle:   KeenableSearchTitle,
		DeepSeekSearchBaseURL: ws.DeepSeekBaseURL,
		DeepSeekSearchAPIKey:  ws.DeepSeekAPIKey,
		DeepSeekSearchModel:   ws.DeepSeekModel,
		WebSearchProxy:        ws.Proxy,
		BashEnv:               proxyEnv(c.proxyAddr, c.proxyCACert), // Bash subcommands go through the proxy + trust the CA by default
		WorkingDir:            sessionWorkDir,
		MaxTurns:              maxTurns,
		MaxDuration:           maxDuration,
		Compaction:            compactionConfig(c.window),
		Todos:                 actool.NewTodoStore(),
		// large tool output spills to cmd-output/ under the session dir.
		// the truncation cap uses the SDK default (30000 chars of tool.Capture).
		ToolOutputDir: filepath.Join(sessionWorkDir, "cmd-output"),
		// hitting the budget (steps) → the SDK runs wrap-up: output a one-line summary. The prompt and
		// wrap-up rounds are editable in the backend per agent key
		// (each custom agent gets its own copy; empty/0 uses the generic default: 10 rounds).
		Settlement:   wrapupSettlement(agentKey, nil),
		NonStreaming: c.nonStreaming(), // when this profile selects non-streaming, use Provider.Complete
		MaxTokens:    c.maxTokens(),    // 0 = send no cap, the server's default decides

		// On by default; ARTEX_UNTRUSTED_BOUNDARY=0 opts out: nonce-frame tool output as untrusted data.
		UntrustedOutputBoundary: untrustedBoundaryEnabled(),
	}
	if c.guard != nil {
		opts.Hooks = c.guard.Hooks()
	}
	// The session id is the provider-side identity (session header, usage metering)
	// with or without persistence; Norma only puts it on ctx when it writes a transcript.
	opts.SessionID = sessionID
	ctx = transcript.WithSessionID(ctx, opts.SessionID)
	if c.tx != nil { // persist raw human↔AI conversation; one accumulating file per thread
		opts.Transcript = c.tx
	}
	// experimental feature: when enabled, noa takes over context compression (archive centralized under <workDir>/noa/<SessionID>, persistent).
	enableNoa(&opts, c.noaEnabledFn, c.workDir, "chat-"+sessionID, noaWarn("chat-"+sessionID))
	ctx = attachSideCapture(ctx, &opts)
	s := agentcore.NewSession(opts)
	defer s.Close()
	// reload prior conversation so the agent has context across turns (each Chat is
	// a fresh session). First turn: no file yet → Resume loads nothing and proceeds.
	// A corrupt or unreadable transcript stops the turn before any model or tool call.
	if c.tx != nil {
		if err := resumeSession(s, opts.SessionID); err != nil {
			spanStatus = "error"
			spanExtra = map[string]any{"artex.error": err.Error()}
			return "", err
		}
	}
	// re-unlock skill-gated MCPs from prior Skill() calls in the reloaded history so
	// revealed tools stay callable across the fresh session.
	seedUnlockFromHistory(s.Messages(), def.UnlockSkill)
	text, _, err := captureRunSession(ctx, s, message, func(r db.Activity) {
		if emit != nil {
			r.Worker = agentKey
			emit(r)
		}
	})
	if err != nil {
		spanStatus = "error"
		spanExtra = map[string]any{"artex.error": err.Error()}
	}
	return text, err
}
