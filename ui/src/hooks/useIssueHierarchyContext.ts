import { useRef } from "react";
import { useQueryView } from "../components/QueryView";
import { loadIssueHierarchyAncestors, loadIssueHierarchyChildren } from "../lib/issue-hierarchy-context";
import { useQuery } from "@tanstack/react-query";
import { isParentCollapsed } from "../lib/issue-tree";
import type { Issue } from "@paperclipai/shared";
import { issuesApi } from "../api/issues";
import { queryKeys } from "../lib/queryKeys";

interface CanonicalMatchKeysCache {
  ids: string[];
  parentIds: Array<string | null>;
  parents: string[];
  matchIds: string[];
}

interface CanonicalStringListCache {
  raw: string[];
  canonical: string[];
}

function resolveCanonicalMatchKeys(
  cacheRef: { current: CanonicalMatchKeysCache | null },
  matches: Issue[],
): { parents: string[]; matchIds: string[] } {
  const prev = cacheRef.current;
  if (prev && prev.ids.length === matches.length) {
    let unchanged = true;
    for (let index = 0; index < matches.length; index += 1) {
      const issue = matches[index]!;
      if (issue.id !== prev.ids[index] || (issue.parentId ?? null) !== prev.parentIds[index]) {
        unchanged = false;
        break;
      }
    }
    if (unchanged) return prev;
  }

  const ids = new Array<string>(matches.length);
  const parentIds = new Array<string | null>(matches.length);
  const parentSet = new Set<string>();
  const idSet = new Set<string>();
  for (let index = 0; index < matches.length; index += 1) {
    const issue = matches[index]!;
    const id = issue.id;
    const parentId = issue.parentId ?? null;
    ids[index] = id;
    parentIds[index] = parentId;
    idSet.add(id);
    if (parentId) parentSet.add(parentId);
  }
  const next: CanonicalMatchKeysCache = {
    ids,
    parentIds,
    parents: [...parentSet].sort(),
    matchIds: [...idSet].sort(),
  };
  cacheRef.current = next;
  return next;
}

function resolveCanonicalStringList(
  cacheRef: { current: CanonicalStringListCache | null },
  values: string[],
): string[] {
  const prev = cacheRef.current;
  if (prev && prev.raw.length === values.length) {
    let unchanged = true;
    for (let index = 0; index < values.length; index += 1) {
      if (values[index] !== prev.raw[index]) {
        unchanged = false;
        break;
      }
    }
    if (unchanged) return prev.canonical;
  }

  const raw = [...values];
  const canonical = [...new Set(raw)].sort();
  cacheRef.current = { raw, canonical };
  return canonical;
}

const NO_IDS: string[] = [];

export function useIssueHierarchyContext(companyId: string | null, matches: Issue[], collapsedParents: string[], enabled: boolean, rowBudget: number, finishedParents?: {
  /** Finished parents a person opened. Passing this folds the others by default. */
  expandedParents: string[];
  /** Extra query-key part, so archive changes refresh these rows. */
  queryKeyPart: string;
}) {
  // Callers may pass freshly sliced arrays each render; reuse canonicalized
  // sorted arrays when the element sequence is unchanged to avoid re-sorting.
  const matchKeysCacheRef = useRef<CanonicalMatchKeysCache | null>(null);
  const collapsedCacheRef = useRef<CanonicalStringListCache | null>(null);
  const expandedCacheRef = useRef<CanonicalStringListCache | null>(null);
  const { parents, matchIds } = resolveCanonicalMatchKeys(matchKeysCacheRef, matches);
  const collapsedParentIds = resolveCanonicalStringList(collapsedCacheRef, collapsedParents);
  const expandedParentIds = resolveCanonicalStringList(expandedCacheRef, finishedParents?.expandedParents ?? NO_IDS);
  const summaryKey = finishedParents ? [finishedParents.queryKeyPart] : [];
  const summaryFilter = finishedParents ? { includeSubtreeSummary: true } : {};
  // Folding depends on the matches' own state, not just their ids.
  const autoCollapsedKey = finishedParents
    ? [matches.filter((issue) => isParentCollapsed(issue, { collapsedParents: [], expandedParents: [] })).map((issue) => issue.id).sort(), expandedParentIds]
    : [];
  const ancestors = useQuery<Issue[]>({
    queryKey: [...queryKeys.issues.list(companyId ?? "__unscoped__"), "hierarchy-index-ancestors", parents, ...summaryKey],
    enabled: enabled && Boolean(companyId) && parents.length > 0,
    staleTime: 30_000,
    placeholderData: (previous) => previous?.filter((issue) => issue.companyId === companyId),
    queryFn: ({ signal }) => loadIssueHierarchyAncestors(
      companyId!,
      parents,
      async (ids, options) => await issuesApi.listCompact(companyId!, {
        ids, projection: "index", limit: 100, includeRoutineExecutions: true, ...summaryFilter,
      }, options) as Issue[],
      { signal },
    ),
  });
  const children = useQuery<Awaited<ReturnType<typeof loadIssueHierarchyChildren>>>({
    queryKey: [...queryKeys.issues.list(companyId ?? "__unscoped__"), "hierarchy-index-children", matchIds, collapsedParentIds, rowBudget, ...summaryKey, ...autoCollapsedKey],
    enabled: enabled && Boolean(companyId) && matchIds.length > 0,
    staleTime: 30_000,
    placeholderData: (previous) => previous ? {
      ...previous, issues: previous.issues.filter((issue) => issue.companyId === companyId),
    } : undefined,
    queryFn: ({ signal }) => loadIssueHierarchyChildren(
      companyId!,
      matches,
      collapsedParentIds,
      rowBudget,
      async (parentIds, limit, offset, oneChildPerParent, options) => await issuesApi.listCompact(companyId!, {
        parentIds, oneChildPerParent, projection: "index", limit, offset, includeRoutineExecutions: true, ...summaryFilter,
      }, options) as Issue[],
      {
        signal,
        isCollapsed: finishedParents
          ? (issue) => isParentCollapsed(issue, { collapsedParents: collapsedParentIds, expandedParents: expandedParentIds })
          : undefined,
      },
    ),
  });
  const ancestorsView = useQueryView(ancestors);
  const childrenView = useQueryView(children);
  return {
    issues: [...(ancestorsView.kind === "error" ? [] : ancestors.data ?? []), ...(childrenView.kind === "error" ? [] : children.data?.issues ?? [])],
    hasMore: children.data?.hasMore ?? false,
    isLoading: ancestors.isLoading || children.isLoading || ancestorsView.kind === "reconnecting" || childrenView.kind === "reconnecting",
    isFetching: ancestors.isFetching || children.isFetching,
    error: (ancestorsView.kind === "error" ? ancestors.error : null) ?? (childrenView.kind === "error" ? children.error : null),
    refetch: () => { ancestorsView.retry(); childrenView.retry(); },
  };
}
