// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TaskCompletionStats } from "./TaskCompletionStats";

const getCostSummary = vi.hoisted(() => vi.fn());
vi.mock("@/api/issues", () => ({ issuesApi: { getCostSummary } }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const summary = {
  issueId: "issue-1", issueCount: 2, includeDescendants: true, costCents: 0,
  inputTokens: 1_000, cachedInputTokens: 2_000, outputTokens: 500, runCount: 3, runtimeMs: 125_000,
};

let cleanup: (() => void) | undefined;
afterEach(() => cleanup?.());

async function render() {
  const container = document.createElement("div");
  const root = createRoot(container);
  const client = new QueryClient();
  await act(async () => {
    root.render(<QueryClientProvider client={client}><TaskCompletionStats issueId="issue-1" /></QueryClientProvider>);
  });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 10)); });
  cleanup = () => { act(() => root.unmount()); client.clear(); };
  return container;
}

describe("TaskCompletionStats", () => {
  it("shows work time without waits and the token total", async () => {
    getCostSummary.mockResolvedValue(summary);
    const text = (await render()).textContent;
    expect(text).toContain("작업 시간 2m 5s (대기 제외)");
    expect(text).toContain("토큰 3.5k (입력 1.0k · 캐시 2.0k · 출력 500)");
    expect(text).toContain("하위 작업 1개 포함");
  });

  it("renders nothing for a task without runs or usage", async () => {
    getCostSummary.mockResolvedValue({ ...summary, inputTokens: 0, cachedInputTokens: 0, outputTokens: 0, runCount: 0 });
    expect((await render()).textContent).toBe("");
  });
});
