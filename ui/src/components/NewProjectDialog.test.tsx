// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { projectsApi } from "@/api/projects";
import { instanceSettingsApi } from "../api/instanceSettings";
import { NewProjectForm } from "./NewProjectDialog";
vi.mock("@/api/projects", () => ({ projectsApi: { environmentOptions: vi.fn(), gitAuthorizationOptions: vi.fn(), create: vi.fn(), hostFolders: vi.fn(), createHostFolder: vi.fn() } }));
vi.mock("./ProjectRepositoryInput", () => ({ repositoryOptionsKey: (id: string) => ["repositories", id],
  ProjectRepositoryInput: ({ onChange }: { onChange: (repos: unknown[]) => void }) => <>
    <button type="button" onClick={() => onChange([{ id: "1", fullName: "team/private", url: "https://github.com/team/private", private: true, connections: [] }])}>Choose private repo</button>
    <button type="button" onClick={() => onChange([{ id: "2", fullName: "team/public", url: "https://github.com/team/public", private: false, connections: [] }])}>Choose public repo</button>
  </> }));
vi.mock("../api/instanceSettings", () => ({ instanceSettingsApi: { getExperimental: vi.fn() } }));
vi.mock("@/features/connections/ConnectionSetupFlow", () => ({ ConnectionSetupFlow: () => null }));
(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => vi.clearAllMocks());
const setInput = async (input: HTMLInputElement, value: string) => act(async () => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value); input.dispatchEvent(new Event("input", { bubbles: true }));
});

it.each([true, false])("asks for private repository access only when the provider requires it: %s", async requiresGitAuthorization => {
  vi.mocked(projectsApi.environmentOptions).mockResolvedValue({ groups: [{ storageProviderPluginId: "storage", requiresGitAuthorization, environments: [{ id: "environment", name: "Managed" }] }],
    defaultEnvironmentId: "environment", error: null } as never);
  vi.mocked(projectsApi.gitAuthorizationOptions).mockResolvedValue([{ grantId: "grant", login: "octo", connectionName: "GitHub", repositoryIds: ["1"] }]);
  vi.mocked(projectsApi.create).mockResolvedValue({ id: "project" } as never);
  vi.mocked(instanceSettingsApi.getExperimental).mockResolvedValue({ enableManagedSandboxOnly: false } as never);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const container = document.createElement("div"); document.body.appendChild(container); const root = createRoot(container); const close = vi.fn();
  try {
    await act(async () => root.render(<QueryClientProvider client={client}><NewProjectForm companyId="company" onClose={close} /></QueryClientProvider>));
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
    const name = document.querySelector<HTMLInputElement>('input[aria-label="Project name"]')!;
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(name, "Source project"); name.dispatchEvent(new Event("input", { bubbles: true })); });
    const button = (text: string) => [...document.querySelectorAll("button")].find(button => button.textContent === text)!;
    await act(async () => button("Choose private repo").click());
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
    if (requiresGitAuthorization) {
      expect(button("Create project").disabled).toBe(true);
      expect(document.body.textContent).toContain("until you revoke access");
      await vi.waitFor(async () => {
        await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
        expect(document.querySelector('option[value="grant"]')).not.toBeNull();
      });
      const select = document.querySelector<HTMLSelectElement>('select[aria-label="GitHub account for project"]')!;
      await act(async () => { select.value = "grant"; select.dispatchEvent(new Event("change", { bubbles: true })); });
    } else {
      expect(projectsApi.gitAuthorizationOptions).not.toHaveBeenCalled();
      expect(document.querySelector('select[aria-label="GitHub account for project"]')).toBeNull();
    }
    expect(button("Create project").disabled).toBe(false);
    await act(async () => button("Create project").click());
    expect(projectsApi.create).toHaveBeenCalledWith("company", expect.objectContaining({ name: "Source project", repositoryIds: ["1"],
      ...(requiresGitAuthorization ? { gitAuthorizationGrantId: "grant" } : {}) }));
    if (!requiresGitAuthorization) expect(vi.mocked(projectsApi.create).mock.calls[0]?.[1]).not.toHaveProperty("gitAuthorizationGrantId");
    expect(close).toHaveBeenCalledOnce();
  } finally { await act(async () => root.unmount()); container.remove(); client.clear(); }
});

it.each([false, true])("creates a project on a local folder unless host paths are hidden: managed only %s", async enableManagedSandboxOnly => {
  vi.mocked(projectsApi.environmentOptions).mockResolvedValue({ groups: [], defaultEnvironmentId: null, error: null } as never);
  vi.mocked(projectsApi.create).mockResolvedValue({ id: "project" } as never);
  vi.mocked(instanceSettingsApi.getExperimental).mockResolvedValue({ enableManagedSandboxOnly } as never);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const container = document.createElement("div"); document.body.appendChild(container); const root = createRoot(container);
  try {
    await act(async () => root.render(<QueryClientProvider client={client}><NewProjectForm companyId="company" onClose={vi.fn()} /></QueryClientProvider>));
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
    await setInput(document.querySelector<HTMLInputElement>('input[aria-label="Project name"]')!, "Local project");
    const folder = document.querySelector<HTMLInputElement>("#project-local-folder");
    if (enableManagedSandboxOnly) { expect(folder).toBeNull(); return; }
    const button = (text: string) => [...document.querySelectorAll("button")].find(button => button.textContent === text)!;
    await setInput(folder!, "relative/path");
    expect(document.body.textContent).toContain("Local folder must be a full absolute path.");
    expect(button("Create project").disabled).toBe(true);
    await setInput(folder!, "/Users/me/Game");
    await act(async () => button("Create project").click());
    const payload = vi.mocked(projectsApi.create).mock.calls[0]?.[1];
    expect(payload).toMatchObject({ name: "Local project", workspace: { sourceType: "local_path", cwd: "/Users/me/Game", isPrimary: true } });
    expect(payload).not.toHaveProperty("repositoryIds");
  } finally { await act(async () => root.unmount()); container.remove(); client.clear(); }
});

it("fills the local folder from the host folder picker", async () => {
  vi.mocked(projectsApi.environmentOptions).mockResolvedValue({ groups: [], defaultEnvironmentId: null, error: null } as never);
  vi.mocked(instanceSettingsApi.getExperimental).mockResolvedValue({ enableManagedSandboxOnly: false } as never);
  vi.mocked(projectsApi.hostFolders).mockImplementation(async (_companyId, path) => path === "/Users/me/Game"
    ? { path: "/Users/me/Game", parent: "/Users/me", home: "/Users/me", isGitRepo: true, entries: [], truncated: false }
    : { path: "/Users/me", parent: "/Users", home: "/Users/me", isGitRepo: false, entries: [{ name: "Game", path: "/Users/me/Game", isGitRepo: true }], truncated: false });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const container = document.createElement("div"); document.body.appendChild(container); const root = createRoot(container);
  const settle = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
  const button = (text: string) => [...document.querySelectorAll("button")].find(button => button.textContent?.includes(text))!;
  try {
    await act(async () => root.render(<QueryClientProvider client={client}><NewProjectForm companyId="company" onClose={vi.fn()} /></QueryClientProvider>));
    await settle();
    await act(async () => button("Browse").click());
    await settle();
    await act(async () => button("Game").click());
    await settle();
    expect(projectsApi.hostFolders).toHaveBeenLastCalledWith("company", "/Users/me/Game");
    await act(async () => button("Select this folder").click());
    await settle();
    expect(document.querySelector<HTMLInputElement>("#project-local-folder")!.value).toBe("/Users/me/Game");
  } finally { await act(async () => root.unmount()); container.remove(); client.clear(); }
});

it("creates a new folder in the picker without submitting the project form", async () => {
  vi.mocked(projectsApi.environmentOptions).mockResolvedValue({ groups: [], defaultEnvironmentId: null, error: null } as never);
  vi.mocked(instanceSettingsApi.getExperimental).mockResolvedValue({ enableManagedSandboxOnly: false } as never);
  vi.mocked(projectsApi.hostFolders).mockImplementation(async (_companyId, path) => ({
    path: path ?? "/Users/me", parent: "/Users", home: "/Users/me", isGitRepo: false, entries: [], truncated: false }));
  vi.mocked(projectsApi.createHostFolder).mockRejectedValueOnce(new Error("Name taken")).mockResolvedValue({ path: "/Users/me/New Game" });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const container = document.createElement("div"); document.body.appendChild(container); const root = createRoot(container);
  const settle = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
  const button = (text: string) => [...document.querySelectorAll("button")].find(button => button.textContent?.includes(text))!;
  const nameInput = () => document.querySelector<HTMLInputElement>('input[aria-label="Folder name"]');
  const submit = async () => { await act(async () => { nameInput()!.form!.requestSubmit(); }); await settle(); };
  try {
    await act(async () => root.render(<QueryClientProvider client={client}><NewProjectForm companyId="company" onClose={vi.fn()} /></QueryClientProvider>));
    await settle();
    await setInput(document.querySelector<HTMLInputElement>('input[aria-label="Project name"]')!, "Local project");
    await act(async () => button("Browse").click());
    await settle();
    await act(async () => document.querySelector<HTMLButtonElement>('button[aria-label="New folder"]')!.click());
    await setInput(nameInput()!, "New Game");
    await submit();
    expect(document.querySelector('[role="alert"]')).not.toBeNull();
    expect(nameInput()!.value).toBe("New Game");
    await submit();
    expect(projectsApi.createHostFolder).toHaveBeenLastCalledWith("company", "/Users/me", "New Game");
    expect(nameInput()).toBeNull();
    await act(async () => button("Select this folder").click());
    await settle();
    expect(document.querySelector<HTMLInputElement>("#project-local-folder")!.value).toBe("/Users/me/New Game");
    expect(projectsApi.create).not.toHaveBeenCalled();
  } finally { await act(async () => root.unmount()); container.remove(); client.clear(); }
});
