import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  WORK_TEAM_CATEGORIES,
  WORK_TEAM_CATEGORY_LABELS,
  WORK_TEAM_TEMPLATES,
  type WorkTeamCategory,
} from "@paperclipai/shared";
import { projectsApi } from "@/api/projects";
import { workTeamsApi } from "@/api/workTeams";
import { useCompany } from "@/context/CompanyContext";
import { companyAgentsQuery } from "@/lib/company-agents-query";
import { queryKeys } from "@/lib/queryKeys";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { createWorkAgent } from "./createWorkAgent";
import { WorkAgentDialog } from "./WorkAgentDialog";

const selectClass =
  "rounded-md border border-border bg-background px-3 py-2 text-sm disabled:opacity-50";

/**
 * Fork feature: work teams per project / work category.
 * Create a team manually or from a template (coding, blog publishing,
 * marketing). Template instantiation creates the member agents through the
 * same work-agent flow and adds them with role labels and stage order.
 */
export function WorkTeamsPanel() {
  const { selectedCompanyId: companyId } = useCompany();
  const cache = useQueryClient();
  const [name, setName] = useState("");
  const [category, setCategory] = useState<WorkTeamCategory>("coding");
  const [projectId, setProjectId] = useState("");
  const [templateKey, setTemplateKey] = useState(WORK_TEAM_TEMPLATES[0].key);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [agentDialogTeamId, setAgentDialogTeamId] = useState<string | null>(null);
  const [memberAgentId, setMemberAgentId] = useState<Record<string, string>>({});

  const teams = useQuery({
    queryKey: ["work-teams", companyId],
    queryFn: () => workTeamsApi.list(companyId!),
    enabled: Boolean(companyId),
  });
  const projects = useQuery({
    queryKey: ["work-agent", "projects", companyId],
    queryFn: () => projectsApi.list(companyId!),
    enabled: Boolean(companyId),
  });
  // Reuse the shared roster query (60s staleTime) so the Agents page does not refetch it.
  const agents = useQuery({
    ...companyAgentsQuery(companyId ?? ""),
    enabled: Boolean(companyId),
  });

  async function refresh() {
    await cache.invalidateQueries({ queryKey: ["work-teams", companyId] });
    if (companyId) {
      await cache.invalidateQueries({ queryKey: queryKeys.agents.list(companyId) });
    }
  }

  async function createTeam(fromTemplate: boolean) {
    if (!companyId || busy) return;
    const template = WORK_TEAM_TEMPLATES.find((item) => item.key === templateKey);
    const teamName = name.trim() || (fromTemplate ? template?.label : "");
    if (!teamName) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const team = await workTeamsApi.create(companyId, {
        name: teamName,
        category: fromTemplate && template ? template.category : category,
        projectId: projectId || null,
        description: fromTemplate ? (template?.description ?? null) : null,
        templateKey: fromTemplate ? templateKey : null,
      });
      if (fromTemplate && template) {
        for (const member of template.members) {
          const agent = await createWorkAgent({
            companyId,
            name: member.name,
            templateKey: member.templateKey,
            triggerKind: member.triggerKind,
            adapterType: member.adapterType,
            difficulty: member.difficulty,
            teamId: team.id,
            teamName: team.name,
            category: team.category,
            projectId: projectId || null,
          });
          await workTeamsApi.addMember(companyId, team.id, {
            agentId: agent.id,
            roleLabel: member.roleLabel,
            stageOrder: member.stageOrder,
          });
        }
        setNotice(`${team.name} 팀과 멤버 ${template.members.length}명을 만들었습니다.`);
      } else {
        setNotice(`${team.name} 팀을 만들었습니다.`);
      }
      setName("");
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function addExistingMember(teamId: string) {
    if (!companyId) return;
    const agentId = memberAgentId[teamId];
    if (!agentId) return;
    const agent = agents.data?.find((item) => item.id === agentId);
    setBusy(true);
    setError(null);
    try {
      await workTeamsApi.addMember(companyId, teamId, {
        agentId,
        roleLabel: agent?.title || agent?.name || "멤버",
        stageOrder: 0,
      });
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  if (!companyId) return null;

  return (
    <section className="space-y-3 rounded-lg border border-border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">업무 팀</h3>
        <span className="text-xs text-muted-foreground">
          프로젝트·업무 카테고리별로 에이전트 팀을 꾸립니다.
        </span>
      </div>

      <div className="flex flex-wrap items-end gap-2">
        <label className="space-y-1">
          <span className="block text-xs font-medium">팀 이름</span>
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="예: murim 코딩 팀" />
        </label>
        <label className="space-y-1">
          <span className="block text-xs font-medium">카테고리</span>
          <select
            className={selectClass}
            value={category}
            onChange={(e) => setCategory(e.target.value as WorkTeamCategory)}
          >
            {WORK_TEAM_CATEGORIES.map((item) => (
              <option key={item} value={item}>
                {WORK_TEAM_CATEGORY_LABELS[item]}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1">
          <span className="block text-xs font-medium">프로젝트</span>
          <select className={selectClass} value={projectId} onChange={(e) => setProjectId(e.target.value)}>
            <option value="">지정 안 함</option>
            {(projects.data ?? []).map((project) => (
              <option key={project.id} value={project.id}>
                {project.name}
              </option>
            ))}
          </select>
        </label>
        <Button type="button" variant="outline" disabled={busy || !name.trim()} onClick={() => void createTeam(false)}>
          빈 팀 만들기
        </Button>
        <label className="space-y-1">
          <span className="block text-xs font-medium">팀 템플릿</span>
          <select className={selectClass} value={templateKey} onChange={(e) => setTemplateKey(e.target.value)}>
            {WORK_TEAM_TEMPLATES.map((template) => (
              <option key={template.key} value={template.key}>
                {template.label}
              </option>
            ))}
          </select>
        </label>
        <Button type="button" disabled={busy} onClick={() => void createTeam(true)}>
          {busy ? "만드는 중…" : "템플릿으로 팀 꾸리기"}
        </Button>
      </div>

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {notice && <p className="text-sm text-muted-foreground">{notice}</p>}
      {teams.error && (
        <p role="alert" className="text-sm text-destructive">
          팀 목록을 불러오지 못했습니다. DB 마이그레이션(0570_work_teams)이 적용됐는지 확인하세요.
        </p>
      )}

      <div className="space-y-3">
        {(teams.data ?? []).map((team) => (
          <div key={team.id} className="rounded-md border border-border p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-medium">
                {team.name}
                <span className="ml-2 text-xs text-muted-foreground">
                  {WORK_TEAM_CATEGORY_LABELS[team.category as WorkTeamCategory] ?? team.category}
                  {team.projectId
                    ? ` · ${(projects.data ?? []).find((p) => p.id === team.projectId)?.name ?? "프로젝트"}`
                    : ""}
                </span>
              </p>
              <div className="flex items-center gap-2">
                <select
                  className={selectClass}
                  value={memberAgentId[team.id] ?? ""}
                  onChange={(e) =>
                    setMemberAgentId((prev) => ({ ...prev, [team.id]: e.target.value }))
                  }
                >
                  <option value="">기존 에이전트 추가</option>
                  {(agents.data ?? [])
                    .filter((agent) => !team.members.some((m) => m.agentId === agent.id))
                    .map((agent) => (
                      <option key={agent.id} value={agent.id}>
                        {agent.name}
                      </option>
                    ))}
                </select>
                <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => void addExistingMember(team.id)}>
                  추가
                </Button>
                <Button type="button" variant="outline" size="sm" onClick={() => setAgentDialogTeamId(team.id)}>
                  새 업무 에이전트
                </Button>
              </div>
            </div>
            {team.members.length === 0 ? (
              <p className="mt-2 text-xs text-muted-foreground">아직 멤버가 없습니다.</p>
            ) : (
              <ol className="mt-2 space-y-1 text-sm">
                {team.members.map((member) => (
                  <li key={member.id} className="flex items-center gap-2">
                    <span className="text-xs text-muted-foreground">{member.stageOrder}</span>
                    <span>{member.agentName ?? member.agentId}</span>
                    <span className="text-xs text-muted-foreground">{member.roleLabel}</span>
                    <button
                      type="button"
                      className="text-xs text-muted-foreground underline"
                      disabled={busy}
                      onClick={() => {
                        void workTeamsApi
                          .removeMember(companyId, team.id, member.id)
                          .then(refresh)
                          .catch((err) =>
                            setError(err instanceof Error ? err.message : String(err)),
                          );
                      }}
                    >
                      제거
                    </button>
                  </li>
                ))}
              </ol>
            )}
          </div>
        ))}
      </div>

      <WorkAgentDialog
        open={agentDialogTeamId !== null}
        initialTeamId={agentDialogTeamId ?? undefined}
        onClose={() => setAgentDialogTeamId(null)}
      />
    </section>
  );
}
