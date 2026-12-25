import { and, eq, inArray, isNotNull, isNull, or, sql, type SQL, type SQLWrapper } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { agents, heartbeatRuns, issueRecoveryActions, issues, type Db } from "@paperclipai/db";
import type { ProviderLimitPausedTask } from "@paperclipai/shared";
import { usageLimitFailureSql } from "./attention-provider-limits.js";
import { loadLatestAttemptRunIdsForIssues } from "./task-retry-eligibility.js";

const OPEN_STATUSES = ["todo", "in_progress", "in_review", "blocked"] as const;

const limited = (run: { errorCode: SQLWrapper; resultJson: SQLWrapper }) =>
  sql<boolean>`coalesce(${run.errorCode} = 'provider_quota' or ${usageLimitFailureSql({
    errorCode: run.errorCode, providerFailureCategory: sql`${run.resultJson}#>>'{providerFailure,category}'`,
  })}, false)`;

/**
 * Open tasks whose latest attempt stopped on the model provider's usage limit
 * and that the user may resume: the attempt failed on it, or a retry waits for
 * it. `observedRunId` is the attempt the task's Retry must name.
 */
export async function listProviderLimitPausedTasks(db: Db, input: {
  companyId: string; userId: string; readCondition: SQL;
}): Promise<ProviderLimitPausedTask[]> {
  const candidates = await db.select({ id: issues.id }).from(issues).where(and(
    eq(issues.companyId, input.companyId), inArray(issues.status, [...OPEN_STATUSES]),
    isNotNull(issues.assigneeAgentId), isNull(issues.hiddenAt),
    or(isNull(issues.responsibleUserId), eq(issues.responsibleUserId, input.userId)),
    // Only a conversation's own user may retry it.
    or(isNull(issues.conversationAgentId), eq(issues.conversationUserId, input.userId)),
    input.readCondition,
  ));
  const latest = await loadLatestAttemptRunIdsForIssues(db, input.companyId, candidates.map(row => row.id));
  if (!latest.size) return [];
  const issueByRun = new Map([...latest].map(([issueId, runId]) => [runId, issueId]));
  const source = alias(heartbeatRuns, "provider_limit_source_run");
  const runs = await db.select({ runId: heartbeatRuns.id, agentId: heartbeatRuns.agentId, status: heartbeatRuns.status,
    scheduledRetryAt: heartbeatRuns.scheduledRetryAt }).from(heartbeatRuns)
    .leftJoin(source, and(eq(source.id, heartbeatRuns.retryOfRunId), eq(source.companyId, input.companyId)))
    .where(and(eq(heartbeatRuns.companyId, input.companyId), inArray(heartbeatRuns.id, [...issueByRun.keys()]), or(
      and(inArray(heartbeatRuns.status, ["failed", "timed_out", "cancelled"]), limited(heartbeatRuns)),
      and(eq(heartbeatRuns.status, "scheduled_retry"),
        or(eq(heartbeatRuns.scheduledRetryReason, "provider_limit_wait"), limited(source))),
    )));
  if (!runs.length) return [];
  const issueIds = runs.map(run => issueByRun.get(run.runId)!);
  const [tasks, holds] = await Promise.all([
    db.select({ issueId: issues.id, identifier: issues.identifier, title: issues.title, assigneeAgentId: issues.assigneeAgentId,
      agentName: agents.name }).from(issues)
      .innerJoin(agents, and(eq(agents.id, issues.assigneeAgentId), eq(agents.companyId, input.companyId)))
      .where(and(eq(issues.companyId, input.companyId), inArray(issues.id, issueIds))),
    db.select({ runId: sql<string | null>`${issueRecoveryActions.evidence}->>'runId'`,
      resetAt: sql<string | null>`${issueRecoveryActions.evidence}->>'providerLimitResetAt'` }).from(issueRecoveryActions)
      .where(and(eq(issueRecoveryActions.companyId, input.companyId), eq(issueRecoveryActions.status, "active"),
        eq(issueRecoveryActions.cause, "native_provider_usage_limit"), inArray(issueRecoveryActions.sourceIssueId, issueIds))),
  ]);
  const taskById = new Map(tasks.map(task => [task.issueId, task]));
  const resetByRun = new Map(holds.map(hold => [hold.runId, hold.resetAt]));
  return runs.flatMap(run => {
    const task = taskById.get(issueByRun.get(run.runId)!);
    // Retry refuses an attempt made by a previous assignee.
    if (!task || task.assigneeAgentId !== run.agentId) return [];
    const reset = resetByRun.get(run.runId);
    const expectedAt = run.status === "scheduled_retry" ? run.scheduledRetryAt
      : reset && Number.isFinite(Date.parse(reset)) ? new Date(reset) : null;
    return [{ issueId: task.issueId, identifier: task.identifier, title: task.title, agentName: task.agentName,
      observedRunId: run.runId, expectedAt: expectedAt?.toISOString() ?? null }];
  }).sort((a, b) => (a.expectedAt ?? "").localeCompare(b.expectedAt ?? "") || a.issueId.localeCompare(b.issueId));
}
