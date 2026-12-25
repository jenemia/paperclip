import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { agents, companies, costEvents, createDb, heartbeatRuns, issues } from "@paperclipai/db";
import { costService } from "../services/costs.js";
import { getEmbeddedPostgresTestSupport, startEmbeddedPostgresTestDatabase } from "./helpers/embedded-postgres.js";

const support = await getEmbeddedPostgresTestSupport();
const describeEmbeddedPostgres = support.supported ? describe : describe.skip;

describeEmbeddedPostgres("costService.byAgentTask", () => {
  let db!: ReturnType<typeof createDb>;
  let tempDb: Awaited<ReturnType<typeof startEmbeddedPostgresTestDatabase>> | null = null;

  beforeAll(async () => {
    tempDb = await startEmbeddedPostgresTestDatabase("paperclip-costs-by-agent-task-");
    db = createDb(tempDb.connectionString);
  }, 60_000);

  afterAll(async () => {
    if (db) await db.$client.end();
    await tempDb?.cleanup();
  });

  it("totals tokens per agent and task inside the window and company, without naming hidden tasks", async () => {
    const [companyId, otherCompanyId, agentId, otherAgentId, runA, runB, visibleId, hiddenId] = Array.from({ length: 8 }, () => randomUUID()) as [string, string, string, string, string, string, string, string];
    await db.insert(companies).values([
      { id: companyId, name: "Primary", issuePrefix: "PRM" },
      { id: otherCompanyId, name: "Foreign", issuePrefix: "FRN" },
    ]);
    await db.insert(agents).values([
      { id: agentId, companyId, name: "Builder", role: "engineer", adapterType: "process" },
      { id: otherAgentId, companyId: otherCompanyId, name: "Outsider", role: "engineer", adapterType: "process" },
    ]);
    await db.insert(issues).values([
      { id: visibleId, companyId, title: "Visible task", identifier: "PRM-1" },
      { id: hiddenId, companyId, title: "Secret task", identifier: "PRM-2", hiddenAt: new Date() },
    ]);
    await db.insert(heartbeatRuns).values([
      { id: runA, companyId, agentId, status: "succeeded" },
      { id: runB, companyId, agentId, status: "succeeded" },
    ]);

    const inside = new Date("2026-06-15T12:00:00.000Z");
    const event = {
      companyId, agentId, issueId: visibleId as string | null, heartbeatRunId: runA as string | null, receiptHash: "r" as string | null,
      provider: "anthropic", model: "claude", inputTokens: 100, cachedInputTokens: 1000, outputTokens: 10, costCents: 0, occurredAt: inside,
    };
    await db.insert(costEvents).values([
      event,
      event,
      { ...event, heartbeatRunId: runB },
      // Older Codex rows stored cache reads inside input.
      { ...event, heartbeatRunId: runB, receiptHash: null, provider: "openai", model: "gpt-5", inputTokens: 1005 },
      { ...event, issueId: hiddenId, inputTokens: 7, cachedInputTokens: 0, outputTokens: 0 },
      { ...event, issueId: null, heartbeatRunId: null, inputTokens: 3, cachedInputTokens: 0, outputTokens: 0 },
      { ...event, occurredAt: new Date("2026-06-13T12:00:00.000Z") },
      { ...event, companyId: otherCompanyId, agentId: otherAgentId, issueId: null, heartbeatRunId: null },
    ]);

    const rows = await costService(db).byAgentTask(companyId, {
      from: new Date("2026-06-15T00:00:00.000Z"),
      to: new Date("2026-06-16T00:00:00.000Z"),
    });

    expect(rows).toMatchObject([
      { agentName: "Builder", issueId: visibleId, issueIdentifier: "PRM-1", issueTitle: "Visible task", runCount: 2, inputTokens: 305, cachedInputTokens: 4000, outputTokens: 40 },
      { agentName: "Builder", issueId: null, issueTitle: null, runCount: 1, inputTokens: 7 },
      { agentName: "Builder", issueId: null, issueTitle: null, runCount: 0, inputTokens: 3 },
    ]);
    expect(JSON.stringify(rows)).not.toContain("Secret");
  });
});
