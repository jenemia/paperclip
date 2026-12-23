import type { Issue } from "@paperclipai/shared";
import { describe, expect, it } from "vitest";
import { resolveKanbanTargetStatus } from "./KanbanBoard";

describe("waiting lane drop target", () => {
  const waiting = { id: "a", status: "blocked", blockerAttention: { state: "covered" } } as Issue;
  const stuck = { id: "b", status: "blocked", blockerAttention: { state: "needs_attention" } } as Issue;

  it("never changes status by dropping on the waiting lane or a card in it", () => {
    expect(resolveKanbanTargetStatus("waiting", [waiting, stuck])).toBeNull();
    expect(resolveKanbanTargetStatus("a", [waiting, stuck])).toBeNull();
  });

  it("still accepts drops on the blocked lane", () => {
    expect(resolveKanbanTargetStatus("blocked", [waiting, stuck])).toBe("blocked");
    expect(resolveKanbanTargetStatus("b", [waiting, stuck])).toBe("blocked");
  });
});
