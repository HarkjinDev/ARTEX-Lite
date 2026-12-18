<div align="center">

<img src="web/public/logo.svg" width="84" alt="ARTEX Lite logo" />

# ARTEX Lite

**Simplified, guardrail-enforced local security testing built on ARTEX.**

Based on upstream [BaaRai/ARTEX](https://github.com/BaaRai/ARTEX) (originally [Autumn-27/ARTEX](https://github.com/Autumn-27), AGPL-3.0).

</div>

---

ARTEX Lite keeps the core multi-agent penetration testing engine and familiar ARTEX interface, while simplifying the workflow for single-user local and offline security assessments:

- **12 essential menus (3 groups)** — Removes 10 advanced/external menus so first-time operators can focus on core assessment, configuration, and safety controls.
- **Scope-centric agent harness (`liteguard`)** — Fail-closed `TaskScope` enforcement and immutable destructive command blocks at the Go backend `PreToolUse` boundary, while preserving full autonomous testing inside authorized targets.
- **Mandatory guardrail audit ledger** — Every tool execution, MCP call, skill load, budget exhaustion, and policy change is persisted to PostgreSQL (`guardrail_audit`) and viewable globally or per task.
- **Loopback-only, no login** — Runs strictly on `127.0.0.1` for a single local operator (no login screen, no JWT session setup, no external reverse-proxy exposure).
- **Local LLM (Ollama) first** — Built-in keyless Ollama preset (`http://host.docker.internal:11434/v1`) plus optional Anthropic/OpenAI-compatible providers.
- **Offline unified Docker deployment** — Single image containing the Go binary, embedded UI, and full security toolbox (`nmap`, `nuclei`, `httpx`, `subfinder`, `katana`, `ffuf`, `dalfox`, `sqlmap`, `bbot`, Playwright MCP), plus a `docker save`/`load` offline bundle script.

---

## Quick Start (Docker Compose)

Prerequisites: Docker (with Compose v2) and either a local [Ollama](https://ollama.com) instance on the host or an LLM API key.

```bash
cp .env.example .env            # set POSTGRES_PASSWORD (and optional LLM settings)
docker compose up -d --build    # builds artex-lite:local and starts PostgreSQL
```

Open **http://127.0.0.1:8787** directly — no login or setup token is required.

> Both ports (`8787` UI/API and `8788` recording proxy) are bound strictly to `127.0.0.1`.
> PostgreSQL runs on the internal Compose network only and is not published to the host.

---

## Connecting Local Ollama

ARTEX Lite does not bundle an Ollama container inside `docker-compose.yml`; instead it connects to your host's Ollama service (so GPU acceleration and local model caches stay on the host).

1. Start Ollama on your host and pull a model (for example `ollama pull qwen2.5:14b`).
   - On **macOS / Windows (Docker Desktop)**, `host.docker.internal:11434` reaches host Ollama out of the box.
   - On **Linux**, ensure Ollama listens on the Docker bridge (e.g., `OLLAMA_HOST=0.0.0.0:11434` or the `docker0` interface); `docker-compose.yml` already maps `host.docker.internal` via `host-gateway`.
2. Configure the profile in either place:
   - **Web UI**: Go to **Configuration → LLM**, click **Add Ollama (Local)** (pre-fills Format `Ollama` and Base URL `http://host.docker.internal:11434/v1`), enter your model name, and save.
   - **`.env`**:
     ```dotenv
     ARTEX_LLM_PROVIDER=ollama
     ARTEX_LLM_MODEL=qwen2.5:14b
     ARTEX_LLM_BASE_URL=http://host.docker.internal:11434/v1
     ```

You can also add Anthropic, OpenAI, or any OpenAI-compatible endpoint in **Configuration → LLM** or `.env`.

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

Open **http://127.0.0.1:8787**. External update checks (`ARTEX_UPDATE_CHECK=0`), external web search, external notification channels, and Asset Sync are disabled in the backend so no outbound SaaS calls are made.

---

## Simplified Menu Structure (12 Menus)

| Group | Menus |
|---|---|
| **Core (4)** | `Dashboard`, `Chat`, `Tasks` (includes per-task `Guardrail Audit` tab), `Findings` |
| **Configuration (5)** | `LLM`, `Agent`, `Skill`, `MCP`, `Tools` |
| **Safety & System (3)** | `Guardrail Policy`, `Guardrail Audit`, `System Settings` |

Removed from the UI: `Traffic`, `Tool Execution`, `LLM Recording`, `Assets`, `Asset Sync`, `Workspace`, `Notifications`, legacy `Interception` pages, and `Logs`.

---

## Agent Harness & Guardrail Controls

ARTEX Lite enforces safety boundaries in the Go backend (`liteguard/` + `guard/`), independent of prompt instructions:

1. **Immutable Hard Boundaries (cannot be weakened via API/UI)**
   - **Out-of-scope target hard block (Fail-Closed)**: Network-touching tool calls and MCP requests must target hosts/CIDRs/domains/ports within the task's `TaskScope` or the configured global allowlist. When no scope is defined, external targets are blocked by default.
   - **Destructive command block**: Patterns such as `rm -rf /`, `mkfs`, `dd of=/dev/...`, `shutdown`/`reboot`, and fork bombs are unconditionally blocked.
   - **Loopback-only access**: Non-loopback `-addr`/`-proxy` binds are rejected at startup (only container-internal binds under `ARTEX_DOCKER_LOOPBACK_ONLY=1` with `127.0.0.1` Docker port publishing are permitted), and non-loopback HTTP `Host` headers are rejected with `403`.
   - **Disabled external modules**: Asset Sync (`/api/sync/scopesentry/*`), external notification delivery/channels (`/api/notify/*`), external web search, and GitHub update checks return `403` or remain permanently off.
2. **Configurable Operator Policy (**Safety & System → Guardrail Policy**)**
   - Global allowlist (domains, IPs/CIDRs, ports)
   - Additional blocked tools and blocked MCP servers
   - Default task/intent token and turn budgets
3. **Mandatory Audit Ledger (**Safety & System → Guardrail Audit** & Task Detail tab)**
   - Records `allow`, `block`, and lifecycle `event` entries for tool calls, MCP calls, skill loads (`SKILL_LOAD`), budget exhaustion (`BUDGET_EXCEEDED`), and policy updates (`POLICY_UPDATED`) in PostgreSQL `guardrail_audit`.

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
go test ./liteguard/... ./guard/... ./cmd/artex/...
```

---

## License & Disclaimer

Licensed under the **GNU Affero General Public License v3.0 (AGPL-3.0)**; see [LICENSE](LICENSE).
Derivative works distributed or provided over a network must remain open-sourced under AGPL-3.0.

**Authorized use only.** ARTEX Lite is an offensive security testing tool. Use it only against systems you own or have explicit written authorization to test, strictly within authorized scope and applicable laws. All legal responsibility rests with the operator.
