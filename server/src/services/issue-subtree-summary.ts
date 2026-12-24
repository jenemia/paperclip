import { and, eq, sql } from "drizzle-orm";
import { activityLog, issueInboxArchives, issues, type Db } from "@paperclipai/db";
import type { IssueSubtreeSummary } from "@paperclipai/shared";
import { toArray } from "./issue-comment-stats.js";
import { inboxArchiveReactivatedCondition } from "./issue-participation-candidates.js";

/** `source` recorded when a person's own completion archives the task for them. */
export const COMPLETION_ARCHIVE_SOURCE = "issue_status_done";

/** The archive row was written by completing the task, not by choosing Archive. */
function archivedByCompletionCondition(companyId: string, userId: string) {
  return sql<boolean>`EXISTS (
    SELECT 1
    FROM ${activityLog}
    WHERE ${activityLog.companyId} = ${companyId}
      AND ${activityLog.entityType} = 'issue'
      AND ${activityLog.entityId} = ${issues.id}::text
      AND ${activityLog.action} = 'issue.inbox_archived'
      AND ${activityLog.details} ->> 'source' = ${COMPLETION_ARCHIVE_SOURCE}
      AND ${activityLog.details} ->> 'userId' = ${userId}
      AND (${activityLog.details} ->> 'archivedAt')::timestamptz = ${issueInboxArchives.archivedAt}
  )`;
}

/** Each requested task with every visible ancestor above it. */
async function readAncestors(db: Db, companyId: string, issueIds: string[]) {
  return toArray<{ rowId: string; ancestorId: string }>(await db.execute(sql`
    WITH RECURSIVE ancestors(row_id, ancestor_id, next_parent_id) AS (
      SELECT child.id, parent.id, parent.parent_id
      FROM issues child
      JOIN issues parent ON parent.id = child.parent_id
      WHERE child.id = ANY(${sql.param(issueIds)}::uuid[])
        AND child.company_id = ${companyId}
        AND parent.company_id = ${companyId}
        AND parent.hidden_at IS NULL
        AND parent.harness_kind IS NULL
      UNION
      SELECT ancestors.row_id, parent.id, parent.parent_id
      FROM ancestors
      JOIN issues parent ON parent.id = ancestors.next_parent_id
      WHERE parent.company_id = ${companyId}
        AND parent.hidden_at IS NULL
        AND parent.harness_kind IS NULL
    )
    SELECT row_id::text AS "rowId", ancestor_id::text AS "ancestorId" FROM ancestors
  `));
}

async function readDescendantCounts(db: Db, companyId: string, issueIds: string[]) {
  return toArray<{ rootId: string; total: number; open: number }>(await db.execute(sql`
    WITH RECURSIVE descendants(root_id, issue_id, status) AS (
      SELECT child.parent_id, child.id, child.status
      FROM issues child
      WHERE child.company_id = ${companyId}
        AND child.parent_id = ANY(${sql.param(issueIds)}::uuid[])
        AND child.hidden_at IS NULL
        AND child.harness_kind IS NULL
      UNION
      SELECT descendants.root_id, child.id, child.status
      FROM descendants
      JOIN issues child ON child.parent_id = descendants.issue_id
      WHERE child.company_id = ${companyId}
        AND child.hidden_at IS NULL
        AND child.harness_kind IS NULL
    )
    SELECT
      root_id::text AS "rootId",
      count(*)::int AS "total",
      count(*) FILTER (WHERE status NOT IN ('done', 'cancelled'))::int AS "open"
    FROM descendants
    WHERE issue_id <> root_id
    GROUP BY root_id
  `));
}

/** Terminal tasks this person chose to archive and that no newer event brought back. */
async function readArchivedByChoice(db: Db, companyId: string, userId: string, issueIds: string[]) {
  const rows = await db
    .select({ id: issues.id })
    .from(issueInboxArchives)
    .innerJoin(issues, and(
      eq(issues.companyId, issueInboxArchives.companyId),
      eq(issues.id, issueInboxArchives.issueId),
    ))
    .where(and(
      eq(issueInboxArchives.companyId, companyId),
      eq(issueInboxArchives.userId, userId),
      sql`${issueInboxArchives.issueId} = ANY(${sql.param(issueIds)}::uuid[])`,
      sql`${issues.status} IN ('done', 'cancelled')`,
      sql`NOT ${archivedByCompletionCondition(companyId, userId)}`,
      sql`NOT ${inboxArchiveReactivatedCondition(companyId, userId, {
        issueId: sql`${issues.id}`,
        status: sql`${issues.status}`,
        completedAt: sql`${issues.completedAt}`,
        archivedAt: sql`${issueInboxArchives.archivedAt}`,
      })}`,
    ));
  return new Set(rows.map((row) => row.id));
}

/**
 * Subtree facts for task-list rows. The list itself can omit sub-tasks (agent-created
 * work, other projects, unloaded pages), so only the server can say a tree is finished.
 */
export async function issueSubtreeSummaryMap(
  db: Db,
  companyId: string,
  issueIds: string[],
  userId: string | null,
): Promise<Map<string, IssueSubtreeSummary>> {
  const result = new Map<string, IssueSubtreeSummary>();
  const rowIds = [...new Set(issueIds)];
  if (rowIds.length === 0) return result;

  const ancestorsByRow = new Map<string, string[]>();
  if (userId) {
    for (const { rowId, ancestorId } of await readAncestors(db, companyId, rowIds)) {
      const ancestors = ancestorsByRow.get(rowId);
      if (ancestors) ancestors.push(ancestorId);
      else ancestorsByRow.set(rowId, [ancestorId]);
    }
  }
  const treeIds = [...new Set([...rowIds, ...[...ancestorsByRow.values()].flat()])];
  const [countRows, archivedIds] = await Promise.all([
    readDescendantCounts(db, companyId, treeIds),
    userId ? readArchivedByChoice(db, companyId, userId, treeIds) : Promise.resolve(new Set<string>()),
  ]);
  const counts = new Map(countRows.map((row) => [row.rootId, row]));
  const isArchivedTree = (id: string) => {
    const count = counts.get(id);
    return archivedIds.has(id) && count !== undefined && count.open === 0;
  };
  for (const id of rowIds) {
    const count = counts.get(id);
    const archivedForMe = isArchivedTree(id);
    result.set(id, {
      descendantCount: count?.total ?? 0,
      openDescendantCount: count?.open ?? 0,
      archivedForMe,
      inArchivedTreeForMe: archivedForMe || (ancestorsByRow.get(id) ?? []).some(isArchivedTree),
    });
  }
  return result;
}
