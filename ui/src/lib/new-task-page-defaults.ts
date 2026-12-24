import { projectRouteRef } from "./utils";

/** Default assignees by agent name, so they survive an agent being recreated. */
export const PROJECT_PAGE_ASSIGNEE_NAME = "PD";
export const DASHBOARD_ASSIGNEE_NAME = "총무리더";

export type NewTaskPage =
  | { kind: "project"; projectRef: string; assigneeName: string }
  | { kind: "dashboard"; assigneeName: string };

/** The page whose defaults a new task takes, or null to use the last selections. */
export function newTaskPageFromPath(pathname: string): NewTaskPage | null {
  const segments = pathname.split("/").filter(Boolean);
  // Board paths may start with a company prefix ("/LYI/projects/...").
  const [root, ref] = segments[0] === "projects" || segments[0] === "dashboard" ? segments : segments.slice(1);
  if (root === "dashboard") return { kind: "dashboard", assigneeName: DASHBOARD_ASSIGNEE_NAME };
  if (root !== "projects" || !ref) return null;
  let projectRef = ref;
  try { projectRef = decodeURIComponent(ref); } catch { /* keep the raw segment */ }
  return { kind: "project", projectRef, assigneeName: PROJECT_PAGE_ASSIGNEE_NAME };
}

export function findProjectByRouteRef<T extends { id: string; urlKey?: string | null; name?: string | null }>(
  projects: readonly T[],
  ref: string,
): T | undefined {
  return projects.find((project) => project.id === ref)
    ?? projects.find((project) => projectRouteRef(project) === ref || project.urlKey === ref);
}
