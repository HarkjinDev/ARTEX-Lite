<div align="center">

<img src="web/public/logo.svg" width="84" alt="ARTEX Lite 로고" />

# ARTEX Lite

**ARTEX 기반의 간소화·가드레일 강제형 로컬 보안 점검 도구**

원본 저장소 [BaaRai/ARTEX](https://github.com/BaaRai/ARTEX) (원작 [Autumn-27/ARTEX](https://github.com/Autumn-27), AGPL-3.0)를 기반으로 합니다.

[English](README.md) | **한국어**

</div>

---

ARTEX Lite는 기존 ARTEX의 멀티 에이전트 침투 테스트 엔진과 익숙한 인터페이스를 유지하면서, 단일 사용자의 로컬·오프라인 보안 점검 환경에 맞게 메뉴를 단순화하고 실행 가드레일을 내장한 버전입니다.

- **14개 핵심 메뉴 (4개 그룹)** — `Core`, `Configuration`, `Observability`, `Safety & System` 중심으로 정리하고, `Skill`·`MCP`·`Tools` 연결을 Agent 중심으로 일원화했습니다.
- **범위(Scope) 중심 에이전트 하네스 (`liteguard`)** — Go 백엔드 `PreToolUse` 경계에서 Fail-Closed `TaskScope` 및 전역 허용 목록(MCP 베어 호스트명 포함)을 강제하고, 파괴적 명령·비밀값 탈취·원격 스크립트 파이프·보호 경로 쓰기를 불변 규칙으로 차단합니다.
- **필수 가드레일 감사 원장 (`guardrail_audit`)** — 모든 도구 호출, MCP 호출, Skill 로드, 예산 이벤트, 정책 변경 이력을 비밀값 자동 마스킹(`[REDACTED]`)과 함께 PostgreSQL에 기록하며 전역 및 Task 상세에서 조회할 수 있습니다.
- **경량 네이티브 Observability (추가 컨테이너 0개)** — Go 프로세스 내부 OpenTelemetry 호환 스팬 계측(`obs_spans`), `Overview`, `LLM Analytics`, `Tools`, `MCP`, `Trace Explorer` 워터폴, 보존기간·단가·선택적 OTLP 내보내기, 실시간 `System Logs`를 제공합니다.
- **`Task Guideline` 대화형 가이드 에이전트 기본 내장** — 최초 기동 시 자동 시딩되며, `Chat`에서 대상과 몇 가지 조건만 입력하면 바로 복사해 쓸 수 있는 ARTEX Lite 작업 설정 가이드(허용 범위, 설정, 설명, 목표, 점검 체크리스트)를 생성합니다.
- **한/영 UI 전환 및 한국어 보고서 출력** — 기본 진입은 `English`(`en`)이며, 우측 상단 톱니바퀴에서 클릭 한 번으로 `한국어`(`ko`, 오프라인 번들 `Pretendard` 글꼴 적용)로 전환할 수 있습니다. 내부 보안 점검 프롬프트는 정확도를 위해 영문으로 유지하면서, 최종 Markdown 보고서만 한국어로 출력·다운로드할 수 있습니다.
- **로컬 전용(Loopback-only) · 로그인 없음** — 단일 로컬 운영자 환경에 맞춰 `127.0.0.1`에서만 바인딩되며 로그인 화면이나 JWT 설정이 필요 없습니다.
- **로컬 LLM (Ollama) 및 OpenRouter 지원** — 통합 `+ Create` 화면에서 API 키 없는 로컬 Ollama(`http://host.docker.internal:11434/v1`), OpenRouter, OpenAI, Anthropic을 간편하게 등록하고, `Pool Settings` On/Off 버튼으로 장애 조치를 제어합니다.
- **오프라인 통합 Docker 배포** — Go 단일 바이너리, 임베디드 정적 UI, 보안 도구 모음(`nmap`, `nuclei`, `httpx`, `subfinder`, `katana`, `ffuf`, `dalfox`, `sqlmap`, `bbot`, Playwright MCP)을 하나의 이미지에 담았으며, `docker save`/`load` 오프라인 번들 스크립트를 제공합니다.

---

## 빠른 시작 (Docker Compose)

사전 준비: Docker (Compose v2 포함) 및 호스트의 로컬 [Ollama](https://ollama.com) 또는 LLM API 키(OpenRouter, OpenAI, Anthropic 등).

```bash
cp .env.example .env            # POSTGRES_PASSWORD 및 선택적 LLM 설정 입력
docker compose up -d --build    # artex-lite:local 빌드 및 PostgreSQL 기동
```

브라우저에서 **http://127.0.0.1:8787**에 바로 접속합니다(별도 로그인·초기 토큰 없음).

> 두 포트(`8787` UI/API, `8788` 레코딩 프록시)는 모두 `127.0.0.1`에만 바인딩됩니다.
> PostgreSQL은 Compose 내부 네트워크에서만 동작하며 호스트에 포트를 노출하지 않습니다.

---

## 로컬 Ollama 및 OpenRouter 연결

ARTEX Lite는 `docker-compose.yml` 내부에 Ollama 컨테이너를 포함하지 않고, 호스트에서 실행 중인 Ollama에 연결하여 GPU 가속과 로컬 모델 캐시를 그대로 활용합니다.

1. 호스트에서 Ollama를 실행하고 모델을 받습니다(예: `ollama pull qwen2.5:14b`).
   - **macOS / Windows (Docker Desktop)**: 별도 설정 없이 `host.docker.internal:11434`로 호스트 Ollama에 접속됩니다.
   - **Linux**: Ollama가 Docker 브리지에서 수신하도록 설정하세요(`OLLAMA_HOST=0.0.0.0:11434` 또는 `docker0`). `docker-compose.yml`에는 이미 `host-gateway` 매핑이 포함되어 있습니다.
2. **Configuration → LLM → + Create**에서 모델 프로필을 추가합니다.
   - **Ollama (로컬)**: Format `Ollama`, Base URL `http://host.docker.internal:11434/v1`, 모델명 입력(API 키 비움) 후 테스트·저장
   - **OpenRouter**: Format `OpenRouter`, 모델 슬러그 및 API 키 입력(또는 `.env`에 `OPENROUTER_API_KEY` 설정) 후 테스트·저장
   - **Anthropic / OpenAI / OpenAI-compatible**: 동일하게 `+ Create` 또는 `.env`에서 설정 가능

---

## 오프라인 / 폐쇄망 배포

[scripts/offline-bundle.sh](scripts/offline-bundle.sh)를 사용해 필요한 두 Docker 이미지(`artex-lite:local`, `postgres:16-alpine`)를 SHA-256 체크섬과 함께 단일 압축 파일로 내보내고 불러올 수 있습니다.

### 1. 온라인 빌드 머신에서 번들 생성

```bash
scripts/offline-bundle.sh save --build
# 생성 파일:
#   dist/artex-lite-offline-bundle.tar.gz
#   dist/artex-lite-offline-bundle.tar.gz.sha256
```

원하는 출력 경로를 직접 지정할 수도 있습니다(예: `scripts/offline-bundle.sh save --build /path/to/artex-lite.tar.gz`).

### 2. 오프라인 호스트로 복사

저장소 파일(최소 `docker-compose.yml`, `.env.example`, `skills/`, `scripts/offline-bundle.sh`)과 `.tar.gz`, `.tar.gz.sha256` 파일을 오프라인 환경으로 복사합니다.

### 3. 오프라인 로드 및 기동

```bash
scripts/offline-bundle.sh load dist/artex-lite-offline-bundle.tar.gz
cp .env.example .env            # POSTGRES_PASSWORD 및 로컬 Ollama 설정 입력
docker compose up -d --no-build
```

**http://127.0.0.1:8787**로 접속합니다. GitHub 자동 업데이트 확인(`ARTEX_UPDATE_CHECK=0`), 외부 알림 채널, Asset Sync는 백엔드에서 영구 비활성화되어 있어 불필요한 외부 SaaS 호출이 발생하지 않습니다.

---

## 간소화된 메뉴 구조 (14개 메뉴)

| 그룹 | 메뉴 |
|---|---|
| **Core (4)** | `Dashboard`, `Chat` (`Task Guideline` 가이드 에이전트 기본 포함), `Tasks` (작업별 `Guardrail Audit`, `Report` 다운로드, `Trace` 바로가기 포함), `Findings` |
| **Configuration (5)** | `LLM`, `Agent`, `Skill`, `MCP`, `Tools` |
| **Observability (2)** | `Observability` (`Overview`, `LLM Analytics`, `Tools`, `MCP`, `Trace Explorer`, `Settings`), `System Logs` |
| **Safety & System (3)** | `Guardrail Policy`, `Guardrail Audit`, `System Settings` |

---

## 에이전트 하네스 및 가드레일 통제

ARTEX Lite는 프롬프트 지시와 독립적으로 Go 백엔드(`liteguard/` + `guard/`) 계층에서 실행 안전 경계를 강제합니다.

1. **불변 안전 기본값 (API/UI로 약화 불가)**
   - **허용 범위 외 대상 차단 (Fail-Closed)**: 네트워크에 접근하는 셸 명령, HTTP 도구, MCP 요청(베어 호스트명 파라미터 포함)은 반드시 작업의 `TaskScope` 또는 전역 허용 목록과 일치해야 합니다. 허용 범위가 비어 있으면 외부 대상은 기본 차단됩니다(`HARD_SCOPE_EMPTY`).
   - **파괴적 명령 및 비밀값 유출 차단**: 파일시스템 파괴(`rm -rf /` 및 우회 변형, `mkfs`, `dd of=/dev/...`, `find / -delete`, `shutil.rmtree`), 컨테이너 내부 비밀값 조회(`/app/keys/secret.key`, `/proc/*/environ`, `env`/`printenv`), 원격 스크립트 파이프(`curl|sh`, `wget|bash`), 프로세스/방화벽 일괄 종료(`kill -9 -1`, `iptables -F`), 보호 경로 `Write`/`Edit`(`/etc/`, `/app/keys/`, `/app/artex`, `/app/start.sh`)를 무조건 차단합니다.
   - **로컬 루프백 전용 접근**: 비루프백 `-addr`/`-proxy` 바인딩을 시작 시 거부하며(Docker 내부 바인딩은 `ARTEX_DOCKER_LOOPBACK_ONLY=1` 및 `127.0.0.1` 포트 발행 시에만 허용), 비루프백 HTTP `Host` 헤더는 `403`으로 거부합니다.
   - **오프라인 외부 모듈 차단**: Asset Sync(`/api/sync/scopesentry/*`), 외부 알림 전송/채널(`/api/notify/*`), GitHub 자동 업데이트 확인을 영구 차단합니다.
2. **운영자 정책 설정 (Safety & System → Guardrail Policy)**
   - **전역 Scope 허용 목록** (도메인, IP/CIDR, 포트)
   - **MCP 가드레일** (특정 MCP 서버 차단)
   - **Tools 가드레일** (특정 도구 차단)
3. **필수 감사 원장 (Safety & System → Guardrail Audit 및 작업 상세 탭)**
   - 도구/MCP 허용(`allow`)·차단(`block`) 및 수명주기 이벤트(`SKILL_LOAD`, `BUDGET_EXCEEDED`, `POLICY_UPDATED`)를 PostgreSQL `guardrail_audit`에 저장하며, 행 펼침 상세에서 마스킹된 명령어·일치한 차단 규칙·추출된 네트워크 대상·세션/인텐트 ID를 확인할 수 있습니다.

---

## 운영 및 백업

- 호스트 영속 마운트 경로:
  - `./data` — 작업 산출물, 트래픽 인덱스, 대화 기록
  - `./keys` — 자동 생성되는 `secret.key` (DB 암호화 비밀값용 AES-256-GCM 키)
  - `./skills` — 에이전트 스킬 (호스트 마운트; 수정 시 이미지 재빌드 불필요)
  - `pgdata` Docker 볼륨 — PostgreSQL 데이터베이스
- PostgreSQL 및 `./data` 백업:
  ```bash
  scripts/backup.sh --with-data
  ```
  암호화된 비밀값(외부 API 키, 테스트 계정 등)을 저장하는 경우 DB 덤프와 함께 `./keys`도 반드시 백업하세요.

---

## 소스에서 빌드 및 테스트

Go 1.26+ 및 Node.js 22+ (또는 Docker)가 필요합니다.

```bash
# 임베디드 단일 바이너리 빌드
cd web && npm ci && npm run build:static && cd ..
rm -rf server/webui/dist && cp -r web/out server/webui/dist
CGO_ENABLED=0 go build -tags embedui -o artex ./cmd/artex

# 핵심 Lite v2 백엔드 테스트 실행 (DB 테스트 시 ARTEX_TEST_PG_DSN 설정)
go test ./liteguard/... ./guard/... ./obstrace/... ./report/... ./cmd/artex/...
```

---

## 라이선스 및 면책 고지

**GNU Affero General Public License v3.0 (AGPL-3.0)** 라이선스를 따릅니다([LICENSE](LICENSE) 참고).
파생 저작물을 배포하거나 네트워크를 통해 서비스로 제공하는 경우 AGPL-3.0에 따라 소스를 공개해야 합니다.

**인가된 대상에만 사용하세요.** ARTEX Lite는 공격적 보안 점검 도구입니다. 본인이 소유하거나 서면으로 명시적 인가를 받은 시스템에 한해 허용된 범위와 관련 법령 내에서만 사용해야 하며, 모든 법적 책임은 운영자에게 있습니다.
