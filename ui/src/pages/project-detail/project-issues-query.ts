import { issuesApi } from "../../api/issues";
import type { ProjectWorkspaceLinkedIssue } from "../../lib/project-workspaces-tab";
import { PERSONAL_ARCHIVE_QUERY_KEY } from "../../lib/inboxArchiveCache";
import { queryKeys } from "../../lib/queryKeys";

export const PROJECT_ISSUES_STALE_TIME_MS = 30_000;

/** Rows carry whether their whole tree is finished and archived by the viewer. */
export const PROJECT_ISSUES_ROW_FILTERS = { includeSubtreeSummary: true } as const;

export function projectIssuesQueryOptions(
  companyId: string | null | undefined,
  projectId: string | null | undefined,
  includeAgentCreatedTasks: boolean,
) {
  return {
    queryKey: [...queryKeys.issues.listByProject(companyId ?? "__none__", projectId ?? "__none__"), includeAgentCreatedTasks, PERSONAL_ARCHIVE_QUERY_KEY] as const,
    queryFn: ({ signal }: { signal?: AbortSignal }) =>
      issuesApi.listAll(companyId!, { projectId: projectId!, includeRoutineExecutions: true, includeAgentCreatedTasks, ...PROJECT_ISSUES_ROW_FILTERS }, { signal }),
    staleTime: PROJECT_ISSUES_STALE_TIME_MS,
    refetchOnWindowFocus: false as const,
  };
}

export function projectWorkspaceIssuesQueryOptions(
  companyId: string | null | undefined,
  projectId: string | null | undefined,
) {
  return {
    queryKey: [...queryKeys.issues.listByProject(companyId ?? "__none__", projectId ?? "__none__"), true, "index"] as const,
    queryFn: ({ signal }: { signal?: AbortSignal }): Promise<readonly ProjectWorkspaceLinkedIssue[]> =>
      issuesApi.listAll(companyId!, { projectId: projectId!, includeRoutineExecutions: true, includeAgentCreatedTasks: true, projection: "index" }, { signal }),
    staleTime: PROJECT_ISSUES_STALE_TIME_MS,
    refetchOnWindowFocus: false as const,
  };
}
