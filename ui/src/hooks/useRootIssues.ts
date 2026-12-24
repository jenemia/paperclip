import { useMemo } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";

import { issuesApi } from "../api/issues";
import { queryKeys } from "../lib/queryKeys";
import { resolveRootIssues, type RootIssue, type RootIssueSource } from "../lib/root-issues";

const NO_ROOTS: ReadonlyMap<string, RootIssue> = new Map();

/** The top task of every listed sub-task. `known` skips reads for tasks already on screen. */
export function useRootIssues(
  companyId: string | null | undefined,
  issues: readonly RootIssueSource[],
  known: readonly RootIssue[] = [],
): ReadonlyMap<string, RootIssue> {
  const sources = useMemo(() => {
    const byId = new Map(issues.filter((issue) => issue.parentId).map((issue) => [issue.id, issue.parentId]));
    return [...byId].sort(([a], [b]) => a.localeCompare(b)).map(([id, parentId]) => ({ id, parentId }));
  }, [issues]);
  const { data } = useQuery({
    queryKey: [...queryKeys.issues.list(companyId!), "root-tasks", sources],
    queryFn: ({ signal }) => resolveRootIssues(sources, known, (ids) => issuesApi.listCompact(companyId!, {
      ids, projection: "index", limit: ids.length, includeRoutineExecutions: true,
    }, { signal })),
    enabled: Boolean(companyId) && sources.length > 0,
    placeholderData: keepPreviousData,
  });
  return data ?? NO_ROOTS;
}
