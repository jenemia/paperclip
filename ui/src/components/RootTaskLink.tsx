import { createIssueDetailPath } from "../lib/issueDetailBreadcrumb";
import type { RootIssue } from "../lib/root-issues";
import { Link } from "@/lib/router";

/** Names the top task a sub-task belongs to, and opens it. */
export function RootTaskLink({ root, issueLinkState }: { root: RootIssue; issueLinkState?: unknown }) {
  const identifier = root.identifier ?? root.id.slice(0, 8);
  return (
    <Link
      to={createIssueDetailPath(root.identifier ?? root.id)}
      state={issueLinkState}
      title={`${identifier} ${root.title}`}
      data-slot="root-task-link"
      className="relative z-10 flex min-w-0 items-center gap-1 text-xs text-muted-foreground no-underline hover:text-foreground hover:underline"
    >
      <span className="shrink-0">Top task</span>
      <span className="shrink-0 font-mono" data-no-translate>{identifier}</span>
      <span className="truncate" data-no-translate>{root.title}</span>
    </Link>
  );
}
