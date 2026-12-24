// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { trackRecentAssignee } from "../lib/recent-assignees";
import { trackRecentProject } from "../lib/recent-projects";
import { NewIssueDialog } from "./NewIssueDialog";

const state = vi.hoisted(() => ({
  newIssueOpen: true,
  newIssueDefaults: {} as Record<string, unknown>,
  listIssues: vi.fn(),
  listCompactIssues: vi.fn(),
  listAgents: vi.fn(),
  listProjects: vi.fn(),
}));

vi.mock("../lib/router", async () => {
  const router = await import("react-router-dom");
  return {
    useNavigate: router.useNavigate,
    useLocation: router.useLocation,
  };
});

vi.mock("../context/DialogContext", () => ({
  useDialog: () => ({
    newIssueOpen: state.newIssueOpen,
    newIssueDefaults: state.newIssueDefaults,
    closeNewIssue: vi.fn(),
  }),
}));

vi.mock("../context/CompanyContext", () => ({
  useCompany: () => ({
    companies: [{ id: "company-1", name: "Ops", status: "active" }],
    selectedCompanyId: "company-1",
    selectedCompany: { id: "company-1", name: "Ops", status: "active" },
  }),
}));

vi.mock("../context/SidebarContext", () => ({
  useSidebar: () => ({ isMobile: false }),
}));

vi.mock("../context/ToastContext", () => ({
  useToastActions: () => ({ pushToast: vi.fn() }),
}));

vi.mock("../api/issues", () => ({
  issuesApi: {
    list: state.listIssues,
    listCompact: state.listCompactIssues,
    get: vi.fn(),
    create: vi.fn(),
    upsertDocument: vi.fn(),
    uploadAttachment: vi.fn(),
  },
}));

vi.mock("../api/agents", () => ({
  agentsApi: { list: state.listAgents },
}));

vi.mock("../api/projects", () => ({
  projectsApi: { list: state.listProjects },
}));

vi.mock("../api/access", () => ({
  accessApi: { listUserDirectory: vi.fn().mockResolvedValue({ users: [] }) },
}));

vi.mock("../api/auth", () => ({
  authApi: { getSession: vi.fn().mockResolvedValue({ user: { id: "user-1" } }) },
}));

vi.mock("../api/instanceSettings", () => ({
  instanceSettingsApi: { getExperimental: vi.fn().mockResolvedValue({ enableIsolatedWorkspaces: false }) },
}));

vi.mock("../api/execution-workspaces", () => ({
  executionWorkspacesApi: { listSummaries: vi.fn().mockResolvedValue([]) },
}));

vi.mock("./primary-agent/PrimaryAgentPresentation", () => ({
  usePrimaryAgentPresentation: () => null,
}));

vi.mock("@/hooks/useWorkspaceIsolationControls", () => ({
  useWorkspaceIsolationControls: () => ({ visible: false, loaded: true }),
}));

vi.mock("../hooks/useStreamlinedUiEnabled", () => ({
  useStreamlinedUiEnabled: () => ({ enabled: false }),
}));

vi.mock("../hooks/useCoordinatorWorkspaceEnabled", () => ({
  useCoordinatorWorkspaceEnabled: () => ({ enabled: false }),
}));

vi.mock("../hooks/useProjectOrder", () => ({
  useProjectOrder: ({ projects }: { projects: unknown[] }) => ({ orderedProjects: projects }),
}));

vi.mock("../hooks/useDraftOwner", () => ({
  useDraftOwner: () => "user-1",
  useDraftOwnerReader: () => () => "user-1",
}));

vi.mock("../hooks/useBackgroundSubmitQueue", () => ({
  useBackgroundSubmitQueue: () => ({
    status: "idle",
    pending: null,
    rejected: [],
    enqueue: vi.fn(),
    dismissRejected: vi.fn(),
    retryRejected: vi.fn(),
  }),
}));

vi.mock("../hooks/useStagedIssueFiles", () => ({
  useStagedIssueFiles: () => ({
    files: [],
    addFiles: vi.fn(),
    removeFile: vi.fn(),
    clearFiles: vi.fn(),
    replaceFiles: vi.fn(),
  }),
}));

vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({ open, children }: { open: boolean; children: React.ReactNode }) => (open ? <div>{children}</div> : null),
  DialogContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DialogTitle: ({ children }: { children: React.ReactNode }) => <h2>{children}</h2>,
}));

vi.mock("./task-chat/TaskChatComposer", () => ({
  TaskChatComposer: ({ workMode, onWorkModeChange, creation, currentAssigneeValue }: {
    workMode: string;
    onWorkModeChange: (mode: string) => void;
    creation: { details: React.ReactNode; contextBar: React.ReactNode };
    currentAssigneeValue: string;
  }) => (
    <div data-testid="composer" data-mode={workMode} data-assignee={currentAssigneeValue}>
      <button type="button" data-testid="pick-ask" onClick={() => onWorkModeChange("ask")} />
      {creation.details}
      <button>Project</button>
      {creation.contextBar}
      <div contentEditable />
    </div>
  ),
}));

vi.mock("./task-chat/presentation-mode", () => ({
  TaskChatPresentationProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

vi.mock("../pages/secrets/MissingUserSecretsBanner", () => ({
  MissingUserSecretsBanner: () => null,
}));

describe("NewIssueDialog", () => {
  let container: HTMLDivElement;
  let root: Root;
  let queryClient: QueryClient;

  beforeEach(() => {
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    state.newIssueOpen = true;
    state.newIssueDefaults = {};
    state.listIssues.mockReset();
    state.listCompactIssues.mockReset();
    state.listAgents.mockReset().mockResolvedValue([]);
    state.listProjects.mockReset().mockResolvedValue([]);
    localStorage.clear();
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    queryClient.clear();
  });

  function renderDialog() {
    return (
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <NewIssueDialog />
        </MemoryRouter>
      </QueryClientProvider>
    );
  }

  it("marks editor focus only on Tab entry and clears it on pointer down or blur", async () => {
    state.listCompactIssues.mockResolvedValue([]);
    await act(async () => root.render(renderDialog()));
    const project = container.querySelector("button")!;
    const editor = container.querySelector<HTMLElement>("[contenteditable]")!;
    const hasRing = () => Boolean(editor.closest("[data-editor-tab-focus]"));
    const tabIntoEditor = () => {
      project.focus();
      project.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true }));
      editor.focus();
      editor.dispatchEvent(new KeyboardEvent("keyup", { key: "Tab", bubbles: true }));
    };

    editor.focus();
    expect(hasRing()).toBe(false);
    tabIntoEditor();
    expect(hasRing()).toBe(true);
    editor.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    expect(hasRing()).toBe(false);
    tabIntoEditor();
    expect(hasRing()).toBe(true);
    project.focus();
    expect(hasRing()).toBe(false);
    editor.focus();
    expect(hasRing()).toBe(false);
  });

  it("uses shared un-aborted listCompact index projection and suppresses refetch when closed and reopened", async () => {
    state.listCompactIssues.mockResolvedValue([
      { id: "issue-1", identifier: "OPS-1", title: "Compact mention pool" },
    ]);

    await act(async () => {
      root.render(renderDialog());
    });

    await vi.waitFor(() => {
      expect(state.listCompactIssues).toHaveBeenCalledTimes(1);
    });

    expect(state.listIssues).not.toHaveBeenCalled();
    expect(state.listCompactIssues).toHaveBeenCalledWith(
      "company-1",
      { projection: "index", limit: 100, sortField: "updated", sortDir: "desc" },
    );

    state.newIssueOpen = false;
    await act(async () => {
      root.render(renderDialog());
    });

    state.newIssueOpen = true;
    await act(async () => {
      root.render(renderDialog());
    });

    expect(state.listCompactIssues).toHaveBeenCalledTimes(1);
  });

  describe("proposal-first default", () => {
    const open = async (defaults: Record<string, unknown>) => {
      state.newIssueDefaults = defaults;
      state.listCompactIssues.mockResolvedValue([]);
      await act(async () => {
        root.render(
          <QueryClientProvider client={queryClient}>
            <MemoryRouter><NewIssueDialog /></MemoryRouter>
          </QueryClientProvider>,
        );
      });
    };
    const mode = () => container.querySelector('[data-testid="composer"]')?.getAttribute("data-mode");
    const hint = () => container.querySelector('[data-testid="new-task-proposal-hint"]');

    it("starts project work with a proposal and lets the person skip it", async () => {
      await open({ projectId: "project-1" });
      expect(mode()).toBe("planning");
      await act(async () => { hint()!.querySelector("button")!.click(); });
      expect(mode()).toBe("standard");
      expect(hint()).toBeNull();
    });

    it("keeps a mode the person picked", async () => {
      await open({ projectId: "project-1" });
      await act(async () => { container.querySelector<HTMLButtonElement>('[data-testid="pick-ask"]')!.click(); });
      expect(mode()).toBe("ask");
    });

    it.each([
      ["no project", {}],
      ["an explicit mode", { projectId: "project-1", workMode: "standard" }],
      ["a sub-task", { projectId: "project-1", parentId: "parent-1" }],
      ["a human assignee", { projectId: "project-1", assigneeUserId: "user-1" }],
    ])("does not apply to %s", async (_name, defaults) => {
      await open(defaults);
      expect(mode()).toBe("standard");
    });
  });

  describe("page defaults", () => {
    const project = (id: string, name: string) => ({ id, name, urlKey: name.toLowerCase(), archivedAt: null });
    const agent = (id: string, name: string) => ({ id, name, role: "general", status: "idle" });
    const PROJECTS = [project("project-1", "Murim"), project("project-2", "BattleBot")];
    const openAt = async (path: string, defaults: Record<string, unknown> = {}) => {
      state.newIssueDefaults = defaults;
      state.listCompactIssues.mockResolvedValue([]);
      await act(async () => {
        root.render(
          <QueryClientProvider client={queryClient}>
            <MemoryRouter initialEntries={[path]}><NewIssueDialog /></MemoryRouter>
          </QueryClientProvider>,
        );
      });
    };
    const expectSelected = (assignee: string, projectName: string | null) => vi.waitFor(() => {
      const text = container.textContent ?? "";
      expect(container.querySelector('[data-testid="composer"]')?.getAttribute("data-assignee")).toBe(`agent:${assignee}`);
      expect(["Murim", "BattleBot"].filter((name) => text.includes(name))).toEqual(projectName ? [projectName] : []);
    });

    beforeEach(() => {
      state.listAgents.mockResolvedValue([agent("agent-pd", "PD"), agent("agent-ops", "총무리더"), agent("agent-coder", "Coder")]);
      state.listProjects.mockResolvedValue(PROJECTS);
      // The last selections, which would otherwise be the defaults.
      trackRecentAssignee("agent-coder", "company-1");
      trackRecentProject("project-2", "company-1");
    });

    it.each([
      ["a project page", "/LYI/projects/murim/issues", {}, "agent-pd", "Murim"],
      ["the project list button", "/LYI/projects/murim/issues", { projectId: "project-1" }, "agent-pd", "Murim"],
      ["the dashboard", "/LYI/dashboard", {}, "agent-ops", null],
      ["other pages", "/LYI/issues", {}, "agent-coder", "BattleBot"],
      ["an explicit assignee", "/LYI/projects/murim", { assigneeAgentId: "agent-coder" }, "agent-coder", "Murim"],
    ])("applies to %s", async (_name, path, defaults, assignee, projectName) => {
      await openAt(path, defaults);
      await expectSelected(assignee, projectName);
    });

    it("waits for the page's project when the cached list predates it", async () => {
      state.listProjects.mockResolvedValue([PROJECTS[1]]);
      await openAt("/LYI/projects/murim");
      await expectSelected("agent-pd", null);
      state.listProjects.mockResolvedValue(PROJECTS);
      await act(async () => { await queryClient.invalidateQueries(); });
      await expectSelected("agent-pd", "Murim");
    });
  });
});
