import { useQuery } from "@tanstack/react-query";
import { Archive, ArchiveRestore } from "lucide-react";
import type { Issue } from "@paperclipai/shared";
import { issuesApi } from "@/api/issues";
import { Button } from "@/components/ui/button";
import { useFinishedParentArchiveAction } from "@/hooks/useFinishedParentArchiveAction";
import { PERSONAL_ARCHIVE_QUERY_KEY } from "@/lib/inboxArchiveCache";
import { queryKeys } from "@/lib/queryKeys";

/** Task-page twin of the project list's archive button; renders only for a finished parent. */
export function FinishedParentArchiveButton({ issue, userId }: {
  issue: Pick<Issue, "id" | "companyId" | "status" | "hiddenAt">;
  userId: string | null;
}) {
  const closed = issue.status === "done" || issue.status === "cancelled";
  const enabled = Boolean(userId) && closed && !issue.hiddenAt;
  const { data: row } = useQuery({
    queryKey: [...queryKeys.issues.list(issue.companyId), "subtree-summary", issue.id, issue.status, PERSONAL_ARCHIVE_QUERY_KEY],
    queryFn: async ({ signal }) => {
      const rows = await issuesApi.listCompact(issue.companyId, {
        ids: [issue.id], projection: "index", limit: 1, includeRoutineExecutions: true, includeSubtreeSummary: true,
      }, { signal });
      return (rows[0] as Issue | undefined) ?? null;
    },
    enabled,
  });
  const action = useFinishedParentArchiveAction(issue.companyId, userId)(row ?? { ...issue, subtreeSummary: undefined } as Issue);
  if (!enabled || !action) return null;
  const label = action.archived ? "Restore from archive" : "Archive";
  const Icon = action.archived ? ArchiveRestore : Archive;
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="shrink-0"
      aria-label={label}
      title={label}
      disabled={action.disabled}
      onClick={action.onClick}
    >
      <Icon className="h-3.5 w-3.5" aria-hidden />
      <span className="hidden sm:inline">{label}</span>
    </Button>
  );
}
