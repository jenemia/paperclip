import type { CostByAgentTask } from "@paperclipai/shared";

export type TokenGrouping = "agent" | "task";

export interface TokenUsage {
  inputTokens: number;
  cachedInputTokens: number;
  outputTokens: number;
  runCount: number;
}

export interface TokenGroup extends TokenUsage {
  key: string;
  /** Any ledger row of this group, for its agent or task labels. */
  source: CostByAgentTask;
  children: TokenGroup[];
}

const NONE = "none";

export function tokenTotal(usage: TokenUsage, includeCached: boolean): number {
  return usage.inputTokens + usage.outputTokens + (includeCached ? usage.cachedInputTokens : 0);
}

export function sumTokenUsage(rows: readonly TokenUsage[]): TokenUsage {
  const total = { inputTokens: 0, cachedInputTokens: 0, outputTokens: 0, runCount: 0 };
  for (const row of rows) {
    total.inputTokens += row.inputTokens;
    total.cachedInputTokens += row.cachedInputTokens;
    total.outputTokens += row.outputTokens;
    total.runCount += row.runCount;
  }
  return total;
}

function groupRows(rows: readonly CostByAgentTask[], by: TokenGrouping, includeCached: boolean, nested: boolean): TokenGroup[] {
  const buckets = new Map<string, CostByAgentTask[]>();
  for (const row of rows) {
    const key = (by === "agent" ? row.agentId : row.issueId) ?? NONE;
    const bucket = buckets.get(key);
    if (bucket) bucket.push(row);
    else buckets.set(key, [row]);
  }
  return [...buckets].map(([key, bucket]) => ({
    key,
    source: bucket[0]!,
    ...sumTokenUsage(bucket),
    children: nested ? groupRows(bucket, by === "agent" ? "task" : "agent", includeCached, false) : [],
  })).sort((a, b) => tokenTotal(b, includeCached) - tokenTotal(a, includeCached));
}

/** Groups agent and task pairs by one side, with the other side nested, largest first. */
export function buildTokenGroups(rows: readonly CostByAgentTask[], by: TokenGrouping, includeCached: boolean): TokenGroup[] {
  return groupRows(rows, by, includeCached, true);
}
