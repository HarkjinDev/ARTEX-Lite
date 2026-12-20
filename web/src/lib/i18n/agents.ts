import type { Locale } from "./types";

// Korean descriptions for the agents ARTEX Lite ships with. Descriptions are
// stored in the database in English, so they are localized at render time.
const AGENT_DESCRIPTION_KO: Record<string, string> = {
  auto: "플랫폼 운영 어시스턴트: 작업(생성·조회·일시정지·힌트)과 자산을 관리하고, Skill·사용자 정의 도구·MCP를 생성·수정합니다.",
  goals: "보안 점검 작업의 목표를 독립적으로 검증 가능한 세부 목표로 분해합니다.",
  mainagent: "사용자 대화 인터페이스: 작업 진행 상황을 관찰하고 사용자 지시를 힌트 또는 우선 인텐트로 전달합니다.",
  pentest: "단독 침투 테스트 Agent: 정찰 → 공격 표면 식별 → 심층 검증 → 마무리까지 전체 점검을 단독 수행합니다.",
  planner: "현재 탐색 현황과 목표를 평가하고, 미점검 영역이 있을 때만 새 탐색 인텐트를 생성합니다.",
  worker: "인텐트 1건을 수령해 실행하고, 발견한 사실과 취약점을 탐색 그래프에 기록한 뒤 종료합니다.",
  reporter: "취약점 상세 보고서 작성기: 취약점이 등록되면 자동 실행되어 증적과 실행 추적을 취합해 Markdown 보고서를 작성합니다.",
  retester: "취약점 상세에서 수동 실행되어 기존 증적을 바탕으로 독립적인 재검증 결과를 기록합니다.",
  task_guideline: "대화형 작업 설정 가이드: 몇 가지 조건만으로 Guardrail 허용 범위·설정·작업 입력값·점검 체크리스트를 안내합니다.",
};

// Seeded custom agents keep whatever description the user saved: only an empty
// description or the untouched English seed text is replaced.
const SEEDED_CUSTOM = new Set(["reporter", "retester", "task_guideline"]);
const SEEDED_ENGLISH_PREFIX: Record<string, string> = {
  reporter: "Detailed vulnerability report writing",
  retester: "Started manually from finding details",
  task_guideline: "Conversational Task setup advisor",
};

export function localizeAgentDescription(
  agent: { key: string; description?: string | null; builtin?: boolean } | null | undefined,
  locale: Locale,
): string {
  const original = agent?.description ?? "";
  if (!agent || locale !== "ko") return original;
  const ko = AGENT_DESCRIPTION_KO[agent.key];
  if (!ko) return original;
  if (SEEDED_CUSTOM.has(agent.key) && !agent.builtin) {
    const trimmed = original.trim();
    if (trimmed && !trimmed.startsWith(SEEDED_ENGLISH_PREFIX[agent.key])) return original;
  }
  return ko;
}
