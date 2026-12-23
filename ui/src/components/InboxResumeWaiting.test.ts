// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { Issue } from "@paperclipai/shared";
import { selectResumeWaitingIssues } from "./InboxResumeWaiting";

const issue = (id: string, patch: Partial<Issue>) =>
  ({ id, responsibleUserId: "me", activeRun: null, monitorNextCheckAt: null, ...patch }) as Issue;

describe("selectResumeWaitingIssues", () => {
  it("keeps my scheduled tasks that have no run, earliest first", () => {
    const result = selectResumeWaitingIssues([
      issue("later", { monitorNextCheckAt: new Date("2026-12-24T02:00:00Z") }),
      issue("sooner", { monitorNextCheckAt: new Date("2026-12-24T01:00:00Z") }),
      issue("unscheduled", {}),
      issue("running", { monitorNextCheckAt: new Date("2026-12-24T01:00:00Z"), activeRun: {} as Issue["activeRun"] }),
      issue("theirs", { monitorNextCheckAt: new Date("2026-12-24T01:00:00Z"), responsibleUserId: "other" }),
    ], "me");

    expect(result.map((row) => row.id)).toEqual(["sooner", "later"]);
  });
});
