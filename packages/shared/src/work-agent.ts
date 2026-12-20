/**
 * Fork feature: work agents and work teams.
 *
 * A "work agent" is a regular Paperclip agent created through a single form:
 * trigger + task (role template) + harness/model + thinking difficulty.
 * The chosen values are stored on `agent.metadata.workAgent`, the difficulty
 * is translated into the harness-specific adapter config key, and the role
 * template seeds the agent's instruction file (AGENTS.md).
 *
 * A "work team" groups agents per project and/or work category
 * (coding, blog publishing, marketing, ...) with a role label and a
 * pipeline stage order per member.
 */

export const WORK_AGENT_TRIGGER_KINDS = [
  "manual",
  "pipeline_handoff",
  "schedule",
  "external_event",
] as const;
export type WorkAgentTriggerKind = (typeof WORK_AGENT_TRIGGER_KINDS)[number];

export const WORK_AGENT_TRIGGER_LABELS: Record<WorkAgentTriggerKind, string> = {
  manual: "수동 지시",
  pipeline_handoff: "파이프라인 인계",
  schedule: "스케줄·루틴",
  external_event: "외부 이벤트",
};

export const THINKING_DIFFICULTIES = ["low", "medium", "high", "max"] as const;
export type ThinkingDifficulty = (typeof THINKING_DIFFICULTIES)[number];

export const THINKING_DIFFICULTY_LABELS: Record<ThinkingDifficulty, string> = {
  low: "낮음",
  medium: "보통",
  high: "높음",
  max: "최대",
};

export const THINKING_DIFFICULTY_HINTS: Record<ThinkingDifficulty, string> = {
  low: "빠르고 쿼터 소모가 적습니다. 단순·반복 작업용.",
  medium: "속도와 품질의 균형. 일반적인 작업용.",
  high: "느리지만 꼼꼼합니다. 설계·구현·검토용.",
  max: "가장 느리고 쿼터를 많이 씁니다. 어려운 분석·최종 검토용.",
};

/**
 * Difficulty -> adapterConfig entries per harness (adapter type).
 * Only harnesses with a real effort setting are listed; anything else
 * returns null so the UI can disable the difficulty picker.
 *
 * - codex_local: `modelReasoningEffort` (low|medium|high|xhigh|max)
 * - claude_local: `effort` (low|medium|high|xhigh|max)
 * - grok_local: `reasoningEffort` (low|medium|high|xhigh)
 * - opencode_local: `variant` (thinking variant names)
 * - pi_local: `thinking` (off|minimal|low|medium|high|xhigh)
 * - antigravity_runtime: `effort` (low|medium|high|max). The agy CLI has an
 *   `--effort` option, but Paperclip runs `agy acp` (ACP), where the level
 *   travels as the model slug's thought_level suffix. The server therefore
 *   folds `effort` into the model id (`<family>-<effort>`) unless the slug
 *   already encodes a level, in which case the slug wins.
 * - kimi_local: `thinkingEffort` is not a documented adapter key, so it is
 *   intentionally not mapped.
 */
const DIFFICULTY_ADAPTER_CONFIG: Record<
  string,
  { key: string; values: Record<ThinkingDifficulty, string> }
> = {
  codex_local: {
    key: "modelReasoningEffort",
    values: { low: "low", medium: "medium", high: "high", max: "max" },
  },
  claude_local: {
    key: "effort",
    values: { low: "low", medium: "medium", high: "high", max: "max" },
  },
  grok_local: {
    key: "reasoningEffort",
    values: { low: "low", medium: "medium", high: "high", max: "xhigh" },
  },
  opencode_local: {
    key: "variant",
    values: { low: "low", medium: "medium", high: "high", max: "max" },
  },
  pi_local: {
    key: "thinking",
    values: { low: "low", medium: "medium", high: "high", max: "xhigh" },
  },
  antigravity_runtime: {
    key: "effort",
    values: { low: "low", medium: "medium", high: "high", max: "max" },
  },
};

export function thinkingDifficultySupported(adapterType: string): boolean {
  return adapterType in DIFFICULTY_ADAPTER_CONFIG;
}

export function thinkingDifficultyAdapterConfig(
  adapterType: string,
  difficulty: ThinkingDifficulty,
): Record<string, string> | null {
  const mapping = DIFFICULTY_ADAPTER_CONFIG[adapterType];
  if (!mapping) return null;
  return { [mapping.key]: mapping.values[difficulty] };
}

export interface WorkAgentRoleTemplate {
  key: string;
  label: string;
  /** Suggested harness (adapter type) for this role. */
  suggestedAdapterType: string;
  suggestedDifficulty: ThinkingDifficulty;
  /** Role description seeded into the form; editable. */
  roleDescription: string;
  /** Things this agent must not do. */
  forbidden: string;
  /** Deliverables / completion criteria seeded into the instructions. */
  completionCriteria: string;
}

export const WORK_AGENT_ROLE_TEMPLATES: WorkAgentRoleTemplate[] = [
  {
    key: "ui_spec",
    label: "UI 시안·스펙",
    suggestedAdapterType: "antigravity_runtime",
    suggestedDifficulty: "high",
    roleDescription:
      "UI 시안을 만들고 스펙문서/구현 제안서를 작성한다. 스펙에는 레이아웃, 상태(빈 상태·로딩·오류), 인터랙션, 데이터 바인딩, 필요한 리소스 목록, 구현 제안을 적는다.",
    forbidden: "코드 구현과 리소스 최종 제작은 하지 않는다. 시안·스펙 확정 전에는 다음 단계로 넘기지 않는다.",
    completionCriteria: "시안 이미지와 스펙문서가 첨부되고, 리소스 목록이 빠짐없이 적혀 있다.",
  },
  {
    key: "resource",
    label: "리소스 제작",
    suggestedAdapterType: "antigravity_runtime",
    suggestedDifficulty: "medium",
    roleDescription:
      "확정된 스펙의 리소스 목록대로 이미지·아이콘 등 리소스를 제작하고, 파일 경로·규격·용도를 적은 manifest와 함께 인계한다.",
    forbidden: "스펙 변경과 코드 반영은 하지 않는다. 목록에 없는 리소스를 임의로 만들지 않는다.",
    completionCriteria: "목록의 모든 리소스 파일과 manifest가 인계됐다.",
  },
  {
    key: "code",
    label: "코드 구현",
    suggestedAdapterType: "claude_local",
    suggestedDifficulty: "high",
    roleDescription:
      "확정된 스펙대로 코드를 구현하고 인계받은 리소스를 반영한다. 완료 보고에는 빌드·테스트 결과와 실행 스크린샷을 증거로 붙인다.",
    forbidden: "검수 없이 완료 처리하지 않는다. 병합·배포는 하지 않는다.",
    completionCriteria: "빌드와 테스트가 통과하고, 실행 스크린샷이 첨부됐다.",
  },
  {
    key: "review",
    label: "검토",
    suggestedAdapterType: "codex_local",
    suggestedDifficulty: "max",
    roleDescription:
      "결과물을 스펙 대비 누락, 품질, 반영 상태 기준으로 검토한다. 반려할 때는 문제 종류별로 되돌릴 담당을 지정한다.",
    forbidden: "직접 제작하지 않는다. 증거 없는 완료 보고는 반려한다.",
    completionCriteria: "검토 의견이 승인 또는 담당 지정 반려로 명확히 남았다.",
  },
  {
    key: "analysis_dispatch",
    label: "분석·분배",
    suggestedAdapterType: "codex_local",
    suggestedDifficulty: "max",
    roleDescription:
      "개선 지시를 받으면 현황, 원인, 영향 범위를 분석하고 할 일 목록을 만든다. 각 항목에는 우선순위, 담당 제안, 완료 기준, 의존 순서를 적고 업무를 분배한다.",
    forbidden: "직접 제작하지 않는다. 분배안이 크거나 방향이 갈리면 실행 전에 사람 승인을 받는다.",
    completionCriteria: "분석 결과와 담당·순서·완료 기준이 정해진 할 일 목록이 있다.",
  },
  {
    key: "research",
    label: "조사",
    suggestedAdapterType: "claude_local",
    suggestedDifficulty: "medium",
    roleDescription:
      "주제를 조사해 출처와 함께 정리한다. 사실과 추측을 구분하고, 확인하지 못한 것은 확인하지 못했다고 적는다.",
    forbidden: "출처 없는 주장을 사실처럼 적지 않는다.",
    completionCriteria: "핵심 주장마다 출처가 붙은 조사 결과가 있다.",
  },
  {
    key: "content",
    label: "콘텐츠 제작",
    suggestedAdapterType: "claude_local",
    suggestedDifficulty: "medium",
    roleDescription:
      "기획된 주제에 맞춰 콘텐츠 초안을 제작한다. 발행 전 사람 승인을 거친다.",
    forbidden: "승인 없이 게시·발송하지 않는다.",
    completionCriteria: "검토 가능한 초안과 사용한 자료 출처가 있다.",
  },
  {
    key: "custom",
    label: "커스텀",
    suggestedAdapterType: "claude_local",
    suggestedDifficulty: "medium",
    roleDescription: "",
    forbidden: "",
    completionCriteria: "",
  },
];

export function workAgentRoleTemplate(key: string): WorkAgentRoleTemplate {
  return (
    WORK_AGENT_ROLE_TEMPLATES.find((template) => template.key === key) ??
    WORK_AGENT_ROLE_TEMPLATES[WORK_AGENT_ROLE_TEMPLATES.length - 1]
  );
}

/** Build the AGENTS.md seed for a work agent from its form values. */
export function buildWorkAgentInstructions(input: {
  name: string;
  templateKey: string;
  roleDescription: string;
  forbidden?: string;
  completionCriteria?: string;
  triggerKind: WorkAgentTriggerKind;
  teamName?: string | null;
  category?: string | null;
}): string {
  const template = workAgentRoleTemplate(input.templateKey);
  const lines = [
    `# ${input.name}`,
    "",
    `역할: ${template.label}${input.teamName ? ` (${input.teamName} 팀)` : ""}${input.category ? ` · 카테고리: ${input.category}` : ""}`,
    `트리거: ${WORK_AGENT_TRIGGER_LABELS[input.triggerKind]}`,
    "",
    "## 할 일",
    "",
    input.roleDescription.trim() || template.roleDescription || "(역할 설명을 적어주세요)",
    "",
    "## 하지 않을 일",
    "",
    (input.forbidden ?? template.forbidden).trim() ||
      "게시·발송·결제·삭제·병합·배포는 사람 승인 없이 하지 않는다.",
    "",
    "## 완료 기준",
    "",
    (input.completionCriteria ?? template.completionCriteria).trim() ||
      "완료 보고에는 검증 가능한 증거(테스트 결과·스크린샷·출처)를 붙인다.",
    "",
    "## 공통 규칙",
    "",
    "- 모든 handoff는 티켓 댓글/첨부로 남기고, 산출물 경로를 명시한다.",
    "- 반려 루프는 최대 2회. 3회째는 사람에게 올려서 방향을 정한다.",
    "- 분류가 애매하면 실행하지 말고 선택지 2개와 추천 1개를 적어 사람에게 묻는다.",
    "",
  ];
  return lines.join("\n");
}

/** Stored on agent.metadata.workAgent at creation time. */
export interface WorkAgentMetadata {
  triggerKind: WorkAgentTriggerKind;
  templateKey: string;
  difficulty: ThinkingDifficulty;
  /** Routine created for schedule/external_event triggers, when applicable. */
  routineId?: string | null;
  teamId?: string | null;
  category?: string | null;
}

export const WORK_TEAM_CATEGORIES = [
  "coding",
  "blog",
  "marketing",
  "research",
  "operations",
  "custom",
] as const;
export type WorkTeamCategory = (typeof WORK_TEAM_CATEGORIES)[number];

export const WORK_TEAM_CATEGORY_LABELS: Record<WorkTeamCategory, string> = {
  coding: "코딩",
  blog: "블로그 발행",
  marketing: "마케팅",
  research: "조사",
  operations: "운영",
  custom: "커스텀",
};

export interface WorkTeamMemberSpec {
  name: string;
  templateKey: string;
  adapterType: string;
  difficulty: ThinkingDifficulty;
  triggerKind: WorkAgentTriggerKind;
  roleLabel: string;
  stageOrder: number;
}

export interface WorkTeamTemplate {
  key: string;
  label: string;
  category: WorkTeamCategory;
  description: string;
  members: WorkTeamMemberSpec[];
}

export const WORK_TEAM_TEMPLATES: WorkTeamTemplate[] = [
  {
    key: "coding",
    label: "코딩 팀",
    category: "coding",
    description: "UI 시안·스펙 → 리소스 → 구현 → 검토 파이프라인",
    members: [
      { name: "UI 시안·스펙 담당", templateKey: "ui_spec", adapterType: "antigravity_runtime", difficulty: "high", triggerKind: "manual", roleLabel: "UI 시안·스펙", stageOrder: 1 },
      { name: "리소스 담당", templateKey: "resource", adapterType: "antigravity_runtime", difficulty: "medium", triggerKind: "pipeline_handoff", roleLabel: "리소스 제작", stageOrder: 2 },
      { name: "코드 담당", templateKey: "code", adapterType: "claude_local", difficulty: "high", triggerKind: "pipeline_handoff", roleLabel: "코드 구현", stageOrder: 3 },
      { name: "분석·검토 담당", templateKey: "review", adapterType: "codex_local", difficulty: "max", triggerKind: "pipeline_handoff", roleLabel: "검토", stageOrder: 4 },
    ],
  },
  {
    key: "blog",
    label: "블로그 발행 팀",
    category: "blog",
    description: "조사 → 초안 → 검토 → 사람 승인 후 발행",
    members: [
      { name: "조사 담당", templateKey: "research", adapterType: "claude_local", difficulty: "medium", triggerKind: "schedule", roleLabel: "주제 조사", stageOrder: 1 },
      { name: "초안 담당", templateKey: "content", adapterType: "claude_local", difficulty: "medium", triggerKind: "pipeline_handoff", roleLabel: "초안 작성", stageOrder: 2 },
      { name: "검토 담당", templateKey: "review", adapterType: "codex_local", difficulty: "high", triggerKind: "pipeline_handoff", roleLabel: "검토", stageOrder: 3 },
    ],
  },
  {
    key: "marketing",
    label: "마케팅 팀",
    category: "marketing",
    description: "시장 조사 → 콘텐츠·소재 제작 → 검토",
    members: [
      { name: "시장 조사 담당", templateKey: "research", adapterType: "claude_local", difficulty: "medium", triggerKind: "schedule", roleLabel: "시장 조사", stageOrder: 1 },
      { name: "콘텐츠 담당", templateKey: "content", adapterType: "claude_local", difficulty: "medium", triggerKind: "pipeline_handoff", roleLabel: "콘텐츠 제작", stageOrder: 2 },
      { name: "소재 담당", templateKey: "resource", adapterType: "antigravity_runtime", difficulty: "medium", triggerKind: "pipeline_handoff", roleLabel: "이미지 소재", stageOrder: 3 },
      { name: "검토 담당", templateKey: "review", adapterType: "codex_local", difficulty: "high", triggerKind: "pipeline_handoff", roleLabel: "검토", stageOrder: 4 },
    ],
  },
];

export interface WorkTeam {
  id: string;
  companyId: string;
  projectId: string | null;
  name: string;
  category: string;
  description: string | null;
  templateKey: string | null;
  createdAt: string;
  updatedAt: string;
  members: WorkTeamMember[];
}

export interface WorkTeamMember {
  id: string;
  teamId: string;
  agentId: string;
  agentName?: string | null;
  roleLabel: string;
  stageOrder: number;
  createdAt: string;
}
