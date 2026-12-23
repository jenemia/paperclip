import { z } from "zod";

/** Harnesses a fallback may switch to. They run with this computer's own sign-in. */
export const AGENT_MODEL_FALLBACK_ADAPTER_TYPES = ["claude_local", "codex_local", "gemini_local"] as const;

/**
 * The second-choice model an agent uses while its own model is out of quota
 * (`runtimeConfig.modelFallback`). It names only a harness, a model and an effort: commands,
 * flags and credentials never come from here, so it cannot widen what the agent
 * may run. `adapterType: "same"` keeps the agent's harness, account and settings
 * and changes only the model, and the thinking effort when one is given.
 */
export const agentModelFallbackSchema = z.object({
  adapterType: z.enum(["same", ...AGENT_MODEL_FALLBACK_ADAPTER_TYPES]),
  model: z.string().trim().min(1).max(256),
  effort: z.enum(["minimal", "low", "medium", "high", "xhigh", "max", "ultra"]).optional(),
}).strict();

export type AgentModelFallback = z.infer<typeof agentModelFallbackSchema>;

export function readAgentModelFallback(runtimeConfig: unknown): AgentModelFallback | null {
  const saved = runtimeConfig && typeof runtimeConfig === "object"
    ? (runtimeConfig as Record<string, unknown>).modelFallback : undefined;
  const parsed = agentModelFallbackSchema.safeParse(saved);
  return parsed.success ? parsed.data : null;
}
