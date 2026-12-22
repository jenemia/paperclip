// @vitest-environment jsdom
import type { ReactNode } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { IssueThreadInteraction } from "@paperclipai/shared";
import { TaskChatInteractionCard } from "./TaskChatInteractionCard";

vi.mock("@/hooks/useCoordinatorWorkspaceEnabled", () => ({ useCoordinatorWorkspaceEnabled: () => ({ enabled: false }) }));
vi.mock("@/components/IssueThreadInteractionCard", () => ({ IssueThreadInteractionCard: () => null }));
vi.mock("./TaskChatCompactInteractionCard", () => ({ TaskChatCompactInteractionCard: () => null }));
vi.mock("./TaskChatPlanPreviewCard", () => ({ TaskChatPlanPreviewCard: () => null }));
vi.mock("@/components/MarkdownBody", () => ({ MarkdownBody: ({ children }: { children: ReactNode }) => children }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function review(target: Record<string, unknown> | null) {
  return {
    id: "review-1", issueId: "issue-1", kind: "request_confirmation", status: "pending",
    title: "Review plan revision 1", summary: "Review the plan before the agent starts the work.",
    payload: { version: 1, prompt: "Approve?", target },
  } as unknown as IssueThreadInteraction;
}

describe("pending plan review row", () => {
  let host: HTMLDivElement;
  let root: Root;
  beforeEach(() => { host = document.body.appendChild(document.createElement("div")); root = createRoot(host); });
  afterEach(() => { act(() => root.unmount()); host.remove(); window.location.hash = ""; });

  function row(interaction: IssueThreadInteraction, onReviewRequest = vi.fn()) {
    act(() => root.render(
      <TaskChatInteractionCard item={{ id: "i", kind: "interaction", interaction } as never}
        onReviewRequest={onReviewRequest} showPendingRequest />,
    ));
    return host.querySelector<HTMLElement>('[data-testid="task-chat-pending-request"]')!;
  }

  it("opens the plan and selects its controls", () => {
    const onReviewRequest = vi.fn();
    const link = row(review({ type: "issue_document", key: "plan", issueId: "issue-1", revisionNumber: 1 }), onReviewRequest);
    expect(link.getAttribute("href")).toBe("#document-plan");
    act(() => link.click());
    expect(onReviewRequest).toHaveBeenCalledWith("review-1");
  });

  it("keeps other requests, and another task's plan, as buttons", () => {
    expect(row(review(null)).tagName).toBe("BUTTON");
    expect(row(review({ type: "issue_document", key: "plan", issueId: "issue-2" })).tagName).toBe("BUTTON");
  });
});
