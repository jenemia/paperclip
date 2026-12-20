import {
  buildWorkAgentInstructions,
  thinkingDifficultyAdapterConfig,
  thinkingDifficultySupported,
  workAgentRoleTemplate,
  type ThinkingDifficulty,
  type WorkAgentMetadata,
  type WorkAgentTriggerKind,
} from "@paperclipai/shared";
import { agentsApi } from "@/api/agents";
import { routinesApi } from "@/api/routines";
import { buildNewAgentRuntimeConfig } from "@/lib/new-agent-runtime-config";
import { resolveWireAdapterSelection } from "../new-agent/agent-basics-config";

export interface CreateWorkAgentInput {
  companyId: string;
  name: string;
  templateKey: string;
  roleDescription?: string;
  triggerKind: WorkAgentTriggerKind;
  adapterType: string;
  model?: string;
  difficulty: ThinkingDifficulty;
  teamId?: string | null;
  teamName?: string | null;
  category?: string | null;
  projectId?: string | null;
  cronExpression?: string;
}

/**
 * Create a work agent through the existing agent API.
 * Schedule/external-event triggers also create a routine (schedule or
 * webhook trigger) assigned to the agent. Manual/pipeline-handoff triggers
 * rely on assignment wake-ups; the choice is recorded in metadata.
 */
export async function createWorkAgent(input: CreateWorkAgentInput) {
  const template = workAgentRoleTemplate(input.templateKey);
  const roleDescription = input.roleDescription ?? template.roleDescription;
  const wire = resolveWireAdapterSelection(input.adapterType, false);
  const difficultyConfig = thinkingDifficultySupported(input.adapterType)
    ? thinkingDifficultyAdapterConfig(input.adapterType, input.difficulty)
    : null;
  const metadata: { workAgent: WorkAgentMetadata } = {
    workAgent: {
      triggerKind: input.triggerKind,
      templateKey: input.templateKey,
      difficulty: input.difficulty,
      teamId: input.teamId ?? null,
      category: input.category ?? null,
      routineId: null,
    },
  };
  const agent = await agentsApi.create(input.companyId, {
    name: input.name,
    role: "general",
    title: template.label,
    adapterType: wire.nextAdapter,
    adapterConfig: {
      ...wire.adapterConfig,
      ...(input.model ? { model: input.model } : {}),
      ...(difficultyConfig ?? {}),
    },
    instructionsBundle: {
      entryFile: "AGENTS.md",
      files: {
        "AGENTS.md": buildWorkAgentInstructions({
          name: input.name,
          templateKey: input.templateKey,
          roleDescription,
          triggerKind: input.triggerKind,
          teamName: input.teamName ?? null,
          category: input.category ?? null,
        }),
      },
    },
    runtimeConfig: buildNewAgentRuntimeConfig({ heartbeatEnabled: false }),
    metadata,
  });

  if (input.triggerKind === "schedule" || input.triggerKind === "external_event") {
    const routine = await routinesApi.create(input.companyId, {
      title: `${input.name} ${input.triggerKind === "schedule" ? "정기 실행" : "외부 이벤트"}`,
      description: roleDescription,
      assigneeAgentId: agent.id,
      projectId: input.projectId ?? null,
      status: "active",
    });
    await routinesApi.createTrigger(
      routine.id,
      input.triggerKind === "schedule"
        ? {
            kind: "schedule",
            cronExpression: input.cronExpression?.trim() || "0 9 * * 1-5",
            timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
            enabled: true,
          }
        : { kind: "webhook", enabled: true },
    );
    metadata.workAgent.routineId = routine.id;
    await agentsApi.update(agent.id, { metadata }, input.companyId);
  }
  return agent;
}
