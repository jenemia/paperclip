import {
  AGENT_DEFAULT_MAX_CONCURRENT_RUNS,
  AGENT_MAX_CONCURRENT_RUNS_LIMIT,
  AGENT_MIN_CONCURRENT_RUNS_LIMIT,
  AGENT_SINGLE_RUN_RUNNER_PROVIDERS,
  type Agent,
} from "@paperclipai/shared";

export const AGENT_CONCURRENCY_MIN = AGENT_MIN_CONCURRENT_RUNS_LIMIT;
export const AGENT_CONCURRENCY_MAX = AGENT_MAX_CONCURRENT_RUNS_LIMIT;

export type AgentConcurrencyLimit =
  | { kind: "configurable" | "fixed"; value: number }
  | { kind: "unknown" };

/** The limit the server enforces for this agent (see `parseHeartbeatPolicy`). */
export function agentConcurrencyLimit(
  agent: Pick<Agent, "adapterType" | "adapterConfig" | "runtimeConfig">,
): AgentConcurrencyLimit {
  const adapterConfig = agent.adapterConfig ?? {};
  const runtimeConfig = agent.runtimeConfig ?? {};
  // A viewer without configuration access gets both configs emptied.
  if (!Object.keys(adapterConfig).length && !Object.keys(runtimeConfig).length) return { kind: "unknown" };
  if (agent.adapterType === "paperclip_runner"
    && AGENT_SINGLE_RUN_RUNNER_PROVIDERS.includes(String(adapterConfig.provider))) {
    return { kind: "fixed", value: 1 };
  }
  const configured = (runtimeConfig.heartbeat as Record<string, unknown> | undefined)?.maxConcurrentRuns;
  const value = typeof configured === "number" && Number.isFinite(configured)
    ? Math.floor(configured)
    : AGENT_DEFAULT_MAX_CONCURRENT_RUNS;
  return { kind: "configurable", value: Math.max(AGENT_CONCURRENCY_MIN, Math.min(AGENT_CONCURRENCY_MAX, value)) };
}

export function parseConcurrencyInput(input: string): number | null {
  const value = Number(input.trim());
  if (!input.trim() || !Number.isInteger(value)) return null;
  return value >= AGENT_CONCURRENCY_MIN && value <= AGENT_CONCURRENCY_MAX ? value : null;
}
