import express from "express";
import request from "supertest";
import { eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { agents, companies, createDb, heartbeatRuns, issueComments, agentWakeupRequests, authUsers, companyMemberships, issueExecutionDecisions, issues, nativeRunFinalizations } from "@paperclipai/db";
import { getEmbeddedPostgresTestSupport, startEmbeddedPostgresTestDatabase } from "./helpers/embedded-postgres.js";
import { issueRoutes } from "../routes/issues.js";
import { errorHandler } from "../middleware/index.js";

const support = await getEmbeddedPostgresTestSupport();
const describeEmbeddedPostgres = support.supported ? describe : describe.skip;

describeEmbeddedPostgres("native reviewer requesting changes", () => {
  let db!: ReturnType<typeof createDb>;
  let tempDb: Awaited<ReturnType<typeof startEmbeddedPostgresTestDatabase>> | null = null;

  beforeAll(async () => {
    tempDb = await startEmbeddedPostgresTestDatabase("paperclip-native-review-changes-");
    db = createDb(tempDb.connectionString);
  }, 60_000);

  afterAll(async () => tempDb?.cleanup());

  it("records the decision, returns the task to the executor and stops the reviewer run", async () => {
    const company = await db.insert(companies).values({
      name: "Review Co", issuePrefix: `RV${randomUUID().replaceAll("-", "").slice(0, 6).toUpperCase()}`,
    }).returning().then((rows) => rows[0]!);
    const [reviewer, executor] = await db.insert(agents).values(["Reviewer", "Executor"].map((name) => ({
      companyId: company.id, name, role: "engineer", status: "active" as const,
      adapterType: "process", adapterConfig: {}, runtimeConfig: {},
    }))).returning();
    const userId = `user-${randomUUID()}`;
    await db.insert(authUsers).values({ id: userId, name: "Owner", email: `${userId}@example.test`,
      emailVerified: true, createdAt: new Date(), updatedAt: new Date() });
    await db.insert(companyMemberships).values({ companyId: company.id, principalType: "user", principalId: userId,
      status: "active", membershipRole: "member" });
    // Keep the woken executor run queued; no provider is launched by this test.
    await db.update(agents).set({ runtimeConfig: { heartbeat: { maxConcurrentRuns: 1 } } }).where(eq(agents.id, executor!.id));
    await db.insert(heartbeatRuns).values({ companyId: company.id, agentId: executor!.id, status: "running",
      contextSnapshot: { issueId: randomUUID() } });
    const issueId = randomUUID(), runId = randomUUID(), stageId = randomUUID();
    await db.insert(heartbeatRuns).values({
      id: runId, companyId: company.id, agentId: reviewer!.id, status: "running",
      runtimeMode: "native", nativeIssueId: issueId, responsibleUserId: userId, contextSnapshot: { issueId },
    });
    await db.insert(issues).values({
      id: issueId, companyId: company.id, identifier: `${company.issuePrefix}-1`, title: "Reviewed task",
      status: "in_review", priority: "medium", responsibleUserId: userId, assigneeAgentId: reviewer!.id,
      checkoutRunId: runId, executionRunId: runId,
      executionPolicy: { mode: "normal", commentRequired: true, stages: [{ id: stageId, type: "review", approvalsNeeded: 1,
        participants: [{ id: randomUUID(), type: "agent", agentId: reviewer!.id, userId: null }] }] },
      executionState: {
        status: "pending", currentStageId: stageId, currentStageIndex: 0, currentStageType: "review",
        currentParticipant: { type: "agent", agentId: reviewer!.id },
        returnAssignee: { type: "agent", agentId: executor!.id },
        completedStageIds: [], lastDecisionId: null, lastDecisionOutcome: null,
      },
    });
    await db.insert(nativeRunFinalizations).values({ companyId: company.id, issueId, runId, phase: "observed" });
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      req.actor = { type: "agent", agentId: reviewer!.id, companyId: company.id, runId, source: "agent_jwt" };
      next();
    });
    app.use("/api", issueRoutes(db, {} as never));
    app.use(errorHandler);

    const res = await request(app).patch(`/api/issues/${issueId}`)
      .send({ status: "in_progress", comment: "Changes requested: the heading is missing." });

    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const issue = await db.select().from(issues).where(eq(issues.id, issueId)).then((rows) => rows[0]!);
    expect(issue).toMatchObject({ status: "in_progress", assigneeAgentId: executor!.id });
    expect(issue.executionRunId).not.toBe(runId);
    expect(issue.executionState).toMatchObject({ status: "changes_requested" });
    const decisions = await db.select().from(issueExecutionDecisions).where(eq(issueExecutionDecisions.issueId, issueId));
    expect(decisions).toMatchObject([{ outcome: "changes_requested", createdByRunId: runId }]);
    const comments = await db.select().from(issueComments).where(eq(issueComments.issueId, issueId));
    expect(comments.map((c) => c.body)).toContain("Changes requested: the heading is missing.");
    const run = await db.select().from(heartbeatRuns).where(eq(heartbeatRuns.id, runId)).then((rows) => rows[0]!);
    expect(run).toMatchObject({ status: "cancelled", errorCode: "issue_reassigned" });
    await expect.poll(async () => (await db.select().from(heartbeatRuns).where(eq(heartbeatRuns.agentId, executor!.id)))
      .map((r) => r.contextSnapshot?.wakeReason), { timeout: 10_000 }).toContain("execution_changes_requested");
  }, 60_000);
});
