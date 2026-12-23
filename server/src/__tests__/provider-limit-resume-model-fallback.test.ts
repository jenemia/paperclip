import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { agents, authUsers, companies, companyMemberships, createDb, heartbeatRuns, issueRecoveryActions, issues } from "@paperclipai/db";
import { agentProviderLimitCooldown } from "../services/native-runtime/native-startup-retry.js";
import { planProviderLimitResume, requestProviderLimitResumeRetry } from "../services/native-runtime/provider-limit-resume.js";
import { recoveryPostgresSupport, startRecoveryPostgres } from "./helpers/recovery-postgres.js";

const describePostgres = recoveryPostgresSupport.supported ? describe : describe.skip;
if (!recoveryPostgresSupport.supported) console.warn(`Skipping provider limit fallback tests: ${recoveryPostgresSupport.reason}`);

describePostgres("a runner task held by a usage limit", () => {
  let temporary: Awaited<ReturnType<typeof startRecoveryPostgres>>;
  let db: ReturnType<typeof createDb>;

  beforeAll(async () => {
    temporary = await startRecoveryPostgres("limit-fallback-");
    db = createDb(temporary.connectionString);
  }, 60_000);

  afterAll(async () => {
    await db?.$client.end({ timeout: 0 });
    await temporary?.cleanup();
  });

  async function resume(runtimeConfig: Record<string, unknown>, onFallback = false, reportsReset = true) {
    const companyId = randomUUID(), agentId = randomUUID(), issueId = randomUUID(), runId = randomUUID(), actionId = randomUUID();
    const userId = `user-${companyId}`, now = new Date(), resetAt = new Date(now.getTime() + 60 * 60_000);
    await db.insert(authUsers).values({ id: userId, name: "User", email: `${userId}@example.test`, createdAt: now, updatedAt: now });
    await db.insert(companies).values({ id: companyId, name: "Fixture", issuePrefix: `F${companyId.slice(0, 6)}` });
    await db.insert(companyMemberships).values({ companyId, principalId: userId, principalType: "user", status: "active", membershipRole: "member" });
    await db.insert(agents).values({ id: agentId, companyId, name: "Agent", adapterType: "paperclip_runner", status: "idle", adapterConfig: {}, runtimeConfig });
    await db.insert(issues).values({ id: issueId, companyId, title: "Task", status: "in_progress", assigneeAgentId: agentId, responsibleUserId: userId, issueNumber: 1 });
    await db.insert(heartbeatRuns).values({ id: runId, companyId, agentId, status: "failed", runtimeMode: "native", responsibleUserId: userId,
      invocationSource: "automation", triggerDetail: "system", errorCode: "native_provider_usage_limit", startedAt: now, finishedAt: now,
      contextSnapshot: { issueId, ...(onFallback ? { modelFallback: { adapterType: "same", model: "second", runId, primaryResetAt: resetAt.toISOString() } } : {}) },
      resultJson: { providerFailure: { schema: "paperclip.provider-failure.v1", provider: "anthropic", phase: "startup", category: "quota_exhausted",
        retryability: "unknown", message: "Usage limit reached", ...(reportsReset ? { retryAt: resetAt.toISOString() } : {}) } } });
    await db.insert(issueRecoveryActions).values({ id: actionId, companyId, sourceIssueId: issueId, kind: "active_run_watchdog", ownerType: "board",
      cause: "native_provider_usage_limit", fingerprint: `limit:${runId}`, evidence: { runId }, nextAction: "Wait" });
    const cooldown = (countUnreportedExhaustion?: boolean) => agentProviderLimitCooldown(db, {
      companyId, agentId, credential: { kind: "host" }, countUnreportedExhaustion, now: new Date() });
    const plan = await planProviderLimitResume(db, runId, { observedAt: now, failure: { schema: "paperclip.provider-failure.v1",
      provider: "anthropic", phase: "startup", category: "quota_exhausted", retryability: "requires_action", message: "No credits" } });
    return { outcome: await requestProviderLimitResumeRetry(db, { companyId, actionId }), resetAt, plan, cooldown, runId };
  }

  const modelFallback = { adapterType: "claude_local", model: "second" };

  it("waits for the reset without a fallback model, or when the fallback itself is limited", async () => {
    const plain = await resume({});
    expect(plain.outcome).toEqual({ requested: false, waitUntil: plain.resetAt });
    const limitedFallback = await resume({ modelFallback }, true);
    expect(limitedFallback.outcome).toEqual({ requested: false, waitUntil: limitedFallback.resetAt });
  });

  it("asks for the retry at once when a fallback model can continue", async () => {
    expect((await resume({ modelFallback })).outcome).toMatchObject({ requested: true });
  });

  it("moves to the fallback when an exhausted account names no reset", async () => {
    const fallback = await resume({ modelFallback }, false, false);
    expect(fallback.outcome).toMatchObject({ requested: true });
    expect(fallback.plan).toMatchObject({ automatic: true, resetAt: null, onFallback: true });
    // Only the model choice counts it; work is never held for a reset nobody named.
    expect(await fallback.cooldown()).toBeNull();
    expect(await fallback.cooldown(true)).toMatchObject({ resetReported: false, sourceRunId: fallback.runId });
  });

  it("leaves an exhausted account without a reset to a person when there is no fallback", async () => {
    const plain = await resume({}, false, false);
    expect(plain.outcome).toEqual({ requested: false, reason: "reset_unknown" });
    expect(plain.plan).toEqual({ automatic: false, resetAt: null });
  });
});
