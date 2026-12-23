import type { IssueBlockerAttention } from "@paperclipai/shared";
import { describe, expect, it } from "vitest";
import { resolveTaskStatusPresentation, taskBoardStatus } from "./task-status-presentation";

describe("execution-backed task status", () => {
  it.each([
    ["todo", "Todo"],
    ["in_review", "In Review"],
    ["blocked", "Blocked"],
    ["monitoring", "Monitoring"],
    ["in_progress", "In Progress"],
  ])("uses server presentation %s for a task whose lifecycle is in_progress", (displayStatus, label) => {
    expect(resolveTaskStatusPresentation({ status: "in_progress", displayStatus })).toEqual({
      glyphStatus: displayStatus, label, ariaLabel: label,
    });
  });

  it("keeps external conversation waits idle after projection", () => {
    expect(resolveTaskStatusPresentation({ status: "in_progress", displayStatus: "in_review", externalConversationState: "waiting" }))
      .toEqual({ glyphStatus: "idle", label: "Idle", ariaLabel: "Idle" });
  });

  it.each(["done", "cancelled", "blocked", "in_review", "todo"])("preserves an optimistic %s transition over a stale display status", (status) => {
    expect(resolveTaskStatusPresentation({ status, displayStatus: "in_progress" }).glyphStatus).toBe(status);
  });

  it("preserves status when the server did not send a projection", () => {
    expect(resolveTaskStatusPresentation({ status: "in_progress" }).label).toBe("In Progress");
    expect(resolveTaskStatusPresentation({ status: "done" }).label).toBe("Done");
  });
});

describe("blocked task label", () => {
  const attention = (overrides: Partial<IssueBlockerAttention>): IssueBlockerAttention => ({
    state: "covered", reason: "active_dependency", unresolvedBlockerCount: 1, coveredBlockerCount: 1,
    stalledBlockerCount: 0, attentionBlockerCount: 0, sampleBlockerIdentifier: "LYI-55",
    sampleStalledBlockerIdentifier: null, ...overrides,
  });

  it.each([
    [{}, "Waiting · LYI-55"],
    [{ reason: "active_child" }, "Waiting · LYI-55"],
    [{ coveredBlockerCount: 3 }, "Waiting · LYI-55 +2"],
    [{ sampleBlockerIdentifier: null }, "Waiting"],
  ] as Array<[Partial<IssueBlockerAttention>, string]>)("reads as waiting while active work covers it: %o", (overrides, label) => {
    expect(resolveTaskStatusPresentation({ status: "blocked", blockerAttention: attention(overrides) }))
      .toMatchObject({ glyphStatus: "in_queue", label });
  });

  it.each([
    { state: "needs_attention", reason: "attention_required" },
    { state: "stalled", reason: "stalled_review" },
    { state: "none", reason: null },
  ] as Array<Partial<IssueBlockerAttention>>)("stays Blocked when nothing is moving it: %o", (overrides) => {
    expect(resolveTaskStatusPresentation({ status: "blocked", blockerAttention: attention(overrides) }))
      .toMatchObject({ glyphStatus: "blocked", label: "Blocked" });
  });
});

describe("task board lane", () => {
  const attention = { state: "covered" } as IssueBlockerAttention;

  it("moves a covered blocked task to the waiting lane", () => {
    expect(taskBoardStatus({ status: "blocked", blockerAttention: attention })).toBe("waiting");
    expect(resolveTaskStatusPresentation({ status: "waiting" })).toMatchObject({ glyphStatus: "in_queue", label: "Waiting" });
  });

  it("leaves every other task where its status puts it", () => {
    expect(taskBoardStatus({ status: "blocked" })).toBe("blocked");
    expect(taskBoardStatus({ status: "todo", blockerAttention: attention })).toBe("todo");
    expect(taskBoardStatus({ status: "in_progress", displayStatus: "monitoring" })).toBe("monitoring");
  });
});
