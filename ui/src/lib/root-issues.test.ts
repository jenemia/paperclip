import { describe, expect, it, vi } from "vitest";

import { resolveRootIssues, type RootIssue } from "./root-issues";

const issue = (id: string, parentId: string | null): RootIssue =>
  ({ id, parentId, identifier: id.toUpperCase(), title: `title ${id}` });
const store = [issue("root", null), issue("mid", "root"), issue("leaf", "mid")];
const fetcher = (rows: RootIssue[] = store) =>
  vi.fn(async (ids: string[]) => rows.filter((row) => ids.includes(row.id)));

describe("resolveRootIssues", () => {
  it("follows the parent chain to the top, not just the parent", async () => {
    const fetchByIds = fetcher();
    const roots = await resolveRootIssues([issue("leaf", "mid")], [], fetchByIds);
    expect(roots.get("leaf")?.id).toBe("root");
    expect(fetchByIds.mock.calls).toEqual([[["mid"]], [["root"]]]);
  });

  it("does not read ancestors that are already loaded", async () => {
    const fetchByIds = fetcher();
    const roots = await resolveRootIssues(store, store, fetchByIds);
    expect([...roots.keys()].sort()).toEqual(["leaf", "mid"]);
    expect(fetchByIds).not.toHaveBeenCalled();
  });

  it("gives no root when the chain is broken or cyclic", async () => {
    expect(await resolveRootIssues([issue("leaf", "mid")], [], fetcher([issue("mid", "gone")]))).toEqual(new Map());
    const cycle = [issue("a", "b"), issue("b", "a")];
    expect(await resolveRootIssues(cycle, [], fetcher(cycle))).toEqual(new Map());
  });

  it("reads parents in batches of 100", async () => {
    const children = Array.from({ length: 150 }, (_, i) => issue(`c${i}`, `p${i}`));
    const parents = Array.from({ length: 150 }, (_, i) => issue(`p${i}`, null));
    const fetchByIds = fetcher(parents);
    const roots = await resolveRootIssues(children, [], fetchByIds);
    expect(roots.size).toBe(150);
    expect(fetchByIds.mock.calls.map(([ids]) => ids.length)).toEqual([100, 50]);
  });
});
