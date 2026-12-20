import type {
  AddWorkTeamMember,
  CreateWorkTeam,
  UpdateWorkTeam,
  UpdateWorkTeamMember,
  WorkTeam,
} from "@paperclipai/shared";
import { api } from "./client";

/** Fork feature: work teams (per project / work category). */
export const workTeamsApi = {
  list: (companyId: string, filters?: { projectId?: string; category?: string }) => {
    const params = new URLSearchParams();
    if (filters?.projectId) params.set("projectId", filters.projectId);
    if (filters?.category) params.set("category", filters.category);
    const query = params.toString();
    return api.get<WorkTeam[]>(
      `/companies/${encodeURIComponent(companyId)}/work-teams${query ? `?${query}` : ""}`,
    );
  },
  create: (companyId: string, data: CreateWorkTeam) =>
    api.post<WorkTeam>(`/companies/${encodeURIComponent(companyId)}/work-teams`, data),
  update: (companyId: string, teamId: string, data: UpdateWorkTeam) =>
    api.patch<WorkTeam>(
      `/companies/${encodeURIComponent(companyId)}/work-teams/${encodeURIComponent(teamId)}`,
      data,
    ),
  remove: (companyId: string, teamId: string) =>
    api.delete<void>(
      `/companies/${encodeURIComponent(companyId)}/work-teams/${encodeURIComponent(teamId)}`,
    ),
  addMember: (companyId: string, teamId: string, data: AddWorkTeamMember) =>
    api.post<WorkTeam>(
      `/companies/${encodeURIComponent(companyId)}/work-teams/${encodeURIComponent(teamId)}/members`,
      data,
    ),
  updateMember: (
    companyId: string,
    teamId: string,
    memberId: string,
    data: UpdateWorkTeamMember,
  ) =>
    api.patch<WorkTeam>(
      `/companies/${encodeURIComponent(companyId)}/work-teams/${encodeURIComponent(teamId)}/members/${encodeURIComponent(memberId)}`,
      data,
    ),
  removeMember: (companyId: string, teamId: string, memberId: string) =>
    api.delete<WorkTeam>(
      `/companies/${encodeURIComponent(companyId)}/work-teams/${encodeURIComponent(teamId)}/members/${encodeURIComponent(memberId)}`,
    ),
};
