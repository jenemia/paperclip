import { and, eq, sql } from "drizzle-orm";
import { heartbeatRuns, type agents, type Db } from "@paperclipai/db";
import { agentModelFallbackSchema, readAgentModelFallback, type AgentModelFallback } from "@paperclipai/shared";
import { DEFAULT_CODEX_LOCAL_BYPASS_APPROVALS_AND_SANDBOX } from "@paperclipai/adapter-codex-local";
import { parseObject } from "../../adapters/utils.js";
import { claimedAdapterType } from "../conversation-continuation.js";
import { isContextCompactionRun } from "../context-compaction.js";
import { readNativeReviewAssignmentContext } from "../native-runtime/native-review-participant.js";
import { PROVIDER_QUOTA_SCOPE_CONTEXT_KEY, type AgentProviderLimitCooldown } from "../native-runtime/native-startup-retry.js";

type Run = typeof heartbeatRuns.$inferSelect;
type Agent = typeof agents.$inferSelect;

/** Run context naming the fallback this run uses. Retries copy context, so it counts only for its own run. */
export const MODEL_FALLBACK_CONTEXT_KEY = "modelFallback";

/** Adapter-neutral settings a fallback on another harness keeps. Everything else belongs to the first harness. */
const PORTABLE_CONFIG_KEYS = [
  "cwd", "env", "timeoutSec", "graceSec", "promptTemplate", "bootstrapPromptTemplate", "paperclipSkillSync",
  "instructionsFilePath", "instructionsRootPath", "instructionsEntryFile", "instructionsBundleMode",
];

/** Where each harness keeps its thinking effort. A fallback on any other harness ignores the setting. */
const EFFORT_CONFIG_KEYS: Record<string, string> = { claude_local: "effort", codex_local: "modelReasoningEffort" };

export type RunModelFallback = AgentModelFallback & {
  runId: string;
  /** When the first model's allowance is expected back. */
  primaryResetAt: string;
};

/** The fallback this run was started on, or null when it uses the agent's own model. */
export function readRunModelFallback(run: Pick<Run, "id" | "contextSnapshot">): RunModelFallback | null {
  const saved = parseObject(parseObject(run.contextSnapshot)[MODEL_FALLBACK_CONTEXT_KEY]);
  if (saved.runId !== run.id || typeof saved.primaryResetAt !== "string") return null;
  const parsed = agentModelFallbackSchema.safeParse({ adapterType: saved.adapterType, model: saved.model, effort: saved.effort });
  return parsed.success ? { ...parsed.data, runId: run.id, primaryResetAt: saved.primaryResetAt } : null;
}

/** Whether a run that just hit its model's limit can continue at once on the agent's fallback. */
export function canContinueOnModelFallback(agent: Pick<Agent, "runtimeConfig">, run: Pick<Run, "id" | "contextSnapshot">): boolean {
  return readAgentModelFallback(agent.runtimeConfig) !== null && !usesConnectionPool(agent) && readRunModelFallback(run) === null;
}

/** The agent as the fallback run sees it. The saved agent never changes. */
export function applyModelFallback<T extends Pick<Agent, "adapterType" | "adapterConfig" | "runtimeConfig">>(agent: T, fallback: AgentModelFallback): T {
  const config = parseObject(agent.adapterConfig);
  if (fallback.adapterType === "same" || fallback.adapterType === agent.adapterType) {
    const effort = effortConfig(agent.adapterType, fallback);
    // The agent's own effort may sit under an alias that would win over the fallback's.
    const { effort: _effort, reasoningEffort: _reasoning, modelReasoningEffort: _modelReasoning, thinkingEffort: _thinking, ...rest } = config;
    return { ...agent, adapterConfig: { ...(effort ? rest : config), model: fallback.model, ...effort } };
  }
  // The first harness's account cannot sign in another provider; the fallback uses the host's own login.
  const { aiConnection: _aiConnection, ...runtimeConfig } = parseObject(agent.runtimeConfig);
  return {
    ...agent,
    adapterType: fallback.adapterType,
    adapterConfig: {
      ...Object.fromEntries(PORTABLE_CONFIG_KEYS.flatMap(key => config[key] === undefined ? [] : [[key, config[key]]])),
      model: fallback.model,
      ...effortConfig(fallback.adapterType, fallback),
      // The same unattended default a new Codex agent is created with.
      ...(fallback.adapterType === "codex_local"
        ? { dangerouslyBypassApprovalsAndSandbox: DEFAULT_CODEX_LOCAL_BYPASS_APPROVALS_AND_SANDBOX } : {}),
    },
    runtimeConfig,
  };
}

function effortConfig(adapterType: string, fallback: AgentModelFallback): Record<string, string> | null {
  const key = EFFORT_CONFIG_KEYS[adapterType];
  return key && fallback.effort ? { [key]: fallback.effort } : null;
}

/** Keeps the fallback's limits and successes apart from the first model's. */
export function modelFallbackQuotaScope(agent: Pick<Agent, "adapterType">, fallback: AgentModelFallback): string {
  return `model_fallback_${fallback.adapterType === "same" ? agent.adapterType : fallback.adapterType}`;
}

function usesConnectionPool(agent: Pick<Agent, "runtimeConfig">) {
  // A pool already moves work to another account by itself.
  return parseObject(parseObject(agent.runtimeConfig).aiConnection).mode === "router";
}

/** Work bound to the agent's own runner session cannot move to another harness. */
function requiresOwnHarness(context: Record<string, unknown>) {
  return isContextCompactionRun(context) || Boolean(context.goalControlRequestId) || context.resumeSessionGoalHeartbeat === true
    || Boolean(readNativeReviewAssignmentContext(context));
}

export function createModelFallbackSelection(db: Db, deps: {
  /** Null when the credential and quota the agent would use have allowance, or that is not known. */
  readCooldown: (run: Run, agent: Agent, quotaScope?: string) => Promise<{ cooldown: AgentProviderLimitCooldown; quotaScope: string | null } | null>;
  appendRunEvent: (run: Run, event: { eventType: string; stream: "system"; level: "info"; message: string; payload: Record<string, unknown> }) => Promise<unknown>;
}) {
  /**
   * Chooses the model for a claimed run before any workspace or provider work.
   * A resumed run keeps the choice recorded on it. When both models are out of
   * quota the run stays on the first one, and the provider limit wait holds it.
   */
  async function selectRunModel(run: Run, agent: Agent, options: { resumingAdmittedRun: boolean }): Promise<{ run: Run; agent: Agent }> {
    const claimed = claimedAdapterType(run);
    const recorded = readRunModelFallback(run);
    if (recorded) {
      const recordedAgent = applyModelFallback(agent, recorded);
      // A run claimed again from the queue names the agent's own harness, so it chooses again below.
      if (!claimed || claimed === recordedAgent.adapterType) return { run, agent: recordedAgent };
    }
    // The agent changed after this run was claimed; the caller refuses to start it.
    if (claimed && claimed !== agent.adapterType) return { run, agent };

    const original = parseObject(run.contextSnapshot);
    const inherited = Object.hasOwn(original, MODEL_FALLBACK_CONTEXT_KEY);
    const { [MODEL_FALLBACK_CONTEXT_KEY]: _inherited, ...context } = original;
    if (inherited) delete context[PROVIDER_QUOTA_SCOPE_CONTEXT_KEY];
    const candidate = { ...run, contextSnapshot: context };

    const fallback = options.resumingAdmittedRun || run.runtimeModeResolvedAt || usesConnectionPool(agent)
      ? null : readAgentModelFallback(agent.runtimeConfig);
    if (fallback) {
      const fallbackAgent = applyModelFallback(agent, fallback);
      const changesHarness = fallbackAgent.adapterType !== agent.adapterType;
      const primary = changesHarness && requiresOwnHarness(context) ? null : await deps.readCooldown(candidate, agent);
      const quotaScope = modelFallbackQuotaScope(agent, fallback);
      // A scoped limit (an Antigravity swarm) holds only that kind of work, which no other model serves.
      if (primary && primary.quotaScope === null && !await deps.readCooldown(candidate, fallbackAgent, quotaScope)) {
        const primaryResetAt = primary.cooldown.resetAt.toISOString();
        if (changesHarness) {
          // Another harness cannot resume the first one's provider session.
          delete context.resumeSessionParams;
          delete context.resumeSessionDisplayId;
        }
        const selected = await save(run, {
          ...context,
          [PROVIDER_QUOTA_SCOPE_CONTEXT_KEY]: quotaScope,
          [MODEL_FALLBACK_CONTEXT_KEY]: { ...fallback, runId: run.id, primaryResetAt } satisfies RunModelFallback,
        }, fallbackAgent.adapterType);
        await deps.appendRunEvent(selected, {
          eventType: "lifecycle", stream: "system", level: "info",
          message: `The agent's model is out of quota until ${primaryResetAt}; this run uses the fallback model ${fallback.model}`,
          payload: { modelFallback: { adapterType: fallbackAgent.adapterType, model: fallback.model,
            ...(fallback.effort ? { effort: fallback.effort } : {}), primaryResetAt,
            sourceRunId: primary.cooldown.sourceRunId } },
        }).catch(() => undefined);
        return { run: selected, agent: fallbackAgent };
      }
    }
    return { run: inherited ? await save(run, context, agent.adapterType) : run, agent };
  }

  /** Records the choice and the harness that will run, so recovery reads the harness actually used. */
  async function save(run: Run, contextSnapshot: Record<string, unknown>, adapterType: string): Promise<Run> {
    const [saved] = await db.update(heartbeatRuns).set({
      contextSnapshot,
      runnerProfileJson: sql`coalesce(${heartbeatRuns.runnerProfileJson}, '{}'::jsonb) || ${JSON.stringify({ adapterDispatch: { adapterType } })}::jsonb`,
      updatedAt: new Date(),
    }).where(and(eq(heartbeatRuns.companyId, run.companyId), eq(heartbeatRuns.id, run.id), eq(heartbeatRuns.status, "running"))).returning();
    if (!saved) throw new Error("Run stopped before its model was selected");
    return saved;
  }

  return { selectRunModel };
}
