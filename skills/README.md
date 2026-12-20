# ARTEX Lite Skills Catalog

This directory contains the **30** curated agent skills shipped with **ARTEX Lite**.

Skills are mounted directly from the host (`./skills:/app/skills` in `docker-compose.yml`), discovered automatically by the backend at runtime, and loaded on demand by agents. Only skills explicitly enabled for an agent under **Configuration → Agent** are exposed to that agent, keeping prompt context compact for local LLMs (such as Ollama).

---

## Shipped Skills (`30`)

| Skill | Description | Purpose | License |
|---|---|---|---|
| `api-recon` | Frontend and backend API surface reconnaissance (endpoints, parameters, routes, UI triggers). | Map REST/GraphQL/frontend API entry points before active vulnerability testing. | AGPL-3.0 (ARTEX upstream) |
| `api-security` | Authorized REST, GraphQL, WebSocket, and SOAP API security testing methodology. | Core API vulnerability hunting (BOLA/IDOR, BFLA, auth, business logic, excessive data exposure). | MIT (adapted from `zhaoxuya520/reverse-skill`) |
| `api-graphql` | GraphQL schema exposure, resolver-level authorization, query depth/cost, and batching review. | Focused security assessment of GraphQL endpoints and nested resolvers. | MIT (adapted from `SnailSploit/Claude-Red`) |
| `api-websocket` | WebSocket handshake auth, CSWSH `Origin` validation, and per-message channel isolation review. | Focused security assessment of `ws://`/`wss://` real-time APIs. | Apache-2.0 (adapted from `mukul975/Anthropic-Cybersecurity-Skills`) |
| `auth-jwt` | JWT algorithm enforcement, `kid`/`jku` key selection, claim validation, and revocation review. | Verify JWT authentication and session-lifecycle trust boundaries. | MIT (adapted from `SnailSploit/Claude-Red`) |
| `auth-oauth` | OAuth 2.0 / OIDC `redirect_uri` matching, `state`/PKCE enforcement, and token handling review. | Verify OAuth/SSO authorization-flow integrity and callback safety. | MIT (adapted from `SnailSploit/Claude-Red`) |
| `bbot-recon` | Recursive event-graph reconnaissance using container-bundled `bbot` under strict scope gates. | Breadth-first subdomain, archived URL, and parameter discovery within authorized scope. | AGPL-3.0 (ARTEX / `blacklanternsecurity/bbot`) |
| `codeaudit` | White-box forward source-code audit with web/auth/tenant isolation and independent verification gates. | Systematic source-code review from user-controlled inputs to dangerous sinks. | Apache-2.0 / MIT (VulnHunter, `cloudflare/security-audit-skill`) |
| `humanizer-ko` | Korean prose polish for security reports removing translationese and AI tells while preserving PoCs/code verbatim. | Dedicated `reporter` skill to produce natural Korean security reports without altering technical evidence. | MIT (adapted from `IsaacEryn/humanizer-ko`) |
| `llm-app-security` | Direct/indirect prompt injection, tool-calling guardrails, RAG tenant isolation, and output safety review. | Security assessment of AI/LLM applications, agents, MCP servers, and RAG pipelines. | MIT (adapted from `cloudflare/security-audit-skill`) |
| `mitre-mapping` | Unified MITRE ATT&CK Enterprise (`v20.1`) & MITRE ATLAS (`v2026.11`) mapping with offline JSON ID verification (`scripts/lookup.py`). | Map confirmed Findings/Evidence to verified MITRE techniques, confidence/status, and mitigations without hallucinated IDs. | Apache-2.0 (`mukul975/Anthropic-Cybersecurity-Skills`, `move78ai/ai-grc-skills`, MITRE data) |
| `owasp-api` | OWASP API Security Top 10:2023 checklist for REST, GraphQL, gRPC, and WebSocket APIs (`API1`–`API10`). | Standardized API security review covering BOLA/BOPLA/BFLA, auth, rate limits, SSRF, and API inventory. | MIT (adapted from `markusweldon/claude-owasp-security-skills`) |
| `owasp-cicd` | OWASP Top 10 CI/CD Security Risks (`CICD-SEC-1`–`10`) for pipelines, Dockerfiles, and IaC. | Audit GitHub Actions/CI workflows, credential hygiene, dependency pinning, and artifact integrity. | MIT (adapted from `markusweldon/claude-owasp-security-skills`) |
| `owasp-llm` | OWASP Top 10 for LLM & Agentic Applications checklist covering prompt injection, tool/agent abuse, and data disclosure. | Standardized AI/LLM and agentic security review aligned with OWASP LLM/Agentic standards. | MIT (adapted from `markusweldon/claude-owasp-security-skills`) |
| `owasp-mobile` | OWASP Mobile Top 10:2024 (`M1`–`M10`) checklist for iOS, Android, React Native, and Flutter apps. | Review mobile credential storage, TLS/pinning, deep links, exported components, and binary protections. | MIT (adapted from `markusweldon/claude-owasp-security-skills`) |
| `owasp-web` | OWASP Top 10:2025 (`A01`–`A10`) and ASVS 5.0 security review checklist for web applications. | Standardized web application security review covering access control, crypto, injection, auth, and error handling. | MIT (adapted from `markusweldon/claude-owasp-security-skills`) |
| `patch-diff` | Binary patch-diffing and source/PR diff security review to identify root causes and sibling bugs. | N-day vulnerability analysis from vendor fixes and security review of code diffs. | MIT (`zhaoxuya520/reverse-skill`, `cloudflare/security-audit-skill`) |
| `playwright-cli` | Headless browser automation and UI interaction via `playwright-cli`. | Inspect JS-rendered apps, multi-step UI flows, and DOM behavior during web assessments. | AGPL-3.0 (ARTEX upstream) |
| `rea` | Read-only static binary and package reverse engineering via the host `rea` MCP server. | Analyze compiled binaries/packages (ELF, PE, Mach-O, APK, IPA, WASM, JS bundles) when `rea` MCP is enabled. | AGPL-3.0 (ARTEX upstream) |
| `web-business-logic` | Multi-step workflow integrity, state-machine bypass, price/quantity invariants, and mass assignment review. | Identify server-side business logic and quota/economic invariant flaws. | MIT (adapted from `SnailSploit/Claude-Red`) |
| `web-cors-headers` | CORS origin/credential reflection, CSP, HSTS, MIME-sniffing, and cookie security attribute review. | Verify cross-origin policy and browser defense-in-depth headers. | Apache-2.0 (adapted from `mukul975/Anthropic-Cybersecurity-Skills`) |
| `web-csrf-clickjacking` | Anti-CSRF token validation, `SameSite` cookie posture, origin checks, and `frame-ancestors` review. | Verify state-changing request forgery and UI redressing protections. | Apache-2.0 (adapted from `mukul975/Anthropic-Cybersecurity-Skills`) |
| `web-file-upload` | Extension allowlists, magic-byte validation, filename sanitization, and safe content-serving review. | Verify file upload workflows against arbitrary upload, traversal, and active-content serving. | MIT (adapted from `SnailSploit/Claude-Red`) |
| `web-idor` | Horizontal (BOLA/IDOR) and vertical (BFLA) access-control boundary verification across test accounts. | Prove object-level and function-level authorization flaws with two-session evidence. | MIT (adapted from `SnailSploit/Claude-Red`) |
| `web-nosqli` | NoSQL query operator injection, type confusion, and server-side JS evaluation review. | Verify document-store queries (e.g., MongoDB) against operator injection and schema bypass. | Apache-2.0 (adapted from `mukul975/Anthropic-Cybersecurity-Skills`) |
| `web-race-condition` | Low-volume concurrency / TOCTOU verification for double-spend, quota overrun, and idempotency checks. | Identify missing atomic locking or idempotency controls without DoS load tools. | MIT (adapted from `SnailSploit/Claude-Red`) |
| `web-sqli` | Non-destructive SQL injection review across path, query, body, and sorting parameters. | Confirm unparameterized SQL construction safely and verify parameterized remediation. | MIT / Apache-2.0 (`SnailSploit/Claude-Red`, `mukul975/Anthropic-Cybersecurity-Skills`) |
| `web-ssrf` | Outbound URL/webhook validation, scheme restrictions, redirect re-validation, and egress review. | Identify SSRF risks safely within `TaskScope` and `liteguard` boundaries. | MIT (adapted from `SnailSploit/Claude-Red`) |
| `web-ssti` | Server-side template expression separation and template sandbox boundary review. | Confirm untrusted input is passed as data rather than compiled as template syntax. | MIT (adapted from `SnailSploit/Claude-Red`) |
| `web-xss` | Context-aware output encoding, HTML sanitization, DOM sink safety, and CSP review. | Identify reflected, stored, and DOM-based XSS and verify encoding remediation. | MIT (adapted from `SnailSploit/Claude-Red`) |

---

## Recommended Agent Assignments

Manage per-agent skill visibility in **Configuration → Agent → (Agent) → Skill**:

| Agent | Recommended Skills | Rationale |
|---|---|---|
| `worker` / `pentest` | `api-recon`, `api-security`, `auth-*`, `web-*`, `api-graphql`, `api-websocket`, `owasp-web`, `owasp-api`, `owasp-llm`, `codeaudit`, `patch-diff`, `llm-app-security`, `mitre-mapping` | Primary active assessment and white-box review agents. Enable `bbot-recon`, `playwright-cli`, `owasp-cicd`, `owasp-mobile`, or `rea` only when needed. |
| `auto` | `api-recon`, `api-security`, `auth-jwt`, `auth-oauth`, `web-idor`, `web-sqli`, `web-ssrf`, `web-cors-headers`, `owasp-*`, `codeaudit`, `patch-diff`, `llm-app-security`, `mitre-mapping` | Keeps general chat fast and focused for local LLMs. |
| `retester` | `api-security`, `auth-jwt`, `auth-oauth`, `web-idor`, `web-sqli`, `web-ssrf`, `web-cors-headers`, `web-csrf-clickjacking`, `web-xss`, `api-graphql`, `web-nosqli` | Focused on re-verifying previously reported findings. |
| `reporter` | `mitre-mapping`, `humanizer-ko`, `owasp-web`, `owasp-api`, `owasp-llm` | Maps confirmed findings to verified MITRE/OWASP IDs and polishes Korean narrative prose while preserving PoCs/code verbatim. |
| `goals`, `planner`, `mainagent`, `task_guideline` | *(none)* | Keeps planning, orchestration, and setup-guidance prompts clean. |

---

## Offline Reference Data & Verification

- **`mitre-mapping`** bundles compact offline JSON datasets under `skills/mitre-mapping/data/`:
  - `enterprise.json` — MITRE ATT&CK Enterprise `v20.1` (15 tactics, 706 active techniques)
  - `atlas.json` — MITRE ATLAS `v2026.11` (16 tactics, 235 techniques, 44 mitigations)
  - `version.json` — dataset versions and counts
- Agents verify cited MITRE IDs offline via:
  ```bash
  python3 /app/skills/mitre-mapping/scripts/lookup.py --verify T1190 AML.T0051
  ```

---

## Licensing & Attribution

ARTEX Lite is distributed under **AGPL-3.0** (see [LICENSE](../LICENSE)). Adapted skills derived from third-party MIT and Apache-2.0 repositories retain their respective attributions in each `SKILL.md` (and `skills/mitre-mapping/NOTICE`). All skills are intended strictly for **authorized security assessments** within explicit scope.
