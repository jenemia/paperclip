// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Project } from "@paperclipai/shared";
import { queryKeys } from "@/lib/queryKeys";
import { SidebarStarredProjects } from "./SidebarStarredProjects";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const COMPANY_ID = "company-1";

const mockMemberships: Array<{
  resourceType: "project";
  resourceId: string;
  state: "member" | "left";
  starred: boolean;
}> = [];

const mutateMock = vi.fn();

vi.mock("@/context/CompanyContext", () => ({
  useCompany: () => ({ selectedCompanyId: COMPANY_ID, selectedCompany: { id: COMPANY_ID, issuePrefix: "PAP" } }),
}));

vi.mock("@/context/SidebarContext", () => ({
  useSidebar: () => ({ isMobile: false, setSidebarOpen: vi.fn() }),
}));

vi.mock("@/hooks/useChatInitialLoadSettled", () => ({
  useChatInitialLoadSettled: () => true,
}));

vi.mock("@/hooks/useResourceMemberships", () => ({
  useResourceMemberships: () => ({ isSuccess: true, data: mockMemberships }),
  useResourceMembershipMutation: () => ({ mutate: mutateMock, isPending: false, variables: undefined }),
  isStarred: (rows: typeof mockMemberships | undefined, type: string, id: string) =>
    Boolean(rows?.find((row) => row.resourceType === type && row.resourceId === id)?.starred),
  resourceMembershipState: (rows: typeof mockMemberships | undefined, type: string, id: string) =>
    rows?.find((row) => row.resourceType === type && row.resourceId === id)?.state ?? "member",
}));

function makeProject(overrides: Partial<Project> & Pick<Project, "id" | "name">): Project {
  return {
    companyId: COMPANY_ID,
    urlKey: overrides.name.toLowerCase().replace(/\s+/g, "-"),
    goalId: null,
    goalIds: [],
    goals: [],
    description: null,
    status: "in_progress",
    leadAgentId: null,
    targetDate: null,
    color: null,
    icon: null,
    pauseReason: null,
    pausedAt: null,
    env: null,
    executionWorkspacePolicy: null,
    codebase: {
      workspaceId: null,
      repoUrl: null,
      repoRef: null,
      defaultRef: null,
      repoName: null,
      localFolder: null,
      managedFolder: "",
      effectiveLocalFolder: "",
      origin: "managed_checkout",
    },
    workspaces: [],
    primaryWorkspace: null,
    archivedAt: null,
    createdAt: new Date(1_000),
    updatedAt: new Date(1_000),
    ...overrides,
  };
}

describe("SidebarStarredProjects", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    mockMemberships.length = 0;
    mutateMock.mockReset();
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  async function renderList(projects: Project[], initialPath = "/PAP/dashboard") {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    queryClient.setQueryData(queryKeys.projects.list(COMPANY_ID, { includeArchived: true }), projects);

    await act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter initialEntries={[initialPath]}>
            <Routes>
              <Route path="/:companyPrefix/*" element={<SidebarStarredProjects />} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });
  }

  it("renders all visible projects directly under Projects even when none are starred", async () => {
    await renderList([
      makeProject({ id: "p-beta", name: "Beta", urlKey: "beta" }),
      makeProject({ id: "p-alpha", name: "Alpha", urlKey: "alpha" }),
    ]);

    const links = Array.from(container.querySelectorAll("a"));
    expect(links.map((a) => a.textContent)).toEqual(["Alpha", "Beta"]);
    expect(links.map((a) => a.getAttribute("href"))).toEqual([
      "/PAP/projects/alpha/issues",
      "/PAP/projects/beta/issues",
    ]);
  });

  it("sorts starred projects first and hides left projects", async () => {
    mockMemberships.push(
      { resourceType: "project", resourceId: "p-gamma", state: "member", starred: true },
      { resourceType: "project", resourceId: "p-left", state: "left", starred: false },
    );

    await renderList([
      makeProject({ id: "p-alpha", name: "Alpha", urlKey: "alpha" }),
      makeProject({ id: "p-gamma", name: "Gamma", urlKey: "gamma" }),
      makeProject({ id: "p-left", name: "Left Project", urlKey: "left-project" }),
    ]);

    const links = Array.from(container.querySelectorAll("a"));
    expect(links.map((a) => a.textContent)).toEqual(["Gamma", "Alpha"]);
  });

  it("returns null when there are no visible projects", async () => {
    await renderList([]);
    expect(container.innerHTML).toBe("");
  });
});
