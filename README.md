<div align="center">

<img src="web/public/logo.svg" width="84" alt="ARTEX Lite logo" />

# ARTEX Lite

**Simplified, guardrail-enforced local security testing built on ARTEX.**

Based on upstream [BaaRai/ARTEX](https://github.com/BaaRai/ARTEX) (originally [Autumn-27/ARTEX](https://github.com/Autumn-27), AGPL-3.0).

**English** | [한국어](README.ko.md)

</div>

---

ARTEX Lite preserves the core multi-agent penetration testing engine and familiar ARTEX interface while simplifying the workflow for single-user local and offline security assessments:

- **14 essential menus (4 groups)** — Streamlined around `Core`, `Configuration`, `Observability`, and `Safety & System`, with unified Agent-centric binding for `Skill`, `MCP`, and `Tools`.
- **Scope-centric agent harness (`liteguard`)** — Fail-closed `TaskScope` & global allowlist enforcement (including MCP bare-hostname targets) plus immutable destructive-command, secret-exfiltration, remote-pipe, and protected-path write blocks at the Go `PreToolUse` boundary.
- **Mandatory guardrail audit ledger** — Every tool call, MCP call, skill load, budget event, and policy change is persisted to PostgreSQL (`guardrail_audit`) with automatic secret redaction (`[REDACTED]`), viewable globally or per task.
- **Lightweight Native Observability (0 extra containers)** — Built-in in-process OpenTelemetry-compatible span tracing (`obs_spans`), `Overview`, `LLM Analytics`, `Tools`, `MCP`, `Trace Explorer` waterfall, retention/pricing/optional OTLP export, and real-time `System Logs`.
- **Built-in `Task Guideline` advisor agent** — Pre-seeded conversational advisor in `Chat` that turns a target and a few conditions into a copy-paste-ready ARTEX Lite Task setup guideline (allowlist, settings, Description, Goal, and checklist).
- **English / Korean UI & Report Output** — Defaults to `English` (`en`) with one-click `한국어` (`ko`) switching via the top-right gear menu, offline-bundled `Pretendard` font, and optional Korean Markdown report generation & download (while keeping internal security-testing prompts in English for accuracy).
- **Loopback-only, no login** — Runs strictly on `127.0.0.1` for a single local operator (no login screen, no JWT setup, no external exposure).
- **Local LLM (Ollama) & OpenRouter ready** — Unified `+ Create` LLM profile setup with keyless Ollama (`http://host.docker.internal:11434/v1`), OpenRouter, OpenAI, and Anthropic support, plus one-click `Pool Settings` On/Off failover.
- **Offline unified Docker deployment** — Single image containing the Go binary, embedded static UI, and full security toolbox (`nmap`, `nuclei`, `httpx`, `subfinder`, `katana`, `ffuf`, `dalfox`, `sqlmap`, `bbot`, Playwright MCP), plus a `docker save`/`load` offline bundle script.

---

## Quick Start (Docker Compose)

Prerequisites: Docker (with Compose v2) and either a local [Ollama](https://ollama.com) instance on the host or an LLM API key (e.g., OpenRouter, OpenAI, Anthropic).

```bash
cp .env.example .env            # set POSTGRES_PASSWORD (and optional LLM settings)
docker compose up -d --build    # builds artex-lite:local and starts PostgreSQL
```

Open **http://127.0.0.1:8787** directly — no login or setup token is required.

> Both ports (`8787` UI/API and `8788` recording proxy) are bound strictly to `127.0.0.1`.
> PostgreSQL runs on the internal Compose network only and is not published to the host.

---

## Connecting Local Ollama or OpenRouter

ARTEX Lite does not bundle an Ollama container inside `docker-compose.yml`; instead it connects to your host's Ollama service so GPU acceleration and local model caches remain on the host.

1. Start Ollama on your host and pull a model (for example `ollama pull qwen2.5:14b`).
   - On **macOS / Windows (Docker Desktop)**, `host.docker.internal:11434` reaches host Ollama out of the box.
   - On **Linux**, ensure Ollama listens on the Docker bridge (`OLLAMA_HOST=0.0.0.0:11434` or `docker0`); `docker-compose.yml` already maps `host.docker.internal` via `host-gateway`.
2. Add an LLM profile in **Configuration → LLM → + Create**:
   - **Ollama (Local)**: Select Format `Ollama`, Base URL `http://host.docker.internal:11434/v1`, enter your model name, leave API key empty, and test/save.
   - **OpenRouter**: Select Format `OpenRouter`, enter your model slug and API key (or set `OPENROUTER_API_KEY` in `.env`), and test/save.
   - **Anthropic / OpenAI / OpenAI-compatible**: Also supported in `+ Create` or `.env`.

---

## Offline / Air-Gapped Deployment

Use [scripts/offline-bundle.sh](scripts/offline-bundle.sh) to build and export both required Docker images (`artex-lite:local` and `postgres:16-alpine`) into a single compressed archive with a SHA-256 checksum.

### 1. On an online build machine

```bash
scripts/offline-bundle.sh save --build
# Produces:
#   dist/artex-lite-offline-bundle.tar.gz
#   dist/artex-lite-offline-bundle.tar.gz.sha256
```

You can pass a custom output path (e.g., `scripts/offline-bundle.sh save --build /path/to/artex-lite.tar.gz`).

### 2. Transfer to the offline host

Copy the repository (or at minimum `docker-compose.yml`, `.env.example`, `skills/`, `scripts/offline-bundle.sh`) together with the `.tar.gz` and `.tar.gz.sha256` files to the air-gapped machine.

### 3. Load and start offline

```bash
scripts/offline-bundle.sh load dist/artex-lite-offline-bundle.tar.gz
cp .env.example .env            # set POSTGRES_PASSWORD (and local Ollama if desired)
docker compose up -d --no-build
```

Open **http://127.0.0.1:8787**. External update checks (`ARTEX_UPDATE_CHECK=0`), external notification channels, and Asset Sync are disabled in the backend so no unsolicited outbound SaaS calls are made.

---

## Simplified Menu Structure (14 Menus)

| Group | Menus |
|---|---|
| **Core (4)** | `Dashboard`, `Chat` (includes pre-seeded `Task Guideline` advisor), `Tasks` (includes per-task `Guardrail Audit`, `Report` download, and `Trace` link), `Findings` |
| **Configuration (5)** | `LLM`, `Agent`, `Skill`, `MCP`, `Tools` |
| **Observability (2)** | `Observability` (`Overview`, `LLM Analytics`, `Tools`, `MCP`, `Trace Explorer`, `Settings`), `System Logs` |
| **Safety & System (3)** | `Guardrail Policy`, `Guardrail Audit`, `System Settings` |

---

## Agent Harness & Guardrail Controls

ARTEX Lite enforces safety boundaries in the Go backend (`liteguard/` + `guard/`), independent of prompt instructions:

1. **Immutable Safety Defaults (cannot be weakened via API/UI)**
   - **Out-of-scope target hard block (Fail-Closed)**: Network-touching shell commands, HTTP tools, and MCP requests (including bare-hostname parameters) must match the task's `TaskScope` or the configured global allowlist. When no scope is defined, external targets are blocked (`HARD_SCOPE_EMPTY`).
   - **Destructive command & secret exfiltration block**: Unconditionally blocks filesystem destruction (`rm -rf /`, bypass variants, `mkfs`, `dd of=/dev/...`, `find / -delete`, `shutil.rmtree`), container secret reads (`/app/keys/secret.key`, `/proc/*/environ`, `env`/`printenv`), remote script pipes (`curl|sh`, `wget|bash`), process/firewall teardown (`kill -9 -1`, `iptables -F`), and `Write`/`Edit` writes to protected paths (`/etc/`, `/app/keys/`, `/app/artex`, `/app/start.sh`).
   - **Loopback-only access**: Non-loopback `-addr`/`-proxy` binds are rejected at startup (only container-internal binds under `ARTEX_DOCKER_LOOPBACK_ONLY=1` with `127.0.0.1` Docker port publishing are permitted), and non-loopback HTTP `Host` headers are rejected with `403`.
   - **Offline module blocks**: Asset Sync (`/api/sync/scopesentry/*`), external notification delivery/channels (`/api/notify/*`), and GitHub automatic update checks remain permanently disabled.
2. **Configurable Operator Policy (Safety & System → Guardrail Policy)**
   - **Global Scope Allowlist** (domains, IPs/CIDRs, ports)
   - **MCP Guardrail** (block specific MCP servers)
   - **Tools Guardrail** (block specific tools)
3. **Mandatory Audit Ledger (Safety & System → Guardrail Audit & Task Detail tab)**
   - Records `allow`, `block`, and lifecycle `event` entries (`SKILL_LOAD`, `BUDGET_EXCEEDED`, `POLICY_UPDATED`) in PostgreSQL `guardrail_audit` with expandable detail panels (redacted commands, matched block patterns, extracted targets, and session/intent IDs).

---

## Operations & Backups

- Persistent host mounts:
  - `./data` — runtime task artifacts, traffic index, transcripts
  - `./keys` — auto-generated `secret.key` (AES-256-GCM key for encrypted DB secrets)
  - `./skills` — agent skills (mounted from host; edits do not require rebuilding the image)
  - `pgdata` Docker volume — PostgreSQL database
- Backup PostgreSQL (and optionally `./data`):
  ```bash
  scripts/backup.sh --with-data
  ```
  Always back up `./keys` alongside database dumps if you store encrypted secrets (such as external API keys or task credentials).

---

## Building & Testing from Source

Requires Go 1.26+ and Node.js 22+ (or Docker).

```bash
# Build embedded single binary
cd web && npm ci && npm run build:static && cd ..
rm -rf server/webui/dist && cp -r web/out server/webui/dist
CGO_ENABLED=0 go build -tags embedui -o artex ./cmd/artex

# Run core Lite v2 backend tests (set ARTEX_TEST_PG_DSN for DB-backed tests)
go test ./liteguard/... ./guard/... ./obstrace/... ./report/... ./cmd/artex/...
```

---

## License & Disclaimer

Licensed under the **GNU Affero General Public License v3.0 (AGPL-3.0)**; see [LICENSE](LICENSE).
Derivative works distributed or provided over a network must remain open-sourced under AGPL-3.0.

**Authorized use only.** ARTEX Lite is an offensive security testing tool. Use it only against systems you own or have explicit written authorization to test, strictly within authorized scope and applicable laws. All legal responsibility rests with the operator.
