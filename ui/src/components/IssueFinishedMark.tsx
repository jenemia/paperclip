import type { Issue } from "@paperclipai/shared";
import { IssueStatusBadge } from "@/components/StatusBadge";
import { isFinishedTaskStatus } from "@/lib/issue-detail-subissues";
import { formatDateTime } from "@/lib/utils";

/** Says in words, next to the title, that a task is over and since when. */
export function IssueFinishedMark({ issue }: { issue: Pick<Issue, "status" | "completedAt" | "cancelledAt"> }) {
  if (!isFinishedTaskStatus(issue.status)) return null;
  const finishedAt = issue.status === "done" ? issue.completedAt : issue.cancelledAt;
  return (
    <span data-testid="issue-header-finished" className="flex shrink-0 items-center gap-2">
      <IssueStatusBadge status={issue.status} />
      {finishedAt ? (
        <time dateTime={new Date(finishedAt).toISOString()} className="text-sm text-muted-foreground">
          {formatDateTime(finishedAt)}
        </time>
      ) : null}
    </span>
  );
}
