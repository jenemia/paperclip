// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { queryKeys } from "../lib/queryKeys";
import { AssigneeTitlePrefix } from "./AssigneeTitlePrefix";

function render(issue: { assigneeAgentId: string | null; assigneeUserId: string | null }) {
  const client = new QueryClient();
  client.setQueryData(queryKeys.agents.list("company-1"), [{ id: "agent-1", name: "총무리더" }]);
  client.setQueryData(queryKeys.access.companyUserDirectory("company-1"), {
    users: [{ principalId: "user-1", status: "active", user: { id: "user-1", name: "Sean", email: null, image: null } }],
  });
  return renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <AssigneeTitlePrefix issue={{ companyId: "company-1", ...issue }} />
    </QueryClientProvider>,
  );
}

describe("AssigneeTitlePrefix", () => {
  it("shows the assigned agent's name", () => {
    expect(render({ assigneeAgentId: "agent-1", assigneeUserId: null })).toContain("[총무리더]");
  });

  it("shows the assigned user's name", () => {
    expect(render({ assigneeAgentId: null, assigneeUserId: "user-1" })).toContain("[Sean]");
  });

  it("renders nothing without a known assignee", () => {
    expect(render({ assigneeAgentId: null, assigneeUserId: null })).toBe("");
    expect(render({ assigneeAgentId: "missing", assigneeUserId: null })).toBe("");
  });

  it("renders nothing without a query client", () => {
    expect(renderToStaticMarkup(
      <AssigneeTitlePrefix issue={{ companyId: "company-1", assigneeAgentId: "agent-1", assigneeUserId: null }} />,
    )).toBe("");
  });
});
