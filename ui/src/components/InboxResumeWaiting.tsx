import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Clock } from "lucide-react";
import type { Issue } from "@paperclipai/shared";

import { issuesApi } from "@/api/issues";
import { RootTaskLink } from "@/components/RootTaskLink";
import { Button } from "@/components/ui/button";
import { useRootIssues } from "@/hooks/useRootIssues";
import { canCheckIssueMonitorNow, formatMonitorAbsolute } from "@/lib/issue-monitor";
import { createIssueDetailPath } from "@/lib/issueDetailBreadcrumb";
import { queryKeys } from "@/lib/queryKeys";
import { Link } from "@/lib/router";

const WAITING_STATUSES = "in_progress,in_review,blocked";
const REFRESH_MS = 30_000;

/**
 * Tasks that show "Resumes in …" on their own page: a check is scheduled and no
 * run is working on them. Earliest first.
 */
export function selectResumeWaitingIssues(issues: Issue[], userId: string | null): Issue[] {
  return issues
    .filter((issue) =>
      issue.monitorNextCheckAt != null
      && !issue.activeRun
      && (!issue.responsibleUserId || issue.responsibleUserId === userId))
    .sort((a, b) => new Date(a.monitorNextCheckAt!).getTime() - new Date(b.monitorNextCheckAt!).getTime());
}

export function InboxResumeWaiting({
  companyId,
  userId,
  issueLinkState,
}: {
  companyId: string;
  userId: string | null;
  issueLinkState?: unknown;
}) {
  const queryClient = useQueryClient();
  const { data, error } = useQuery({
    queryKey: [...queryKeys.issues.list(companyId), "resume-waiting"],
    queryFn: () => issuesApi.list(companyId, { status: WAITING_STATUSES, limit: 500 }),
    refetchInterval: REFRESH_MS,
  });
  const checkNow = useMutation({
    mutationFn: (issueId: string) => issuesApi.checkMonitorNow(issueId),
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.issues.list(companyId) }),
  });
  const waiting = selectResumeWaitingIssues(data ?? [], userId);
  const rootByIssueId = useRootIssues(companyId, waiting, data);

  if (error && !data) {
    return <p role="alert" className="text-sm text-destructive">Unable to load tasks waiting to resume.</p>;
  }
  if (waiting.length === 0) return null;

  return (
    <section aria-label="Waiting to resume" className="rounded-lg border border-border">
      <h2 className="flex items-center gap-2 border-b border-border px-3 py-2 text-sm font-medium">
        <Clock className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
        <span>Waiting to resume</span>
        <span className="text-muted-foreground">{waiting.length}</span>
      </h2>
      <ul className="divide-y divide-border">
        {waiting.map((issue) => {
          const rootTask = rootByIssueId.get(issue.id);
          return (
          <li key={issue.id} className="flex flex-col gap-2 px-3 py-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <Link to={createIssueDetailPath(issue.identifier ?? issue.id)} state={issueLinkState} className="flex min-w-0 gap-2 text-sm hover:underline">
                <span className="shrink-0 text-muted-foreground">{issue.identifier}</span>
                <span className="truncate" data-no-translate>{issue.title}</span>
              </Link>
              {rootTask ? <RootTaskLink root={rootTask} issueLinkState={issueLinkState} /> : null}
              <p className="flex gap-1 text-xs text-muted-foreground">
                <span>Next check</span>
                <span>{formatMonitorAbsolute(issue.monitorNextCheckAt!)}</span>
              </p>
              {issue.monitorNotes ? (
                <p className="line-clamp-2 text-xs text-muted-foreground" data-no-translate>{issue.monitorNotes}</p>
              ) : null}
              {checkNow.isError && checkNow.variables === issue.id ? (
                <p role="alert" className="text-xs text-destructive">{checkNow.error.message}</p>
              ) : null}
            </div>
            {canCheckIssueMonitorNow(issue) ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="shrink-0"
                disabled={checkNow.isPending}
                onClick={() => checkNow.mutate(issue.id)}
              >
                {checkNow.isPending && checkNow.variables === issue.id ? "Checking…" : "Check now"}
              </Button>
            ) : null}
          </li>
          );
        })}
      </ul>
    </section>
  );
}
