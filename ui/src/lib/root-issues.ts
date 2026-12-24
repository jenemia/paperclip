import type { Issue } from "@paperclipai/shared";

export type RootIssueSource = Pick<Issue, "id" | "parentId">;
export type RootIssue = Pick<Issue, "id" | "parentId" | "identifier" | "title">;

const BATCH_SIZE = 100;
const MAX_DEPTH = 50;

/**
 * Maps each sub-task id to the task at the top of its parent chain. Ancestors
 * that are not already loaded are read one level at a time. A chain that cannot
 * be followed to the top (missing, unreadable or cyclic) gets no entry, so a
 * middle task is never presented as the top one.
 */
export async function resolveRootIssues(
  issues: readonly RootIssueSource[],
  known: readonly RootIssue[],
  fetchByIds: (ids: string[]) => Promise<readonly RootIssue[]>,
): Promise<Map<string, RootIssue>> {
  const byId = new Map(known.map((issue) => [issue.id, issue]));
  const requested = new Set<string>();
  const missingParents = (sources: readonly RootIssueSource[]) => [...new Set(sources
    .map((issue) => issue.parentId)
    .filter((id): id is string => Boolean(id) && !byId.has(id!) && !requested.has(id!)))];

  let pending = missingParents([...issues, ...byId.values()]);
  for (let depth = 0; depth < MAX_DEPTH && pending.length > 0; depth += 1) {
    const found: RootIssue[] = [];
    for (let offset = 0; offset < pending.length; offset += BATCH_SIZE) {
      found.push(...await fetchByIds(pending.slice(offset, offset + BATCH_SIZE)));
    }
    for (const id of pending) requested.add(id);
    for (const issue of found) byId.set(issue.id, issue);
    pending = missingParents(found);
  }

  const roots = new Map<string, RootIssue>();
  for (const issue of issues) {
    const seen = new Set([issue.id]);
    let parentId = issue.parentId;
    while (parentId && !seen.has(parentId)) {
      seen.add(parentId);
      const parent = byId.get(parentId);
      if (!parent) break;
      if (!parent.parentId) {
        roots.set(issue.id, parent);
        break;
      }
      parentId = parent.parentId;
    }
  }
  return roots;
}
