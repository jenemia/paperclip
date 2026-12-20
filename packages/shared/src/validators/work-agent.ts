import { z } from "zod";
import { WORK_TEAM_CATEGORIES } from "../work-agent.js";

export const createWorkTeamSchema = z.object({
  name: z.string().trim().min(1).max(120),
  category: z.enum(WORK_TEAM_CATEGORIES).default("custom"),
  projectId: z.string().guid().optional().nullable(),
  description: z.string().trim().max(2000).optional().nullable(),
  templateKey: z.string().trim().max(80).optional().nullable(),
});
export type CreateWorkTeam = z.infer<typeof createWorkTeamSchema>;

export const updateWorkTeamSchema = createWorkTeamSchema.partial();
export type UpdateWorkTeam = z.infer<typeof updateWorkTeamSchema>;

export const addWorkTeamMemberSchema = z.object({
  agentId: z.string().guid(),
  roleLabel: z.string().trim().min(1).max(120),
  stageOrder: z.number().int().min(0).max(999).default(0),
});
export type AddWorkTeamMember = z.infer<typeof addWorkTeamMemberSchema>;

export const updateWorkTeamMemberSchema = z.object({
  roleLabel: z.string().trim().min(1).max(120).optional(),
  stageOrder: z.number().int().min(0).max(999).optional(),
});
export type UpdateWorkTeamMember = z.infer<typeof updateWorkTeamMemberSchema>;
