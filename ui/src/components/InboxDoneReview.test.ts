// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { Issue } from "@paperclipai/shared";
import { selectDoneReviewIssues } from "./InboxDoneReview";

const issue = (id: string, patch: Partial<Issue> = {}) =>
  ({
    id,
    status: "done",
    parentId: null,
    responsibleUserId: "me",
    createdByUserId: null,
    completedAt: new Date("2026-12-25T00:00:00Z"),
    ...patch,
  }) as Issue;

describe("selectDoneReviewIssues", () => {
  it("keeps my unconfirmed finished top-level tasks, latest first", () => {
    const result = selectDoneReviewIssues([
      issue("older", { completedAt: new Date("2026-12-20T00:00:00Z") }),
      issue("newer"),
      issue("created-by-me", { responsibleUserId: null, createdByUserId: "me", completedAt: new Date("2026-12-22T00:00:00Z") }),
      issue("subtask", { parentId: "newer" }),
      issue("theirs", { responsibleUserId: "other" }),
      issue("open", { status: "in_review" }),
      issue("before-start", { completedAt: new Date("2026-12-01T00:00:00Z") }),
      issue("confirmed"),
    ], "me", new Set(["confirmed"]));

    expect(result.map((row) => row.id)).toEqual(["newer", "created-by-me", "older"]);
  });
});
