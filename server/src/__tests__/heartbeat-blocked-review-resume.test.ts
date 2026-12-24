import express from "express";
import request from "supertest";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  agents, authUsers, companies, companyMemberships, createDb, heartbeatRuns, issueExecutionDecisions,
  issueRelations, issues, nativeRunFinalizations,
} from "@paperclipai/db";
import { getEmbeddedPostgresTestSupport, startEmbeddedPostgresTestDatabase } from "./helpers/embedded-postgres.js";
import { heartbeatService } from "../services/heartbeat.ts";
import { issueRoutes } from "../routes/issues.js";
import { errorHandler } from "../middleware/index.js";

const mockAdapterExecute = vi.hoisted(() => vi.fn());

vi.mock("../adapters/index.ts", async () => {
  const actual = await vi.importActual<typeof import("../adapters/index.ts")>("../adapters/index.ts");
  return {
    ...actual,
    getServerAdapter: vi.fn(() => ({ supportsLocalAgentJwt: false, execute: mockAdapterExecute })),
  };
});

const support = await getEmbeddedPostgresTestSupport();
const describeEmbeddedPostgres = support.supported ? describe : describe.skip;
const result = { exitCode: 0, signal: null, timedOut: false, errorMessage: null, summary: "Reviewed.", provider: "test", model: "test-model" };

describeEmbeddedPostgres("blocked review resumed once its blockers resolve", () => {
  let db!: ReturnType<typeof createDb>;
  let heartbeat!: ReturnType<typeof heartbeatService>;
  let tempDb: Awaited<ReturnType<typeof startEmbeddedPostgresTestDatabase>> | null = null;

  beforeAll(async () => {
    tempDb = await startEmbeddedPostgresTestDatabase("paperclip-blocked-review-");
    db = createDb(tempDb.connectionString);
    await db.insert(authUsers).values({ id: "responsible-user", name: "Owner", email: "owner@example.test", createdAt: new Date(), updatedAt: new Date() });
    heartbeat = heartbeatService(db);
  }, 60_000);

  afterAll(async () => {
    await heartbeat?.drainActiveRunExecutions();
    await db?.$client.end();
    await tempDb?.cleanup();
  });

  async function seed(blockerStatus: "done" | "in_progress", issueStatus: "blocked" | "todo" | "in_progress" = "blocked") {
    const companyId = randomUUID(), reviewerId = randomUUID(), executorId = randomUUID();
    const issueId = randomUUID(), blockerId = randomUUID(), stageId = randomUUID();
    await db.insert(companies).values({ id: companyId, name: "Blocked review",
      issuePrefix: `B${companyId.replace(/-/g, "").slice(0, 6).toUpperCase()}`,
      requireBoardApprovalForNewAgents: false, defaultResponsibleUserId: "responsible-user" });
    await db.insert(companyMemberships).values({ companyId, principalType: "user", principalId: "responsible-user", status: "active", membershipRole: "member" });
    await db.insert(agents).values([reviewerId, executorId].map((id) => ({ id, companyId, name: id === reviewerId ? "Reviewer" : "Executor",
      role: "engineer", status: "active" as const, adapterType: "codex_local", adapterConfig: {}, permissions: {},
      runtimeConfig: { heartbeat: { wakeOnDemand: true, maxConcurrentRuns: 1 } } })));
    // Keep the executor's follow-up wake queued.
    await db.insert(heartbeatRuns).values({ companyId, agentId: executorId, status: "running", contextSnapshot: { issueId: randomUUID() } });
    await db.insert(issues).values([
      { id: blockerId, companyId, title: "Blocker", status: blockerStatus, responsibleUserId: "responsible-user" },
      { id: issueId, companyId, title: "Reviewed task", status: issueStatus, blockedTransitionAt: issueStatus === "blocked" ? new Date() : null,
        assigneeAgentId: reviewerId, responsibleUserId: "responsible-user",
        executionPolicy: { mode: "normal", commentRequired: true, stages: [{ id: stageId, type: "review", approvalsNeeded: 1,
          participants: [{ id: randomUUID(), type: "agent", agentId: reviewerId, userId: null }] }] },
        executionState: { status: "pending", currentStageId: stageId, currentStageIndex: 0, currentStageType: "review",
          currentParticipant: { type: "agent", agentId: reviewerId }, returnAssignee: { type: "agent", agentId: executorId },
          completedStageIds: [], lastDecisionId: null, lastDecisionOutcome: null } },
    ]);
    await db.insert(issueRelations).values({ companyId, issueId: blockerId, relatedIssueId: issueId, type: "blocks" });
    return { companyId, reviewerId, executorId, issueId };
  }

  const readIssue = (id: string) => db.select().from(issues).where(eq(issues.id, id)).then((rows) => rows[0]!);
  const wake = (agentId: string, issueId: string, wakeReason = "issue_blockers_resolved") => heartbeat.wakeup(agentId, {
    source: "automation", triggerDetail: "system", reason: wakeReason,
    payload: { issueId }, contextSnapshot: { issueId, wakeReason },
  });

  it.each([
    ["blocked", "issue_blockers_resolved", "done", "Approved.", "approved"],
    ["blocked", "issue_blockers_resolved", "in_progress", "Changes requested: the heading is missing.", "changes_requested"],
    // Execution recovery puts a blocked task back to todo before the reviewer runs again.
    ["todo", "issue_recovery_action_restored", "done", "Approved.", "approved"],
    // A recovered run keeps the wake reason of the review request it replaces.
    ["todo", "execution_review_requested", "done", "Approved.", "approved"],
    ["in_progress", "issue_continuation_needed", "done", "Approved.", "approved"],
  ] as const)("lets the reviewer of a %s task woken by %s record %s", async (issueStatus, wakeReason, status, comment, outcome) => {
    const { companyId, reviewerId, issueId } = await seed("done", issueStatus);
    let seen: { status: string; executionRunId: string | null; runId: string } | null = null;
    let response: { status: number; body: unknown } | null = null;
    mockAdapterExecute.mockReset();
    mockAdapterExecute.mockImplementation(async (input: { runId: string; agent: { id: string } }) => {
      if (input.agent.id !== reviewerId || response) return result;
      const issue = await readIssue(issueId);
      seen = { status: issue.status, executionRunId: issue.executionRunId, runId: input.runId };
      await db.update(heartbeatRuns).set({ runtimeMode: "native", nativeIssueId: issueId }).where(eq(heartbeatRuns.id, input.runId));
      await db.insert(nativeRunFinalizations).values({ companyId, issueId, runId: input.runId, phase: "observed" });
      const app = express();
      app.use(express.json());
      app.use((req, _res, next) => {
        req.actor = { type: "agent", agentId: reviewerId, companyId, runId: input.runId, source: "agent_jwt" };
        next();
      });
      app.use("/api", issueRoutes(db, {} as never));
      app.use(errorHandler);
      const res = await request(app).patch(`/api/issues/${issueId}`).send({ status, comment });
      response = { status: res.status, body: res.body };
      return result;
    });

    await wake(reviewerId, issueId, wakeReason);
    await vi.waitFor(() => expect(response).not.toBeNull(), { timeout: 30_000, interval: 100 });

    expect(seen).toMatchObject({ status: "in_review", executionRunId: seen!.runId });
    expect(response!.status, JSON.stringify(response!.body)).toBe(200);
    const decisions = await db.select().from(issueExecutionDecisions).where(eq(issueExecutionDecisions.issueId, issueId));
    expect(decisions).toMatchObject([{ outcome }]);
    expect((await readIssue(issueId)).executionState).toMatchObject({ lastDecisionOutcome: outcome });
  }, 60_000);

  it("leaves the task blocked while a blocker is unresolved", async () => {
    const { reviewerId, issueId } = await seed("in_progress");
    mockAdapterExecute.mockReset();
    mockAdapterExecute.mockResolvedValue(result);

    await wake(reviewerId, issueId);
    await heartbeat.drainActiveRunExecutions();

    expect(await readIssue(issueId)).toMatchObject({ status: "blocked" });
  }, 60_000);
});
