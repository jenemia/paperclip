// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { InboxLimitPaused } from "./InboxLimitPaused";

const api = vi.hoisted(() => ({ tasks: vi.fn(), retry: vi.fn() }));
vi.mock("@/api/attention", () => ({ attentionApi: { providerLimitTasks: api.tasks } }));
vi.mock("@/api/issues", () => ({ issuesApi: { retryTask: api.retry } }));
vi.mock("@/lib/router", async () => ({ Link: (await import("react-router-dom")).Link }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const task = (id: string) => ({ issueId: id, identifier: id, title: `Task ${id}`, agentName: "Editor",
  observedRunId: `run-${id}`, expectedAt: null });
let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  api.tasks.mockReset();
  api.retry.mockReset();
  container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); });

async function render() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => root.render(<QueryClientProvider client={client}><MemoryRouter>
    <InboxLimitPaused companyId="company" /></MemoryRouter></QueryClientProvider>));
}

it("resumes every paused task and keeps the one that was refused, with its reason", async () => {
  api.tasks.mockResolvedValueOnce([task("A-1"), task("A-2"), task("A-3")]).mockResolvedValue([task("A-2")]);
  api.retry.mockImplementation(async (id: string) => {
    if (id === "A-2") throw new Error("The agent is paused.");
    return { requestId: "request", accepted: true, stale: false, presentation: null };
  });
  await render();
  await vi.waitFor(() => expect(container.querySelectorAll("li")).toHaveLength(3));
  await act(async () => container.querySelector("button")!.click());
  await vi.waitFor(() => expect(container.querySelectorAll("li")).toHaveLength(1));

  expect(api.retry.mock.calls.map(([id, body]) => [id, body.observedRunId, body.ignoreProviderLimit]))
    .toEqual([["A-1", "run-A-1", true], ["A-2", "run-A-2", true], ["A-3", "run-A-3", true]]);
  expect(container.querySelector("[role=alert]")?.textContent).toBe("The agent is paused.");
  expect(container.querySelector("button")!.disabled).toBe(false);
});

it("shows nothing when no task is paused by the limit", async () => {
  api.tasks.mockResolvedValue([]);
  await render();
  await vi.waitFor(() => expect(api.tasks).toHaveBeenCalled());
  expect(container.textContent).toBe("");
});
