import type { Issue } from "@paperclipai/shared";
import type { IssueRowArchiveAction } from "@/components/IssueRow";
import { isFinishedParent } from "@/lib/issue-tree";
import { useTaskArchiveAction } from "./useTaskArchiveAction";

/** Archive or restore a finished parent, with its sub-tasks, for the signed-in person only. */
export function useFinishedParentArchiveAction(companyId: string | null, userId: string | null) {
  const getArchiveAction = useTaskArchiveAction(companyId, userId);
  return (issue: Issue): IssueRowArchiveAction | undefined => {
    if (!isFinishedParent(issue)) return undefined;
    const action = getArchiveAction({ ...issue, isArchivedForMe: issue.subtreeSummary!.archivedForMe });
    return action && { ...action, alwaysVisible: true };
  };
}
