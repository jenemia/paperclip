// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { CostByAgentTask } from "@paperclipai/shared";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { TokenComparisonCard } from "./TokenComparisonCard";

const byAgentTask = vi.hoisted(() => vi.fn());
vi.mock("../api/costs", () => ({ costsApi: { byAgentTask } }));
vi.mock("./AgentIdentity", () => ({ AgentIdentity: ({ agent }: { agent: { name: string } }) => <span>{agent.name}</span> }));
vi.mock("@/lib/router", () => ({ Link: ({ to, children }: { to: string; children: ReactNode }) => <a href={to}>{children}</a> }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function row(agent: string, task: number | null, inputTokens: number, cachedInputTokens = 0): CostByAgentTask {
  return {
    agentId: agent, agentName: agent, issueId: task === null ? null : `task-${task}`,
    issueIdentifier: task === null ? null : `T-${task}`, issueTitle: task === null ? null : `Title ${task}`,
    runCount: 1, inputTokens, cachedInputTokens, outputTokens: 0,
  };
}

let root: Root;
let host: HTMLElement;
let client: QueryClient;

beforeEach(() => {
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
afterEach(() => {
  act(() => root.unmount());
  client.clear();
  host.remove();
  byAgentTask.mockReset();
});

async function render() {
  await act(async () => {
    root.render(<QueryClientProvider client={client}><TokenComparisonCard companyId="c1" /></QueryClientProvider>);
  });
  await vi.waitFor(() => act(async () => { expect(host.textContent).not.toContain("Loading"); }));
}
const names = () => [...host.querySelectorAll("tbody th")].map((cell) => cell.textContent);
function click(label: string) {
  const button = [...host.querySelectorAll("button")].find((item) => (item.getAttribute("aria-label") ?? item.textContent) === label);
  act(() => button!.click());
}

it("asks for exactly the last 24 hours and ranks agents without cached input first", async () => {
  byAgentTask.mockResolvedValue([row("Ann", 1, 300), row("Bob", 1, 200, 9000), row("Bob", 2, 50)]);
  await render();
  const [companyId, from, to] = byAgentTask.mock.calls[0]!;
  expect(companyId).toBe("c1");
  expect(Date.parse(to) - Date.parse(from)).toBe(24 * 60 * 60 * 1000);
  expect(names()).toEqual(["Ann", "Bob"]);
  expect(host.querySelector("tbody tr")!.textContent).toContain("54.5%");

  click("With cache");
  expect(names()).toEqual(["Bob", "Ann"]);
});

it("breaks an agent down by task and a task down by agent", async () => {
  byAgentTask.mockResolvedValue([row("Ann", 1, 300), row("Bob", 1, 200), row("Bob", null, 50)]);
  await render();
  click("Show breakdown");
  expect(names()).toEqual(["Ann", "T-1Title 1", "Bob"]);
  expect(host.querySelector("tbody a")!.getAttribute("href")).toBe("/issues/T-1");

  click("By task");
  expect(names()).toEqual(["T-1Title 1", "No task"]);
  click("Show breakdown");
  expect(names()).toEqual(["T-1Title 1", "Ann", "Bob", "No task"]);
});

it("folds small tasks into one row that keeps the agent's total", async () => {
  byAgentTask.mockResolvedValue([80, 70, 60, 50, 40, 30, 20].map((tokens, index) => row("Ann", index + 1, tokens)));
  await render();
  click("Show breakdown");
  expect(names()).toHaveLength(7);
  const last = [...host.querySelectorAll("tbody tr")].at(-1)!;
  expect(last.textContent).toContain("Other tasks (2)");
  expect(last.textContent).toContain("50");
});

it("says when there is no usage and when loading fails", async () => {
  byAgentTask.mockResolvedValueOnce([]);
  await render();
  expect(host.textContent).toContain("No token usage in the last 24 hours.");
  byAgentTask.mockRejectedValueOnce(new Error("down"));
  client.clear();
  await act(async () => root.render(<QueryClientProvider client={client}><TokenComparisonCard key="again" companyId="c2" /></QueryClientProvider>));
  await vi.waitFor(() => act(async () => { expect(host.querySelector("[role=alert]")).not.toBeNull(); }));
});
