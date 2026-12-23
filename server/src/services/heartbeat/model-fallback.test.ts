import { describe, expect, it, vi } from "vitest";
import type { agents, Db, heartbeatRuns } from "@paperclipai/db";
import { agentRuntimeConfigSchema } from "@paperclipai/shared";
import { applyModelFallback, canContinueOnModelFallback, createModelFallbackSelection, readRunModelFallback } from "./model-fallback.js";

type Run = typeof heartbeatRuns.$inferSelect;
type Agent = typeof agents.$inferSelect;

const fallback = { adapterType: "claude_local", model: "second" } as const;
const makeAgent = (runtimeConfig: Record<string, unknown> = { modelFallback: fallback }) => ({
  id: "agent", companyId: "company", adapterType: "gemini_local", runtimeConfig,
  adapterConfig: { model: "first", engine: "acp", agentCommand: "agy acp", env: { A: "1" }, timeoutSec: 5 },
}) as unknown as Agent;
const makeRun = (contextSnapshot: Record<string, unknown> = {}) => ({
  id: "run", companyId: "company", agentId: "agent", status: "running", contextSnapshot, runnerProfileJson: null,
}) as unknown as Run;
const limit = { quotaScope: null, cooldown: { resetAt: new Date("2030-01-01T00:00:00.000Z"), sourceRunId: "source" } } as never;

function selection(readCooldown: (run: Run, agent: Agent, scope?: string) => Promise<never | null>) {
  let saved: Record<string, unknown> = {};
  const db = { update: () => ({ set: (patch: Record<string, unknown>) => { saved = patch;
    return { where: () => ({ returning: async () => [{ ...makeRun(), ...patch }] }) }; } }) } as unknown as Db;
  const update = vi.spyOn(db, "update");
  return { ...createModelFallbackSelection(db, { readCooldown, appendRunEvent: async () => undefined }), update, saved: () => saved };
}

describe("model fallback", () => {
  it("accepts only a harness, a model and an effort as the saved setting", () => {
    expect(agentRuntimeConfigSchema.safeParse({ modelFallback: fallback }).success).toBe(true);
    expect(agentRuntimeConfigSchema.safeParse({ modelFallback: { ...fallback, effort: "medium" } }).success).toBe(true);
    expect(agentRuntimeConfigSchema.safeParse({ modelFallback: { ...fallback, effort: "--flag" } }).success).toBe(false);
    expect(agentRuntimeConfigSchema.safeParse({ modelFallback: { ...fallback, command: "sh" } }).success).toBe(false);
    expect(agentRuntimeConfigSchema.safeParse({ modelFallback: { adapterType: "process", model: "x" } }).success).toBe(false);
  });

  it("drops the first harness's own settings and account when the harness changes", () => {
    const agent = makeAgent({ aiConnection: { provider: "google" }, modelFallback: fallback });
    expect(applyModelFallback(agent, fallback)).toMatchObject({ adapterType: "claude_local",
      adapterConfig: { model: "second", env: { A: "1" }, timeoutSec: 5 }, runtimeConfig: { modelFallback: fallback } });
    expect(applyModelFallback(agent, fallback).adapterConfig).not.toHaveProperty("agentCommand");
    expect(applyModelFallback(agent, fallback).runtimeConfig).not.toHaveProperty("aiConnection");
    expect(applyModelFallback(agent, { adapterType: "same", model: "second" })).toEqual({ ...agent, adapterConfig: { ...agent.adapterConfig as object, model: "second" } });
  });

  it("hands the fallback's effort to the harness that runs it", () => {
    expect(applyModelFallback(makeAgent(), { ...fallback, effort: "medium" }).adapterConfig).toMatchObject({ model: "second", effort: "medium" });
    expect(applyModelFallback(makeAgent(), { adapterType: "codex_local", model: "second", effort: "high" }).adapterConfig)
      .toMatchObject({ modelReasoningEffort: "high" });
    const claude = { ...makeAgent(), adapterType: "claude_local", adapterConfig: { model: "first", effort: "max", modelReasoningEffort: "max" } } as Agent;
    expect(applyModelFallback(claude, { adapterType: "same", model: "second", effort: "low" }).adapterConfig).toEqual({ model: "second", effort: "low" });
    expect(applyModelFallback(claude, { adapterType: "same", model: "second" }).adapterConfig).toEqual({ model: "second", effort: "max", modelReasoningEffort: "max" });
    const run = makeRun({ modelFallback: { ...fallback, effort: "medium", runId: "run", primaryResetAt: "2030-01-01T00:00:00.000Z" } });
    expect(readRunModelFallback(run)?.effort).toBe("medium");
  });

  it("uses the first model when it has quota and clears a choice copied from an earlier run", async () => {
    const chooser = selection(async () => null);
    const fresh = makeRun({ issueId: "issue" });
    expect(await chooser.selectRunModel(fresh, makeAgent(), { resumingAdmittedRun: false })).toEqual({ run: fresh, agent: makeAgent() });
    expect(chooser.update).not.toHaveBeenCalled();
    const copied = makeRun({ issueId: "issue", providerQuotaScope: "model_fallback_claude_local",
      modelFallback: { ...fallback, runId: "earlier", primaryResetAt: "2030-01-01T00:00:00.000Z" } });
    const selected = await chooser.selectRunModel(copied, makeAgent(), { resumingAdmittedRun: false });
    expect(selected.run.contextSnapshot).toEqual({ issueId: "issue" });
    expect(selected.agent.adapterType).toBe("gemini_local");
  });

  it("stays on the first model when both are out of quota", async () => {
    const chooser = selection(async () => limit);
    const selected = await chooser.selectRunModel(makeRun(), makeAgent(), { resumingAdmittedRun: false });
    expect(selected.agent.adapterType).toBe("gemini_local");
    expect(chooser.update).not.toHaveBeenCalled();
  });

  it("keeps the recorded choice when the same run resumes", async () => {
    const readCooldown = vi.fn(async () => null);
    const run = makeRun({ modelFallback: { ...fallback, runId: "run", primaryResetAt: "2030-01-01T00:00:00.000Z" } });
    const selected = await selection(readCooldown).selectRunModel(run, makeAgent({}), { resumingAdmittedRun: true });
    expect(selected.agent.adapterType).toBe("claude_local");
    expect(readCooldown).not.toHaveBeenCalled();
  });

  it("chooses again when the run was claimed again for the agent's own harness", async () => {
    const run = { ...makeRun({ modelFallback: { ...fallback, runId: "run", primaryResetAt: "2030-01-01T00:00:00.000Z" } }),
      runnerProfileJson: { adapterDispatch: { adapterType: "gemini_local" } } } as Run;
    const selected = await selection(async () => null).selectRunModel(run, makeAgent(), { resumingAdmittedRun: false });
    expect(selected.agent.adapterType).toBe("gemini_local");
    expect(selected.run.contextSnapshot).toEqual({});
  });

  it("leaves a run alone when the agent's harness changed after its claim", async () => {
    const chooser = selection(async () => limit);
    const run = { ...makeRun(), runnerProfileJson: { adapterDispatch: { adapterType: "codex_local" } } } as Run;
    expect((await chooser.selectRunModel(run, makeAgent(), { resumingAdmittedRun: false })).run).toBe(run);
    expect(chooser.update).not.toHaveBeenCalled();
  });

  it("continues at once only from the first model", () => {
    const onFallback = makeRun({ modelFallback: { ...fallback, runId: "run", primaryResetAt: "2030-01-01T00:00:00.000Z" } });
    expect(readRunModelFallback(onFallback)).toMatchObject(fallback);
    expect(canContinueOnModelFallback(makeAgent(), makeRun())).toBe(true);
    expect(canContinueOnModelFallback(makeAgent(), onFallback)).toBe(false);
    expect(canContinueOnModelFallback(makeAgent({}), makeRun())).toBe(false);
  });
});
