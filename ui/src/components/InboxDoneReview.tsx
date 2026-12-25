import { useQuery } from "@tanstack/react-query";
import { CheckCircle2 } from "lucide-react";
import type { Issue } from "@paperclipai/shared";

import { issuesApi } from "@/api/issues";
import { Button } from "@/components/ui/button";
import { createIssueDetailPath } from "@/lib/issueDetailBreadcrumb";
import { queryKeys } from "@/lib/queryKeys";
import { Link } from "@/lib/router";

/** Tasks finished before this were never offered for a check, so they stay out. */
const DONE_REVIEW_SINCE = "2026-12-19T00:00:00.000Z";
const REFRESH_MS = 30_000;

/**
 * Finished top-level tasks that belong to this user. Subtasks are steps inside
 * one of these, so they are not listed. Latest first.
 */
export function selectDoneReviewIssues(
  issues: Issue[],
  userId: string | null,
  confirmedIds: ReadonlySet<string>,
): Issue[] {
  if (!userId) return [];
  const completedAt = (issue: Issue) => new Date(issue.completedAt ?? 0).getTime();
  return issues
    .filter((issue) =>
      issue.status === "done"
      && !issue.parentId
      && (issue.responsibleUserId === userId || issue.createdByUserId === userId)
      && completedAt(issue) >= Date.parse(DONE_REVIEW_SINCE)
      && !confirmedIds.has(issue.id))
    .sort((a, b) => completedAt(b) - completedAt(a));
}

/**
 * Confirming archives the task from this user's inbox. New activity, including a
 * later completion, brings it back (the inbox archive rule).
 */
export function InboxDoneReview({
  companyId,
  userId,
  confirmedIds,
  onConfirm,
  issueLinkState,
}: {
  companyId: string;
  userId: string | null;
  confirmedIds: ReadonlySet<string>;
  onConfirm: (issueId: string) => void;
  issueLinkState?: unknown;
}) {
  const { data, error } = useQuery({
    queryKey: [...queryKeys.issues.list(companyId), "done-review", userId],
    queryFn: () => issuesApi.list(companyId, {
      status: "done",
      // Without this, finished subtasks fill the page and older tasks drop off.
      rootsOnly: true,
      inboxArchivedByUserId: "me",
      updatedSince: DONE_REVIEW_SINCE,
      sortField: "updated",
      sortDir: "desc",
      limit: 500,
    }),
    enabled: !!userId,
    refetchInterval: REFRESH_MS,
  });
  const done = selectDoneReviewIssues(data ?? [], userId, confirmedIds);

  if (error && !data) {
    return <p role="alert" className="text-sm text-destructive">Unable to load finished tasks to check.</p>;
  }
  if (done.length === 0) return null;

  return (
    <section aria-label="Done, needs your check" className="rounded-lg border border-border">
      <div className="border-b border-border px-3 py-2">
        <h2 className="flex items-center gap-2 text-sm font-medium">
          <CheckCircle2 className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
          <span>Done, needs your check</span>
          <span className="text-muted-foreground">{done.length}</span>
        </h2>
        <p className="text-xs text-muted-foreground">Reply in the task to continue the work, or confirm to close it out.</p>
      </div>
      <ul className="max-h-80 divide-y divide-border overflow-y-auto">
        {done.map((issue) => (
          <li key={issue.id} className="flex items-center justify-between gap-2 px-3 py-2">
            <Link to={createIssueDetailPath(issue.identifier ?? issue.id)} state={issueLinkState} className="flex min-w-0 gap-2 text-sm hover:underline">
              <span className="shrink-0 text-muted-foreground">{issue.identifier}</span>
              <span className="truncate" data-no-translate>{issue.title}</span>
            </Link>
            <Button type="button" variant="outline" size="sm" className="shrink-0" onClick={() => onConfirm(issue.id)}>
              Confirm done
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
