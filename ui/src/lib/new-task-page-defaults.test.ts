import { describe, expect, it } from "vitest";
import { findProjectByRouteRef, newTaskPageFromPath } from "./new-task-page-defaults";

describe("newTaskPageFromPath", () => {
  it.each([
    ["/LYI/projects/murim/issues", "murim"],
    ["/projects/murim", "murim"],
    ["/LYI/projects/%EB%AC%B4%EB%A6%BC", "무림"],
  ])("reads the project from %s", (path, projectRef) => {
    expect(newTaskPageFromPath(path)).toMatchObject({ kind: "project", projectRef, assigneeName: "PD" });
  });

  it.each(["/LYI/dashboard", "/dashboard/live"])("recognizes the dashboard at %s", (path) => {
    expect(newTaskPageFromPath(path)).toMatchObject({ kind: "dashboard", assigneeName: "총무리더" });
  });

  it.each(["/", "/LYI/projects", "/LYI/issues", "/LYI/agents/dashboard"])("has no page defaults at %s", (path) => {
    expect(newTaskPageFromPath(path)).toBeNull();
  });
});

it("finds a project by id or URL key", () => {
  const projects = [{ id: "p1", name: "Murim", urlKey: "murim" }, { id: "p2", name: "무림", urlKey: "p2-key" }];
  expect(findProjectByRouteRef(projects, "murim")?.id).toBe("p1");
  expect(findProjectByRouteRef(projects, "p2")?.id).toBe("p2");
  expect(findProjectByRouteRef(projects, "p2-key")?.id).toBe("p2");
  expect(findProjectByRouteRef(projects, "missing")).toBeUndefined();
});
