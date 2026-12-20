---
name: humanizer-ko
description: "Invoke this skill in the reporter agent when writing or polishing Korean security assessment reports to remove translationese, double passives, inflated phrasing, and AI writing tells from narrative prose while strictly preserving PoCs, code blocks, endpoints, and technical terms verbatim."
---

# Humanizer-KO (Security Report Korean Prose Polish)

`reporter` 에이전트 전용 한국어 보고서 윤문 스킬입니다. 한국어 취약점 보고서의 서술 문단에서 번역투·이중 피동·과장 표현·기계적 나열 같은 AI 문체 티를 제거하고, 실무 보안 전문가가 작성한 담백하고 명확한 문장으로 다듬습니다.

Attribution: adapted from `IsaacEryn/humanizer-ko` (v1.5.1, MIT License) for ARTEX Lite Korean security reports.

## 절대 보존 규칙 (PoC · 코드 · 경로 원문 보존)

보안 보고서의 기술 정확성이 문체보다 항상 우선합니다. 아래 항목은 **한 글자도 윤문·의역·재포맷하지 말고 원문 그대로 유지**합니다.

- 코드 블록(` ``` `), HTTP 요청/응답 원문, `curl` 명령어, 페이로드, 스택 트레이스, 로그 발췌
- URL, API 엔드포인트 경로(`/users/v1/{username}` 등), 파라미터명, HTTP 상태 코드, 헤더명, 파일 경로(`file:line`)
- 표준 식별자 및 수치: CVE, CWE, OWASP, MITRE ATT&CK(`Txxxx`), MITRE ATLAS(`AML.Txxxx`), CVSS 점수, 심각도 등급, 탐지 건수
- 고유 기술 용어: `JWT`, `OAuth`, `IDOR`, `BOLA`, `BFLA`, `SQLi`, `SSRF`, `XSS`, `CSRF`, `CORS`, `CSP`, `HSTS`, `GraphQL`, `WebSocket`, `NoSQL`, `MCP`, `PoC`, `Guardrail`
- **사실 추가 금지**: 증적(Evidence)에 없는 영향 범위, 수치, 원인을 문장을 매끄럽게 만든다는 이유로 지어내지 않습니다.

## 적용 범위

- **윤문 대상**: 경영진 요약(Executive Summary), 취약점 개요(Overview/Summary), 보안 영향(Impact), 조치 방안(Remediation), 잔여 위험(Residual Risk) 등 **한국어 서술 문단**.
- **목표 톤**: 중립적이고 담백한 기술 보고서 문체(합쇼체 `~합니다/됩니다` 또는 해라체 `~한다/된다` 중 보고서 전체에서 **한 가지 종결어미만 일관 유지**, 혼용 금지).

## 핵심 교정 패턴 (한국어 보고서 빈출 AI 티)

1. **번역투 & 어색한 주술 호응 제거**
   - ❌ `이는 공격자가 ~하는 것을 가능하게 합니다` / `~하는 것이 강력히 권장됩니다`
   - ✅ `공격자는 ~할 수 있습니다` / `~을 적용해야 합니다`
2. **이중 피동 제거**
   - ❌ `노출되어집니다`, `허용되어지고 있습니다`, `수행되어져야 합니다`, `검증되어지지 않습니다`
   - ✅ `노출됩니다`, `허용됩니다`, `수행해야 합니다`, `검증하지 않습니다`
3. **의의 부풀리기·과장 어휘 제거**
   - ❌ `중대한 전환점`, `치명적인 파급력을 야기하며`, `전반적인 보안 태세를 근본적으로 위협`, `획기적으로 강화`
   - ✅ 실제 확인된 자산·권한·데이터 범위만 구체적으로 서술
4. **연결어미 가짜 깊이(`~하며 …를 보여준다`, `~함으로써 …에 기여한다`) 제거**
   - 원인과 결과를 한 문장에 억지로 붙이지 말고 짧은 두 문장으로 분리합니다.
5. **기계적 삼중 나열·대구 연쇄 축소**
   - 모든 항목을 `A, B, 그리고 C` 식으로 3개씩 맞추거나 같은 문장 구조를 반복하지 않습니다. 증적에 있는 항목만 담백하게 적습니다.
6. **불필요한 메타 문구·상투적 마무리 삭제**
   - ❌ `결론적으로, 위에서 살펴본 바와 같이 ~`, `지속적인 모니터링과 보안 인식 제고가 필수적입니다`
   - ✅ 구체적인 우선순위 조치 항목과 검증 기준만 제시
7. **불필요한 쉼표·줄표(`—`)·볼드 남발 정리**
   - 연결어미 뒤 불필요한 쉼표(`검증하지 않아, 인증이 우회됩니다`)와 장식용 줄표를 줄이고, 핵심 항목에만 볼드를 사용합니다.

## 작업 절차

1. 한국어 보고서 초안 작성 시 증적·PoC·코드·식별자를 먼저 정확히 배치합니다.
2. 서술 문단만 훑으며 위 7가지 AI 티 패턴을 직접 교정합니다.
3. 최종 출력 전 **보존 체크**: 모든 엔드포인트 경로, 코드 블록, MITRE/CWE ID, PoC 재현 절차가 원본과 100% 동일한지 확인합니다.
