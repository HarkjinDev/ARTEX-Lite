<div align="center">

<img src="web/public/banner.svg" width="100%" alt="ARTEX Lite — Simplified, scope-locked local security testing" />

<br />

<img src="web/public/logo.svg" width="84" alt="ARTEX Lite logo" />

# ARTEX Lite

**Simplified, guardrail-enforced local security testing built on ARTEX.**

Based on upstream [BaaRai/ARTEX](https://github.com/BaaRai/ARTEX) (originally [Autumn-27/ARTEX](https://github.com/Autumn-27), AGPL-3.0).

**English** | [한국어](README.ko.md)

![Go](https://img.shields.io/badge/Go-1.26.10%2B-00ADD8?style=flat-square)
![Docker Compose](https://img.shields.io/badge/Docker_Compose-v2-2496ED?style=flat-square)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-4169E1?style=flat-square)
![Scope](https://img.shields.io/badge/scope-local_only-64748b?style=flat-square)

[Overview](#overview) · [Guardrails](#agent-harness--guardrail-controls) · [Architecture](#architecture) · [Evidence & outputs](#evidence--outputs) · [Quick start](#quick-start) · [Usage](#usage) · [Web UI](#web-ui) · [Operations](#operations) · [Verification](#verification) · [Safety](#safety--scope)

</div>

## Overview

ARTEX Lite simplifies the ARTEX multi-agent security testing engine for single-user local and offline use, with backend RoE guardrails (scope enforcement, unsafe-action blocking, and full auditing) built in.

| Area | Summary |
| --- | --- |
| **14 Essential Menus** | - 4 groups (`Core`, `Configuration`, `Observability`, `Safety & System`)<br/>- Unified Agent-based setup for Skills, MCP, and Tools |
| **RoE Guardrail Harness** | - Enforces allowed target scope before any tool runs<br/>- Blocks destructive commands and container secret access |
| **Full Audit Log** | - Records every tool, MCP, and skill call in PostgreSQL<br/>- Automatically masks sensitive values |
| **Built-in Observability** | - Tracks LLM latency, tokens, cost, and tool/MCP usage<br/>- Built-in trace waterfall with no extra containers |
| **Task Guideline Advisor** | - Built-in `Chat` assistant for drafting task setup<br/>- Generates scope allowlist, settings, and goals |
| **English & Korean Support** | - One-click English / Korean UI toggle<br/>- Export Markdown reports in English or Korean |
| **Local-Only, No Login** | - Bound strictly to `127.0.0.1` for a single operator<br/>- No login screen, JWT setup, or external exposure |
| **Offline Docker Deployment** | - Single image with UI, 30 skills, and security tools<br/>- Includes `docker save`/`load` offline bundle script |

## Agent Harness & Guardrail Controls

Safety rules are enforced in the Go backend before every tool or MCP call — independent of prompts.

| Control | Details |
| --- | --- |
| **Always-On Safety Rules**<br/>*(cannot be disabled)* | - Blocks network and MCP targets outside allowed scope (fail-closed)<br/>- Blocks destructive commands, secret reads, remote pipes, and system writes<br/>- Locks access to `127.0.0.1` and disables external sync, alerts, and updates |
| **Operator Policy**<br/>*(Guardrail Policy)* | - Manage global allowed domains, IP ranges, and ports<br/>- Block specific tools or MCP servers across all agents |
| **Mandatory Audit Log**<br/>*(Guardrail Audit)* | - Records every allow, block, and skill event in PostgreSQL<br/>- Automatically redacts credentials and tokens |

## Architecture

ARTEX Lite runs the original ARTEX multi-agent engine and adds a safety gate, observability, and offline packaging inside the same Go binary and PostgreSQL database (no extra containers).

```mermaid
flowchart TB
    User["Local Operator (127.0.0.1:8787 · No Login)"] --> UI["Embedded Next.js UI (EN / KO · 14 Menus)"]
    UI --> Server["ARTEX Go Backend (Loopback-Only · Offline Modules Blocked)"]

    subgraph Core["Upstream ARTEX Multi-Agent Core"]
        direction LR
        Goals["Goal Decomposer"] --> Planner["Planner"]
        Planner --> Worker["Workers (Parallel)"]
        Worker --> Reporter["Reporter (EN / KO)"]
        Chat["Chat / Task Guideline Advisor"]
    end

    Server --> Core
    Core <--> LLM["LLM Pool (Ollama · OpenRouter · OpenAI · Anthropic)"]
    Core -.-> Skills["30 Offline Skills (Web · API · MITRE · OWASP · Humanizer-KO)"]

    subgraph Lite["ARTEX Lite Additions (In-Process · 0 Extra Containers)"]
        direction TB
        Gate{"liteguard PreToolUse Gate<br/>RoE Scope · Destructive · Policy"}
        Audit[("guardrail_audit<br/>Redacted Allow/Block/Event")]
        OTel["obstrace In-Process OTel Tracer"]
        Spans[("obs_spans<br/>Trace Waterfall & Metrics")]
    end

    Worker --> Gate
    Chat --> Gate
    Gate -->|"Allow"| Exec["Security Toolbox & MCP Servers"]
    Gate -->|"Allow / Block"| Audit
    Core --> OTel
    Gate --> OTel
    OTel --> Spans
    OTel -.->|"Optional (Off by default)"| ExtOTLP["External OTLP/HTTP Collector"]

    Exec --> Proxy["Recording Proxy (127.0.0.1:8788)"]
    Core --> PG[("PostgreSQL 16 (Internal Compose Network)<br/>Tasks · Findings · Evidence · llm_usage · guardrail_audit · obs_spans")]
    Audit --> PG
    Spans --> PG
```

| Layer | Upstream ARTEX | ARTEX Lite Additions |
| --- | --- | --- |
| **Agents & Skills** | - `Goals → Planner → Worker → Reporter` engine<br/>- Findings & Evidence tracking | - Built-in `Task Guideline` advisor<br/>- Unified Agent setup & 30 offline skills |
| **Safety** | - Prompt-level rules<br/>- Legacy interception pages | - Backend RoE guardrail gate (`PreToolUse`)<br/>- Redacted PostgreSQL audit log |
| **Observability** | - Basic token usage & separate log pages | - Unified 6-tab Observability & trace waterfall<br/>- Live system logs & optional OTLP export |
| **Deployment & UX** | - Full multi-menu UI with login | - 14-menu EN/KO UI (local-only, no login)<br/>- 2-container offline Docker bundle |

## Evidence & outputs

| Question | Where to look |
| --- | --- |
| What did the task find? | **Findings** lists the results. Open the task’s **Report** for the Markdown export. |
| Why was a call blocked? | **Guardrail Audit** shows the target, matched rule and redacted command. Filter by task or review all tasks together. |
| Where did the time go? | Follow the task’s **Trace** link to the waterfall in **Trace Explorer**. |
| Which model or tool was involved? | Open **Observability → LLM Analytics**, **Tools** or **MCP**. For live diagnostics, open **System Logs**. |

The audit table, `guardrail_audit`, records `allow`, `block` and `event` entries. Events include `SKILL_LOAD`, `BUDGET_EXCEEDED` and `POLICY_UPDATED`. Trace data lives in `obs_spans`.

## Quick start

Install Git and Docker with Compose v2. For model access, use [Ollama](https://ollama.com) on the host or have your provider’s API key ready.

```bash
git clone --branch lite-v2 https://github.com/HarkjinDev/ARTEX-Lite.git
cd ARTEX-Lite
cp .env.example .env
```

Set `POSTGRES_PASSWORD` in `.env` before starting the containers.

```bash
docker compose up -d --build
docker compose ps
```

Open **http://127.0.0.1:8787**. There’s no login screen. The recording proxy listens on `127.0.0.1:8788`. PostgreSQL stays on the internal Compose network.

<details>
<summary><strong>Run offline with a Docker image bundle</strong></summary>

Build the bundle from the repository root on a machine with internet access.

```bash
scripts/offline-bundle.sh save --build
```

The archive contains `artex-lite:local` and `postgres:16-alpine`. Copy the repository, `dist/artex-lite-offline-bundle.tar.gz` and its `.sha256` file to the offline host. Keep the same directory layout.

Load both images on the offline host. For a fresh install, copy the sample configuration.

```bash
scripts/offline-bundle.sh load dist/artex-lite-offline-bundle.tar.gz
cp .env.example .env
# Set POSTGRES_PASSWORD in .env before continuing.
docker compose up -d --no-build
```

Ollama runs on the host. Make sure the model is already available there.

</details>

## Usage

1. **Connect a model.** Open **Configuration → LLM → + Create**. Select a provider, enter the model name and test the connection before saving.
2. **Draft the task.** In **Chat**, select **Task Guideline** and describe the authorized target and limits. Review the suggested allowlist and checklist.
3. **Create the task.** In **Tasks**, copy the description and goal into a new task. Check the scope and agent settings before starting it.
4. **Review the results.** Open the task’s **Findings**, check **Guardrail Audit** for blocked calls and download the **Report**.

<details>
<summary><strong>Configure Ollama or OpenRouter</strong></summary>

| Format | Model | Connection |
| --- | --- | --- |
| Ollama | A model installed on the host, such as `qwen2.5:14b` | Set the base URL to `http://host.docker.internal:11434/v1`. Leave the API key blank. |
| OpenRouter | The provider’s model slug | Enter the API key in the profile or set `OPENROUTER_API_KEY` in `.env`. |

Docker Desktop resolves `host.docker.internal` on macOS and Windows. On Linux, Compose maps the same name to the host gateway. Check that Ollama accepts connections from the Docker bridge.

Use **Pool Settings** to turn model failover on or off.

</details>

## Web UI

The sidebar has 14 menus in four groups.

| Group | Menus |
| --- | --- |
| **Core** | Dashboard · Chat · Tasks · Findings |
| **Configuration** | LLM · Agent · Skill · MCP · Tools |
| **Observability** | Observability · System Logs |
| **Safety & System** | Guardrail Policy · Guardrail Audit · System Settings |

The interface defaults to English. Use the gear menu in the upper right to switch to **한국어**. You can also download a Korean Markdown report.

## Operations

| Location | Contents |
| --- | --- |
| `pgdata` Docker volume | PostgreSQL database |
| `./data` | Task files, traffic index and transcripts |
| `./keys` | The generated `secret.key` used to encrypt stored credentials |
| `./skills` | Agent skills mounted from the host. Changes don’t require an image rebuild. |

```bash
scripts/backup.sh --with-data
```

**Keep a separate, secure backup of `./keys`.** You’ll need the original `secret.key` to read stored credentials after you restore the database.

## Verification

Once the containers are running, check that the API responds.

```bash
curl -fsS http://127.0.0.1:8787/api/health
```

<details>
<summary><strong>Build from source and run the backend tests</strong></summary>

Use Go 1.26.10 or later and Node.js 22 or later. Start in a fresh checkout at the repository root.

```bash
(cd web && npm ci && npm run build:static)
mkdir -p server/webui/dist
cp -R web/out/. server/webui/dist/
CGO_ENABLED=0 go build -tags embedui -o artex ./cmd/artex

# Set ARTEX_TEST_PG_DSN to a test database for PostgreSQL-backed tests.
go test ./liteguard/... ./guard/... ./obstrace/... ./report/... ./cmd/artex/...
```

</details>

## Safety & scope

**Use ARTEX Lite only on systems you own or have explicit written permission to test.** Stay within the agreed scope and follow applicable laws. You are responsible for your use of the tool.

- **Target scope.** Network requests must match the task’s `TaskScope` or the global allowlist. If neither defines a scope, the backend blocks external targets with `HARD_SCOPE_EMPTY`. This includes bare hostnames passed to MCP.
- **Operator policy.** In **Guardrail Policy**, set allowed domains, IP ranges and ports, or block individual tools and MCP servers.
- **Fixed rules.** The UI and API cannot disable checks for destructive commands, secret reads, remote scripts piped to a shell or writes to protected paths.
- **Local access.** Keep the UI and recording proxy bound to loopback. Asset Sync, external notifications and automatic update checks are disabled. Hosted model profiles still make outbound requests.

## License

ARTEX Lite uses the **GNU Affero General Public License v3.0 (AGPL-3.0)**. See [LICENSE](LICENSE) for the full terms, including source code obligations for modified versions shared over a network.
