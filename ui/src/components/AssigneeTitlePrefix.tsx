import { useContext } from "react";
import { QueryClientContext, useQuery } from "@tanstack/react-query";
import type { Issue } from "@paperclipai/shared";
import { agentsApi } from "../api/agents";
import { buildCompanyUserLabelMap } from "../lib/company-members";
import { companyUserDirectoryQueryOptions } from "../lib/companyUserDirectoryQuery";
import { queryKeys } from "../lib/queryKeys";

type AssigneeTitlePrefixProps = {
  issue: Pick<Issue, "companyId" | "assigneeAgentId" | "assigneeUserId">;
};

/**
 * "[담당자]" shown in front of a task title. Display only: the stored title is
 * never changed, so the label follows reassignment.
 */
export function AssigneeTitlePrefix({ issue }: AssigneeTitlePrefixProps) {
  // Rows are also rendered without a query client (isolated previews, tests).
  const queryClient = useContext(QueryClientContext);
  if (!queryClient || (!issue.assigneeAgentId && !issue.assigneeUserId)) return null;
  return <AssigneeName issue={issue} />;
}

function AssigneeName({ issue }: AssigneeTitlePrefixProps) {
  const { companyId, assigneeAgentId, assigneeUserId } = issue;
  const { data: agentName } = useQuery({
    queryKey: queryKeys.agents.list(companyId),
    queryFn: () => agentsApi.list(companyId),
    enabled: Boolean(assigneeAgentId),
    staleTime: 30_000,
    select: (agents) => agents.find((agent) => agent.id === assigneeAgentId)?.name ?? null,
  });
  const { data: userName } = useQuery({
    ...companyUserDirectoryQueryOptions(companyId),
    enabled: !assigneeAgentId && Boolean(assigneeUserId),
    select: (directory) => buildCompanyUserLabelMap(directory.users).get(assigneeUserId ?? "") ?? null,
  });
  const name = assigneeAgentId ? agentName : userName;
  if (!name) return null;
  return (
    <span data-slot="assignee-title-prefix" data-no-translate className="mr-1 text-muted-foreground">
      [{name}]
    </span>
  );
}
