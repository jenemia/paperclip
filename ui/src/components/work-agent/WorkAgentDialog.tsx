import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  THINKING_DIFFICULTIES,
  THINKING_DIFFICULTY_HINTS,
  THINKING_DIFFICULTY_LABELS,
  WORK_AGENT_ROLE_TEMPLATES,
  WORK_AGENT_TRIGGER_KINDS,
  WORK_AGENT_TRIGGER_LABELS,
  buildWorkAgentInstructions,
  thinkingDifficultySupported,
  workAgentRoleTemplate,
  type ThinkingDifficulty,
  type WorkAgentTriggerKind,
} from "@paperclipai/shared";
import { adaptersApi } from "@/api/adapters";
import { agentsApi } from "@/api/agents";
import { projectsApi } from "@/api/projects";
import { workTeamsApi } from "@/api/workTeams";
import { useCompany } from "@/context/CompanyContext";
import { queryKeys } from "@/lib/queryKeys";
import { Button } from "../ui/button";
import { createWorkAgent } from "./createWorkAgent";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../ui/dialog";
import { Input } from "../ui/input";
import { Textarea } from "../ui/textarea";

const selectClass =
  "w-full rounded-md border border-border bg-background px-3 py-2 text-sm disabled:opacity-50";

/**
 * Fork feature: add a work agent in one form.
 * Trigger + task (role template) + harness/model + thinking difficulty,
 * plus optional team membership. Schedule/external-event triggers create a
 * real routine (with a schedule/webhook trigger) assigned to the new agent;
 * manual/pipeline-handoff triggers rely on assignment wake-ups and are
 * recorded in agent metadata.
 */
export function WorkAgentDialog({
  open,
  onClose,
  initialTeamId,
}: {
  open: boolean;
  onClose: () => void;
  initialTeamId?: string;
}) {
  const { selectedCompanyId: companyId } = useCompany();
  const cache = useQueryClient();

  const [name, setName] = useState("");
  const [templateKey, setTemplateKey] = useState("code");
  const template = workAgentRoleTemplate(templateKey);
  const [roleDescription, setRoleDescription] = useState(template.roleDescription);
  const [triggerKind, setTriggerKind] = useState<WorkAgentTriggerKind>("manual");
  const [cronExpression, setCronExpression] = useState("0 9 * * 1-5");
  const [adapterType, setAdapterType] = useState(template.suggestedAdapterType);
  const [model, setModel] = useState("");
  const [difficulty, setDifficulty] = useState<ThinkingDifficulty>(
    template.suggestedDifficulty,
  );
  const [teamId, setTeamId] = useState(initialTeamId ?? "");
  const [projectId, setProjectId] = useState("");
  const [stageOrder, setStageOrder] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (open) setTeamId(initialTeamId ?? "");
  }, [open, initialTeamId]);

  const adapters = useQuery({
    queryKey: ["work-agent", "adapters", companyId],
    queryFn: () => adaptersApi.list({ companyId: companyId! }),
    enabled: open && Boolean(companyId),
  });
  const models = useQuery({
    queryKey: ["work-agent", "models", companyId, adapterType],
    queryFn: () => agentsApi.adapterModels(companyId!, adapterType),
    enabled: open && Boolean(companyId) && Boolean(adapterType),
  });
  const teams = useQuery({
    queryKey: ["work-teams", companyId],
    queryFn: () => workTeamsApi.list(companyId!),
    enabled: open && Boolean(companyId),
  });
  const projects = useQuery({
    queryKey: ["work-agent", "projects", companyId],
    queryFn: () => projectsApi.list(companyId!),
    enabled: open && Boolean(companyId),
  });

  const difficultySupported = thinkingDifficultySupported(adapterType);
  const selectedTeam = teams.data?.find((team) => team.id === teamId);
  const instructionsPreview = useMemo(
    () =>
      buildWorkAgentInstructions({
        name: name.trim() || "(이름)",
        templateKey,
        roleDescription,
        triggerKind,
        teamName: selectedTeam?.name ?? null,
        category: selectedTeam?.category ?? null,
      }),
    [name, templateKey, roleDescription, triggerKind, selectedTeam],
  );

  function applyTemplate(key: string) {
    const next = workAgentRoleTemplate(key);
    setTemplateKey(key);
    setRoleDescription(next.roleDescription);
    setAdapterType(next.suggestedAdapterType);
    setDifficulty(next.suggestedDifficulty);
    setModel("");
  }

  async function submit() {
    if (!companyId || !name.trim() || saving) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const agent = await createWorkAgent({
        companyId,
        name: name.trim(),
        templateKey,
        roleDescription,
        triggerKind,
        adapterType,
        model: model || undefined,
        difficulty,
        teamId: teamId || null,
        teamName: selectedTeam?.name ?? null,
        category: selectedTeam?.category ?? null,
        projectId: projectId || selectedTeam?.projectId || null,
        cronExpression,
      });
      if (teamId) {
        await workTeamsApi.addMember(companyId, teamId, {
          agentId: agent.id,
          roleLabel: template.label,
          stageOrder,
        });
        void cache.invalidateQueries({ queryKey: ["work-teams", companyId] });
      }
      void cache.invalidateQueries({ queryKey: queryKeys.agents.list(companyId) });
      setNotice(
        triggerKind === "pipeline_handoff"
          ? `${agent.name} 에이전트를 추가했습니다. 앞 단계 담당이 티켓을 배정하면 깨어납니다.`
          : `${agent.name} 에이전트를 추가했습니다.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogTitle>업무 에이전트 추가</DialogTitle>
        <DialogDescription>
          트리거, 할 일, LLM 모델과 생각 난도를 정하면 에이전트가 추가됩니다.
        </DialogDescription>

        <div className="space-y-4">
          <label className="block space-y-1">
            <span className="text-sm font-medium">이름</span>
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="예: 리소스 담당" />
          </label>

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block space-y-1">
              <span className="text-sm font-medium">할 일 (역할 템플릿)</span>
              <select
                className={selectClass}
                value={templateKey}
                onChange={(e) => applyTemplate(e.target.value)}
              >
                {WORK_AGENT_ROLE_TEMPLATES.map((item) => (
                  <option key={item.key} value={item.key}>
                    {item.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-sm font-medium">트리거</span>
              <select
                className={selectClass}
                value={triggerKind}
                onChange={(e) => setTriggerKind(e.target.value as WorkAgentTriggerKind)}
              >
                {WORK_AGENT_TRIGGER_KINDS.map((kind) => (
                  <option key={kind} value={kind}>
                    {WORK_AGENT_TRIGGER_LABELS[kind]}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {triggerKind === "schedule" && (
            <label className="block space-y-1">
              <span className="text-sm font-medium">cron 표현식</span>
              <Input value={cronExpression} onChange={(e) => setCronExpression(e.target.value)} />
              <span className="text-xs text-muted-foreground">
                루틴이 생성되어 이 에이전트에게 배정됩니다.
              </span>
            </label>
          )}
          {triggerKind === "external_event" && (
            <p className="text-xs text-muted-foreground">
              웹훅 루틴이 생성됩니다. 외부 시스템이 웹훅을 호출하면 이 에이전트가 깨어납니다.
            </p>
          )}

          <label className="block space-y-1">
            <span className="text-sm font-medium">역할 설명</span>
            <Textarea
              value={roleDescription}
              onChange={(e) => setRoleDescription(e.target.value)}
              rows={4}
            />
          </label>

          <div className="grid gap-4 sm:grid-cols-3">
            <label className="block space-y-1">
              <span className="text-sm font-medium">LLM 하니스 (CLI)</span>
              <select
                className={selectClass}
                value={adapterType}
                onChange={(e) => {
                  setAdapterType(e.target.value);
                  setModel("");
                }}
              >
                {(adapters.data ?? []).filter((a) => !a.disabled).map((adapter) => (
                  <option key={adapter.type} value={adapter.type}>
                    {adapter.label}
                  </option>
                ))}
                {!(adapters.data ?? []).some((a) => a.type === adapterType) && (
                  <option value={adapterType}>{adapterType}</option>
                )}
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-sm font-medium">모델</span>
              <select
                className={selectClass}
                value={model}
                onChange={(e) => setModel(e.target.value)}
              >
                <option value="">기본값</option>
                {(models.data ?? []).map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.label || item.id}
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-sm font-medium">생각 난도</span>
              <select
                className={selectClass}
                value={difficulty}
                disabled={!difficultySupported}
                onChange={(e) => setDifficulty(e.target.value as ThinkingDifficulty)}
              >
                {THINKING_DIFFICULTIES.map((level) => (
                  <option key={level} value={level}>
                    {THINKING_DIFFICULTY_LABELS[level]}
                  </option>
                ))}
              </select>
              <span className="text-xs text-muted-foreground">
                {difficultySupported
                  ? THINKING_DIFFICULTY_HINTS[difficulty]
                  : "이 하니스는 난도 설정을 지원하지 않습니다."}
              </span>
            </label>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <label className="block space-y-1">
              <span className="text-sm font-medium">소속 팀</span>
              <select className={selectClass} value={teamId} onChange={(e) => setTeamId(e.target.value)}>
                <option value="">팀 없음</option>
                {(teams.data ?? []).map((team) => (
                  <option key={team.id} value={team.id}>
                    {team.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-sm font-medium">프로젝트</span>
              <select className={selectClass} value={projectId} onChange={(e) => setProjectId(e.target.value)}>
                <option value="">지정 안 함</option>
                {(projects.data ?? []).map((project) => (
                  <option key={project.id} value={project.id}>
                    {project.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-sm font-medium">팀 내 단계 순서</span>
              <Input
                type="number"
                min={0}
                value={stageOrder}
                onChange={(e) => setStageOrder(Number(e.target.value) || 0)}
              />
            </label>
          </div>

          <details>
            <summary className="cursor-pointer text-sm font-medium">지시문(AGENTS.md) 미리보기</summary>
            <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap rounded-md border border-border bg-muted p-3 font-mono text-xs">
              {instructionsPreview}
            </pre>
          </details>

          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          {notice && <p className="text-sm text-muted-foreground">{notice}</p>}

          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              닫기
            </Button>
            <Button type="button" disabled={!name.trim() || saving} onClick={() => void submit()}>
              {saving ? "추가 중…" : "에이전트 추가"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
