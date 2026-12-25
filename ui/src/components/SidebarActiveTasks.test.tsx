// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Issue } from "@paperclipai/shared";
import { issuesApi } from "@/api/issues";
import { queryKeys } from "@/lib/queryKeys";
import { SidebarActiveTasks } from "./SidebarActiveTasks";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@/api/issues", () => ({ issuesApi: { listCompact: vi.fn() } }));
vi.mock("@/api/companies-query", () => ({
  useAccountIdentity: () => ({ userId: "user-1", settled: true }),
}));
vi.mock("@/context/CompanyContext", () => ({
  useCompany: () => ({
    selectedCompanyId: "company-1",
    selectedCompany: { id: "company-1", issuePrefix: "TSK", name: "Acme" },
  }),
}));
vi.mock("@/context/SidebarContext", () => ({
  useSidebar: () => ({ isMobile: false, setSidebarOpen: vi.fn() }),
}));
vi.mock("@/hooks/useIssueNavigationPrefetch", () => ({ useIssueNavigationPrefetch: () => ({}) }));
vi.mock("@/hooks/useRecentTaskOpenWarmup", () => ({
  isTaskFocusedWarmupRoute: () => false,
  useRecentTaskOpenWarmup: () => {},
}));

function task(id: string, title: string, status: string, createdAt: number, extra: Partial<Issue> = {}) {
  return {
    id, title, status, companyId: "company-1", identifier: null, projectId: null,
    createdAt: new Date(createdAt), updatedAt: new Date(createdAt), ...extra,
  } as Issue;
}

describe("SidebarActiveTasks", () => {
  let container: HTMLDivElement;
  let root: Root;
  let queryClient: QueryClient;
  let inProgress: Issue[];
  let running: Issue[];

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    inProgress = [];
    running = [];
    vi.mocked(issuesApi.listCompact).mockReset();
    vi.mocked(issuesApi.listCompact).mockImplementation(async (_companyId, filters) =>
      (filters?.ids ? running.filter((row) => filters.ids!.includes(row.id)) : inProgress) as never);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    queryClient.clear();
  });

  async function flush() {
    for (let i = 0; i < 3; i += 1) {
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    }
  }

  async function render(liveIds: string[]) {
    await act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter>
            <SidebarActiveTasks companyId="company-1" liveIssueIds={new Set(liveIds)} />
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });
    await flush();
  }

  const titles = () => [...container.querySelectorAll("a")].map((link) => link.textContent);

  it("lists running tasks first, then other in-progress tasks, each once", async () => {
    inProgress = [task("a", "Newer idle", "in_progress", 3_000), task("b", "Older running", "in_progress", 1_000)];
    // A review run keeps a task active although it is not in progress.
    running = [inProgress[1]!, task("c", "Under review run", "in_review", 2_000, { parentId: "a" })];
    await render(["b", "c"]);

    expect(titles()).toEqual([
      expect.stringContaining("Under review run"),
      expect.stringContaining("Older running"),
      expect.stringContaining("Newer idle"),
    ]);
    expect(container.textContent).toContain("Active Tasks");
  });

  it("drops a task once its run ends outside in_progress", async () => {
    running = [task("c", "Under review run", "in_review", 2_000)];
    await render(["c"]);
    expect(titles()).toHaveLength(1);

    await render([]);
    expect(titles()).toEqual([]);
    expect(container.textContent).toContain("No active tasks.");
  });

  it("follows task status changes delivered through the task list cache", async () => {
    inProgress = [task("a", "Working", "in_progress", 1_000)];
    await render([]);
    expect(titles()).toHaveLength(1);

    inProgress = [];
    await act(async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.issues.list("company-1") });
    });
    await flush();
    expect(titles()).toEqual([]);
  });

  it("says when tasks cannot be loaded", async () => {
    vi.mocked(issuesApi.listCompact).mockRejectedValue(new Error("boom"));
    await render([]);
    expect(container.querySelector("[role=alert]")?.textContent).toContain("load tasks");
  });
});
