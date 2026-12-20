import { Router, type Request } from "express";
import { and, asc, eq, inArray } from "drizzle-orm";
import {
  agents,
  projects,
  workTeamMembers,
  workTeams,
  type Db,
} from "@paperclipai/db";
import {
  addWorkTeamMemberSchema,
  createWorkTeamSchema,
  updateWorkTeamMemberSchema,
  updateWorkTeamSchema,
  type WorkTeam,
} from "@paperclipai/shared";
import { validate } from "../middleware/validate.js";
import { logActivity } from "../services/index.js";
import { assertCompanyAccess, getActorInfo } from "./authz.js";
import { badRequest, notFound } from "../errors.js";

/**
 * Fork feature: work teams.
 *
 * Teams group agents per project and/or work category (coding, blog
 * publishing, marketing, ...). Members carry a role label and a pipeline
 * stage order. Company-scoped like every other domain entity.
 */
export function workTeamRoutes(db: Db) {
  const router = Router();

  async function loadTeam(companyId: string, teamId: string): Promise<WorkTeam | null> {
    const [team] = await db
      .select()
      .from(workTeams)
      .where(and(eq(workTeams.id, teamId), eq(workTeams.companyId, companyId)))
      .limit(1);
    if (!team) return null;
    return serializeTeam(team, await loadMembers([team.id]));
  }

  async function loadMembers(teamIds: string[]) {
    if (teamIds.length === 0) return [];
    const rows = await db
      .select({
        id: workTeamMembers.id,
        teamId: workTeamMembers.teamId,
        agentId: workTeamMembers.agentId,
        agentName: agents.name,
        roleLabel: workTeamMembers.roleLabel,
        stageOrder: workTeamMembers.stageOrder,
        createdAt: workTeamMembers.createdAt,
      })
      .from(workTeamMembers)
      .leftJoin(agents, eq(agents.id, workTeamMembers.agentId))
      .where(inArray(workTeamMembers.teamId, teamIds))
      .orderBy(asc(workTeamMembers.stageOrder), asc(workTeamMembers.createdAt));
    return rows.map((row) => ({
      ...row,
      createdAt: row.createdAt.toISOString(),
    }));
  }

  function serializeTeam(
    team: typeof workTeams.$inferSelect,
    members: Awaited<ReturnType<typeof loadMembers>>,
  ): WorkTeam {
    return {
      id: team.id,
      companyId: team.companyId,
      projectId: team.projectId,
      name: team.name,
      category: team.category,
      description: team.description,
      templateKey: team.templateKey,
      createdAt: team.createdAt.toISOString(),
      updatedAt: team.updatedAt.toISOString(),
      members: members.filter((member) => member.teamId === team.id),
    };
  }

  async function assertProjectInCompany(companyId: string, projectId: string | null | undefined) {
    if (!projectId) return;
    const [project] = await db
      .select({ id: projects.id })
      .from(projects)
      .where(and(eq(projects.id, projectId), eq(projects.companyId, companyId)))
      .limit(1);
    if (!project) throw badRequest("Project does not belong to this company");
  }

  async function audit(
    req: Request,
    companyId: string,
    action: string,
    teamId: string,
    details?: Record<string, unknown>,
  ) {
    const actor = getActorInfo(req);
    await logActivity(db, {
      companyId,
      actorType: actor.actorType,
      actorId: actor.actorId,
      agentId: actor.agentId,
      runId: actor.runId,
      agentApiKeyId: actor.agentApiKeyId,
      action,
      entityType: "work_team",
      entityId: teamId,
      details: details ?? null,
    });
  }

  router.get("/companies/:companyId/work-teams", async (req, res) => {
    const companyId = req.params.companyId as string;
    assertCompanyAccess(req, companyId);
    const projectId = typeof req.query.projectId === "string" ? req.query.projectId : null;
    const category = typeof req.query.category === "string" ? req.query.category : null;
    const conditions = [eq(workTeams.companyId, companyId)];
    if (projectId) conditions.push(eq(workTeams.projectId, projectId));
    if (category) conditions.push(eq(workTeams.category, category));
    const teams = await db
      .select()
      .from(workTeams)
      .where(and(...conditions))
      .orderBy(asc(workTeams.createdAt));
    const members = await loadMembers(teams.map((team) => team.id));
    res.json(teams.map((team) => serializeTeam(team, members)));
  });

  router.post(
    "/companies/:companyId/work-teams",
    validate(createWorkTeamSchema),
    async (req, res) => {
      const companyId = req.params.companyId as string;
      assertCompanyAccess(req, companyId);
      await assertProjectInCompany(companyId, req.body.projectId);
      const [team] = await db
        .insert(workTeams)
        .values({
          companyId,
          projectId: req.body.projectId ?? null,
          name: req.body.name,
          category: req.body.category,
          description: req.body.description ?? null,
          templateKey: req.body.templateKey ?? null,
        })
        .returning();
      await audit(req, companyId, "work_team.created", team.id, {
        name: team.name,
        category: team.category,
        projectId: team.projectId,
      });
      res.status(201).json(serializeTeam(team, []));
    },
  );

  router.patch(
    "/companies/:companyId/work-teams/:teamId",
    validate(updateWorkTeamSchema),
    async (req, res) => {
      const companyId = req.params.companyId as string;
      assertCompanyAccess(req, companyId);
      await assertProjectInCompany(companyId, req.body.projectId);
      const [team] = await db
        .update(workTeams)
        .set({ ...req.body, updatedAt: new Date() })
        .where(and(eq(workTeams.id, req.params.teamId as string), eq(workTeams.companyId, companyId)))
        .returning();
      if (!team) throw notFound("Work team not found");
      await audit(req, companyId, "work_team.updated", team.id, { ...req.body });
      res.json(serializeTeam(team, await loadMembers([team.id])));
    },
  );

  router.delete("/companies/:companyId/work-teams/:teamId", async (req, res) => {
    const companyId = req.params.companyId as string;
    assertCompanyAccess(req, companyId);
    const [team] = await db
      .delete(workTeams)
      .where(and(eq(workTeams.id, req.params.teamId as string), eq(workTeams.companyId, companyId)))
      .returning();
    if (!team) throw notFound("Work team not found");
    await audit(req, companyId, "work_team.deleted", team.id, { name: team.name });
    res.status(204).send();
  });

  router.post(
    "/companies/:companyId/work-teams/:teamId/members",
    validate(addWorkTeamMemberSchema),
    async (req, res) => {
      const companyId = req.params.companyId as string;
      assertCompanyAccess(req, companyId);
      const team = await loadTeam(companyId, req.params.teamId as string);
      if (!team) throw notFound("Work team not found");
      const [agent] = await db
        .select({ id: agents.id })
        .from(agents)
        .where(and(eq(agents.id, req.body.agentId), eq(agents.companyId, companyId)))
        .limit(1);
      if (!agent) throw badRequest("Agent does not belong to this company");
      await db
        .insert(workTeamMembers)
        .values({
          teamId: team.id,
          agentId: req.body.agentId,
          roleLabel: req.body.roleLabel,
          stageOrder: req.body.stageOrder,
        })
        .onConflictDoUpdate({
          target: [workTeamMembers.teamId, workTeamMembers.agentId],
          set: { roleLabel: req.body.roleLabel, stageOrder: req.body.stageOrder },
        });
      await audit(req, companyId, "work_team.member_added", team.id, {
        agentId: req.body.agentId,
        roleLabel: req.body.roleLabel,
        stageOrder: req.body.stageOrder,
      });
      res.status(201).json(await loadTeam(companyId, team.id));
    },
  );

  router.patch(
    "/companies/:companyId/work-teams/:teamId/members/:memberId",
    validate(updateWorkTeamMemberSchema),
    async (req, res) => {
      const companyId = req.params.companyId as string;
      assertCompanyAccess(req, companyId);
      const team = await loadTeam(companyId, req.params.teamId as string);
      if (!team) throw notFound("Work team not found");
      const [member] = await db
        .update(workTeamMembers)
        .set(req.body)
        .where(
          and(
            eq(workTeamMembers.id, req.params.memberId as string),
            eq(workTeamMembers.teamId, team.id),
          ),
        )
        .returning();
      if (!member) throw notFound("Work team member not found");
      await audit(req, companyId, "work_team.member_updated", team.id, {
        memberId: member.id,
        ...req.body,
      });
      res.json(await loadTeam(companyId, team.id));
    },
  );

  router.delete(
    "/companies/:companyId/work-teams/:teamId/members/:memberId",
    async (req, res) => {
      const companyId = req.params.companyId as string;
      assertCompanyAccess(req, companyId);
      const team = await loadTeam(companyId, req.params.teamId as string);
      if (!team) throw notFound("Work team not found");
      const [member] = await db
        .delete(workTeamMembers)
        .where(
          and(
            eq(workTeamMembers.id, req.params.memberId as string),
            eq(workTeamMembers.teamId, team.id),
          ),
        )
        .returning();
      if (!member) throw notFound("Work team member not found");
      await audit(req, companyId, "work_team.member_removed", team.id, {
        memberId: member.id,
        agentId: member.agentId,
      });
      res.json(await loadTeam(companyId, team.id));
    },
  );

  return router;
}
