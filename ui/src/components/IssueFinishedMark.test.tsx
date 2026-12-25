// @vitest-environment node

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { formatDateTime } from "@/lib/utils";
import { IssueFinishedMark } from "./IssueFinishedMark";

const at = new Date("2026-12-25T05:43:00Z");
const render = (status: "done" | "cancelled" | "in_progress") =>
  renderToStaticMarkup(<IssueFinishedMark issue={{ status, completedAt: at, cancelledAt: at }} />);

describe("IssueFinishedMark", () => {
  it.each([["done", "Done"], ["cancelled", "Cancelled"]] as const)("names a %s task and when it ended", (status, label) => {
    const html = render(status);
    expect(html).toContain(label);
    expect(html).toContain(formatDateTime(at));
  });

  it("adds nothing to a task that is still going", () => {
    expect(render("in_progress")).toBe("");
  });
});
