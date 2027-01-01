<div align="center">

<img src="web/public/banner.svg" width="100%" alt="ARTEX Lite — ARTEX 기반의 간소화·가드레일 강제형 로컬 보안 점검 도구" />

<br />

<img src="web/public/logo.svg" width="84" alt="ARTEX Lite 로고" />

# ARTEX Lite

**ARTEX 기반의 간소화·가드레일 강제형 로컬 보안 점검 도구**

원본 저장소 [BaaRai/ARTEX](https://github.com/BaaRai/ARTEX) (원작 [Autumn-27/ARTEX](https://github.com/Autumn-27), AGPL-3.0)를 기반으로 합니다.

[English](README.md) | **한국어**

![Go](https://img.shields.io/badge/Go-1.26.10%2B-00ADD8?style=flat-square)
![Docker Compose](https://img.shields.io/badge/Docker_Compose-v2-2496ED?style=flat-square)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-4169E1?style=flat-square)
![Scope](https://img.shields.io/badge/scope-local_only-64748b?style=flat-square)

[Overview](#overview) · [Guardrails](#agent-harness--guardrail-controls) · [Architecture](#architecture) · [Evidence & outputs](#evidence--outputs) · [Quick start](#quick-start) · [Usage](#usage) · [Web UI](#web-ui) · [Operations](#operations) · [Verification](#verification) · [Safety](#safety--scope)

</div>

## Overview

ARTEX Lite는 기존 ARTEX 멀티 에이전트 엔진을 단일 사용자의 로컬·오프라인 점검 환경에 맞게 단순화하고, 백엔드 실행 경계에 RoE 가드레일(범위 강제·위험 명령 차단·전수 감사)을 내장한 버전입니다.

| 구분 | 핵심 내용 |
| --- | --- |
| **14개 핵심 메뉴** | - 4개 그룹(`핵심 기능`, `구성 설정`, `관측성`, `안전 및 시스템`)으로 정리<br/>- Agent 중심으로 Skill·MCP·Tools 설정 일원화 |
| **RoE 가드레일 하네스** | - 도구 실행 직전 허용 범위(Scope) 강제 검사<br/>- 파괴적 명령 및 컨테이너 비밀값 접근 차단 |
| **전수 감사 기록** | - 모든 도구·MCP·스킬 호출을 PostgreSQL에 저장<br/>- 민감정보 및 키 값 자동 마스킹 |
| **내장 Observability** | - LLM 지연시간·토큰·비용, 도구/MCP 이력 통합 조회<br/>- 추가 컨테이너 없이 실행 워터폴 제공 |
| **Task Guideline 가이드** | - 채팅에서 대상·조건 입력만으로 작업 초안 생성<br/>- 허용 목록·설정·목표·체크리스트 자동 제안 |
| **한/영 UI 및 보고서** | - 클릭 한 번으로 영문/한글 UI 전환<br/>- 한국어·영문 Markdown 보고서 다운로드 |
| **로컬 전용 · 로그인 없음** | - `127.0.0.1`에서만 실행되는 단일 운영자 환경<br/>- 로그인 화면·JWT 설정·외부 노출 없음 |
| **오프라인 Docker 배포** | - UI, 30개 스킬, 보안 도구를 단일 이미지에 통합<br/>- 폐쇄망용 `docker save`/`load` 번들 스크립트 제공 |

## Agent Harness & Guardrail Controls

안전 규칙은 프롬프트와 무관하게 Go 백엔드에서 모든 도구·MCP 호출 직전에 강제됩니다.

| 통제 구분 | 핵심 내용 |
| --- | --- |
| **고정 안전 규칙**<br/>*(해제 불가)* | - 허용 범위 밖 외부 네트워크·MCP 호출 기본 차단(Fail-Closed)<br/>- 파괴 명령, 비밀값 조회, 원격 스크립트 파이프, 보호 경로 쓰기 차단<br/>- `127.0.0.1` 접속 제한 및 외부 동기화·알림·자동 업데이트 차단 |
| **운영자 정책**<br/>*(Guardrail 정책)* | - 전역 허용 도메인·IP 대역·포트 직접 관리<br/>- 특정 도구 또는 MCP 서버 전체 차단 |
| **필수 감사 기록**<br/>*(Guardrail 감사)* | - 모든 허용·차단·스킬 로드 이력을 PostgreSQL에 저장<br/>- 인증정보·토큰 자동 마스킹 |

## Architecture

ARTEX Lite는 기존 ARTEX 멀티 에이전트 엔진 위에 안전 게이트, 관측 기능, 오프라인 패키징을 같은 Go 바이너리와 PostgreSQL 안에 통합했습니다(추가 컨테이너 없음).

```mermaid
flowchart TB
    User["로컬 운영자 (127.0.0.1:8787 · 로그인 없음)"] --> UI["임베디드 Next.js UI (한/영 · 14개 메뉴)"]
    UI --> Server["ARTEX Go 백엔드 (루프백 전용 · 외부 모듈 차단)"]

    subgraph Core["기존 원본 ARTEX 멀티 에이전트 코어"]
        direction LR
        Goals["Goal Decomposer"] --> Planner["Planner"]
        Planner --> Worker["Workers (병렬 실행)"]
        Worker --> Reporter["Reporter (한/영 보고서)"]
        Chat["Chat / Task Guideline 가이드"]
    end

    Server --> Core
    Core <--> LLM["LLM Pool (Ollama · OpenRouter · OpenAI · Anthropic)"]
    Core -.-> Skills["30개 오프라인 스킬 (Web · API · MITRE · OWASP · Humanizer-KO)"]

    subgraph Lite["ARTEX Lite 추가 계층 (인프로세스 · 추가 컨테이너 0개)"]
        direction TB
        Gate{"liteguard PreToolUse 게이트<br/>RoE Scope · 파괴/비밀 차단 · 정책"}
        Audit[("guardrail_audit<br/>마스킹 허용/차단/이벤트 원장")]
        OTel["obstrace 인프로세스 OTel 트레이서"]
        Spans[("obs_spans<br/>워터폴 추적 및 성능 지표")]
    end

    Worker --> Gate
    Chat --> Gate
    Gate -->|"허용"| Exec["보안 도구 모음 및 MCP 서버"]
    Gate -->|"허용 / 차단"| Audit
    Core --> OTel
    Gate --> OTel
    OTel --> Spans
    OTel -.->|"선택적 연동 (기본 Off)"| ExtOTLP["외부 OTLP/HTTP Collector"]

    Exec --> Proxy["녹화 프록시 (127.0.0.1:8788)"]
    Core --> PG[("PostgreSQL 16 (Compose 내부 네트워크)<br/>Tasks · Findings · Evidence · llm_usage · guardrail_audit · obs_spans")]
    Audit --> PG
    Spans --> PG
```

| 계층 | 기존 ARTEX | ARTEX Lite 추가 |
| --- | --- | --- |
| **에이전트 · 스킬** | - `Goals → Planner → Worker → Reporter` 엔진<br/>- 취약점(Findings) · 증적(Evidence) 관리 | - `Task Guideline` 가이드 기본 내장<br/>- Agent 중심 통합 설정 · 30개 오프라인 스킬 |
| **실행 안전** | - 프롬프트 기반 안내<br/>- 기존 Interception 화면 | - 백엔드 RoE 가드레일 게이트(`PreToolUse`)<br/>- 비밀값 마스킹 PostgreSQL 감사 기록 |
| **관측성** | - 기본 토큰 집계 및 분산된 로그 화면 | - 통합 6개 탭 Observability · 실행 워터폴<br/>- 실시간 시스템 로그 · 선택적 OTLP 내보내기 |
| **배포 · UX** | - 로그인 포함 전체 메뉴 구성 | - 로그인 없는 로컬 전용 14개 메뉴(한/영)<br/>- 2-컨테이너 오프라인 Docker 번들 |

## Evidence & outputs

| 확인할 내용 | 화면에서 찾는 방법 |
| --- | --- |
| 어떤 문제가 발견됐나요? | **취약점**에서 결과를 확인하고 작업 상세 화면에서 Markdown 보고서를 내려받습니다. |
| 왜 호출이 차단됐나요? | **Guardrail 감사**에서 대상과 적용 규칙, 민감한 값을 가린 명령을 확인합니다. 전체 기록을 보거나 작업별로 좁혀 볼 수 있습니다. |
| 어느 단계에서 시간이 오래 걸렸나요? | 작업 상세 화면의 **Trace** 링크를 열면 **Trace Explorer**에서 호출 순서와 소요 시간이 한눈에 보입니다. |
| 어떤 모델과 도구를 썼나요? | **Observability**에서 **LLM Analytics**, **Tools**, **MCP**를 엽니다. 실시간 로그는 **시스템 로그**에서 확인합니다. |

`guardrail_audit`에는 허용(`allow`), 차단(`block`), 이벤트(`event`)가 기록됩니다. 이벤트에는 `SKILL_LOAD`, `BUDGET_EXCEEDED`, `POLICY_UPDATED` 등이 있습니다. 각 호출의 실행 구간은 `obs_spans`에 저장합니다.

## Quick start

Git과 Docker(Compose v2 포함)를 설치하세요. 로컬에서 모델을 실행하려면 [Ollama](https://ollama.com)를, 외부 모델을 쓰려면 해당 서비스의 API 키를 준비합니다.

```bash
git clone --branch lite-v2 https://github.com/HarkjinDev/ARTEX-Lite.git
cd ARTEX-Lite
cp .env.example .env
```

`.env`에서 `POSTGRES_PASSWORD`를 설정한 뒤 컨테이너를 시작합니다.

```bash
docker compose up -d --build
docker compose ps
```

[**http://127.0.0.1:8787**](http://127.0.0.1:8787)을 열면 로그인 없이 바로 작업을 시작할 수 있습니다. 녹화 프록시는 `127.0.0.1:8788`에서 실행합니다. PostgreSQL에는 Compose 내부 네트워크에서만 접속할 수 있습니다.

기본 언어는 영어입니다. 오른쪽 위 톱니바퀴 메뉴에서 **한국어**로 바꾸면 아래 메뉴 이름과 일치합니다.

<details>
<summary><strong>폐쇄망에서 Docker 이미지로 설치하기</strong></summary>

인터넷에 연결된 컴퓨터에서 저장소 루트로 이동해 `artex-lite:local`과 `postgres:16-alpine` 이미지를 하나의 압축 파일로 묶습니다.

```bash
scripts/offline-bundle.sh save --build
```

저장소를 폐쇄망 컴퓨터로 복사할 때는 `dist/`에 생성된 두 파일도 함께 옮기세요.

- `dist/artex-lite-offline-bundle.tar.gz`
- `dist/artex-lite-offline-bundle.tar.gz.sha256`

폐쇄망 컴퓨터에서 이미지를 불러옵니다. 처음 설치할 때만 예제 설정 파일을 복사하세요.

```bash
scripts/offline-bundle.sh load dist/artex-lite-offline-bundle.tar.gz
cp .env.example .env
# 다음 명령을 실행하기 전에 .env에서 POSTGRES_PASSWORD를 설정하세요.
docker compose up -d --no-build
```

Ollama는 호스트에서 실행합니다. 폐쇄망으로 옮기기 전에 사용할 모델도 미리 준비하세요.

</details>

## Usage

1. **모델 연결** — **구성 설정 → LLM**에서 `+ Create`를 누릅니다. 제공업체를 선택하고 모델 이름을 입력합니다. 연결 테스트를 마치면 저장하세요.
2. **작업 초안 작성** — **채팅**에서 **Task Guideline**을 선택하고 점검 대상과 허가받은 범위를 알려 주세요. 제안받은 허용 목록과 체크리스트가 실제 조건과 맞는지 검토합니다.
3. **작업 실행** — **작업**에서 새 작업을 만들고 초안의 설명과 목표를 붙여 넣습니다. 실행 전에 점검 범위와 에이전트 설정을 한 번 더 확인하세요.
4. **결과 검토** — **취약점**에서 점검 결과를 살펴보고 **Guardrail 감사**에서 차단된 호출을 확인합니다. 보고서는 작업 상세 화면에서 내려받습니다.

<details>
<summary><strong>Ollama와 OpenRouter 연결 설정</strong></summary>

| 형식 | 모델 이름 | 연결 설정 |
| --- | --- | --- |
| Ollama | 호스트에 설치한 모델 이름(예시 `qwen2.5:14b`) | 기본 URL에 `http://host.docker.internal:11434/v1`을 입력하고 API 키는 비워 둡니다. |
| OpenRouter | 제공업체가 지정한 모델 ID(slug) | 프로필에 API 키를 입력하거나 `.env`에 `OPENROUTER_API_KEY`를 설정합니다. |

macOS와 Windows의 Docker Desktop에서는 `host.docker.internal`로 호스트에 연결합니다. Linux에서는 Compose가 이 이름을 호스트 게이트웨이에 연결합니다. Ollama가 Docker 브리지에서 들어오는 연결을 허용하는지 확인하세요.

**Pool Settings**에서 모델 장애 시 자동 전환을 켜거나 끕니다.

</details>

## Web UI

사이드바는 4개 그룹으로 나뉘며 메뉴는 모두 14개입니다.

| 그룹 | 메뉴 |
| --- | --- |
| **핵심 기능** | 대시보드 · 채팅 · 작업 · 취약점 |
| **구성 설정** | LLM · Agent · Skill · MCP · Tools |
| **관측성** | Observability · 시스템 로그 |
| **안전 및 시스템** | Guardrail 정책 · Guardrail 감사 · 시스템 설정 |

화면 언어와 별도로 최종 보고서를 한국어로 받을 수 있습니다.

## Operations

| 저장 위치 | 내용 |
| --- | --- |
| Docker 볼륨 `pgdata` | PostgreSQL 데이터베이스 |
| `./data` | 작업 파일, 트래픽 색인, 대화 기록 |
| `./keys` | API 키 등 인증 정보를 암호화할 때 쓰는 `secret.key` |
| `./skills` | 호스트에서 연결한 에이전트 스킬. 수정 후 이미지를 다시 빌드할 필요가 없습니다. |

데이터베이스와 작업 파일을 함께 백업하려면 아래 명령을 실행하세요.

```bash
scripts/backup.sh --with-data
```

**`./keys`는 따로 백업해 안전한 곳에 보관하세요.** 데이터베이스를 복원한 뒤 저장해 둔 인증 정보를 읽으려면 원래 쓰던 `secret.key`가 필요합니다.

## Verification

컨테이너가 시작되면 로컬 API가 응답하는지 확인합니다.

```bash
curl -fsS http://127.0.0.1:8787/api/health
```

<details>
<summary><strong>소스 빌드와 백엔드 테스트</strong></summary>

Go 1.26.10 이상과 Node.js 22 이상이 필요합니다. 새로 복제한 저장소의 루트에서 실행하세요.

```bash
(cd web && npm ci && npm run build:static)
mkdir -p server/webui/dist
cp -R web/out/. server/webui/dist/
CGO_ENABLED=0 go build -tags embedui -o artex ./cmd/artex

# PostgreSQL 테스트를 실행하려면 ARTEX_TEST_PG_DSN에 테스트용 DB 연결 문자열을 설정하세요.
go test ./liteguard/... ./guard/... ./obstrace/... ./report/... ./cmd/artex/...
```

</details>

## Safety & scope

**직접 소유하거나 서면으로 명시적인 점검 허가를 받은 시스템에서만 사용하세요.** 허가받은 범위와 관련 법령을 준수해야 하며 사용에 따른 법적 책임은 운영자에게 있습니다.

- **점검 범위** — 네트워크 요청 대상은 작업의 `TaskScope`나 전역 허용 목록에 있어야 합니다. 둘 다 비어 있으면 외부 요청을 `HARD_SCOPE_EMPTY`로 차단합니다. MCP에 호스트 이름만 전달해도 같은 규칙이 적용됩니다.
- **운영자 설정** — **Guardrail 정책**에서 도메인, IP 대역, 포트를 허용하거나 특정 도구와 MCP 서버를 차단합니다.
- **고정 규칙** — 데이터 파괴 명령, 비밀값 조회, 원격 스크립트를 셸에 바로 넘겨 실행하는 명령, 보호 경로 쓰기를 차단합니다. 화면이나 API에서 이 규칙을 끌 수 없습니다.
- **로컬 접속** — 웹 화면과 녹화 프록시는 루프백 주소에서만 사용하세요. 자산 동기화, 외부 알림, 자동 업데이트 확인은 꺼져 있습니다. 외부 모델을 선택하면 해당 서비스로 요청이 전송됩니다.

## License

ARTEX Lite는 **GNU Affero General Public License v3.0 (AGPL-3.0)**을 따릅니다. 수정본을 배포하거나 네트워크로 서비스할 때의 소스 코드 공개 의무는 [LICENSE](LICENSE)를 참고하세요.
