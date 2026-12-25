import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CirclePause } from "lucide-react";
import type { ProviderLimitPausedTask } from "@paperclipai/shared";

import { attentionApi } from "@/api/attention";
import { ApiError } from "@/api/client";
import { issuesApi } from "@/api/issues";
import { Button } from "@/components/ui/button";
import { taskRetryNotStartedReason } from "@/hooks/useTaskRetry";
import { formatMonitorAbsolute } from "@/lib/issue-monitor";
import { createIssueDetailPath } from "@/lib/issueDetailBreadcrumb";
import { queryKeys } from "@/lib/queryKeys";
import { Link } from "@/lib/router";
import { createUuid } from "@/lib/uuid";

const REFRESH_MS = 30_000;

/** My tasks that stopped on the model provider's usage limit, with one button that resumes them all. */
export function InboxLimitPaused({ companyId, issueLinkState }: { companyId: string; issueLinkState?: unknown }) {
  const queryClient = useQueryClient();
  const queryKey = queryKeys.attentionProviderLimitTasks(companyId);
  const { data, error } = useQuery({
    queryKey,
    queryFn: () => attentionApi.providerLimitTasks(companyId),
    refetchInterval: REFRESH_MS,
  });
  // A lost response resends the same request, so one attempt is never resumed twice.
  const requestKeys = useRef(new Map<string, string>());
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [failures, setFailures] = useState<ReadonlyMap<string, string>>(new Map());

  const resume = useMutation({
    mutationFn: async (tasks: readonly ProviderLimitPausedTask[]) => {
      setFailures(new Map());
      setProgress({ done: 0, total: tasks.length });
      const failed = new Map<string, string>();
      // One at a time: each request waits for the server to admit the task.
      for (const [index, task] of tasks.entries()) {
        const idempotencyKey = requestKeys.current.get(task.observedRunId) ?? createUuid();
        requestKeys.current.set(task.observedRunId, idempotencyKey);
        try {
          const result = await issuesApi.retryTask(task.issueId,
            { idempotencyKey, observedRunId: task.observedRunId, ignoreProviderLimit: true });
          requestKeys.current.delete(task.observedRunId);
          const reason = taskRetryNotStartedReason(result);
          if (reason) failed.set(task.issueId, reason);
        } catch (cause) {
          if (cause instanceof ApiError && cause.status >= 400 && cause.status < 500) requestKeys.current.delete(task.observedRunId);
          failed.set(task.issueId, cause instanceof Error ? cause.message : "Unable to resume this task.");
        }
        setProgress({ done: index + 1, total: tasks.length });
      }
      setFailures(failed);
    },
    onSettled: () => Promise.all([queryKey, queryKeys.issues.list(companyId), queryKeys.attention(companyId)]
      .map(key => queryClient.invalidateQueries({ queryKey: key }))),
  });

  if (error && !data) {
    return <p role="alert" className="text-sm text-destructive">Unable to load tasks paused by the usage limit.</p>;
  }
  if (!data?.length) return null;

  return (
    <section aria-label="Paused by the usage limit" className="rounded-lg border border-border">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-2">
        <h2 className="flex items-center gap-2 text-sm font-medium">
          <CirclePause className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
          <span>Paused by the usage limit</span>
          <span className="text-muted-foreground">{data.length}</span>
        </h2>
        <Button type="button" size="sm" disabled={resume.isPending} onClick={() => resume.mutate(data)}>
          {resume.isPending ? `Resuming ${progress.done}/${progress.total}` : "Resume all"}
        </Button>
      </div>
      <p className="px-3 pt-2 text-xs text-muted-foreground">
        Resume once usage is available again. A task that hits the limit again returns to this list.
      </p>
      <ul className="divide-y divide-border">
        {data.map(task => {
          const failure = failures.get(task.issueId);
          return (
            <li key={task.issueId} className="px-3 py-2">
              <Link to={createIssueDetailPath(task.identifier ?? task.issueId)} state={issueLinkState}
                className="flex min-w-0 gap-2 text-sm hover:underline">
                <span className="shrink-0 text-muted-foreground" data-no-translate>{task.identifier}</span>
                <span className="truncate" data-no-translate>{task.title}</span>
              </Link>
              <p className="flex flex-wrap gap-1 text-xs text-muted-foreground">
                <span data-no-translate>{task.agentName}</span>
                <span aria-hidden="true">·</span>
                {task.expectedAt
                  ? <><span>Limit resets</span><span>{formatMonitorAbsolute(task.expectedAt)}</span></>
                  : <span>Reset time unknown</span>}
              </p>
              {failure ? <p role="alert" className="text-xs text-destructive">{failure}</p> : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
