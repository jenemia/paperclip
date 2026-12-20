import {
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { agents } from "./agents.js";
import { companies } from "./companies.js";
import { projects } from "./projects.js";

/**
 * Fork feature: work teams. A team groups agents per project and/or work
 * category (coding, blog publishing, marketing, ...). Members carry a role
 * label and a pipeline stage order.
 */
export const workTeams = pgTable(
  "work_teams",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    projectId: uuid("project_id").references(() => projects.id, {
      onDelete: "set null",
    }),
    name: text("name").notNull(),
    category: text("category").notNull().default("custom"),
    description: text("description"),
    templateKey: text("template_key"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    companyIdx: index("work_teams_company_idx").on(table.companyId),
    projectIdx: index("work_teams_project_idx").on(table.projectId),
  }),
);

export const workTeamMembers = pgTable(
  "work_team_members",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    teamId: uuid("team_id")
      .notNull()
      .references(() => workTeams.id, { onDelete: "cascade" }),
    agentId: uuid("agent_id")
      .notNull()
      .references(() => agents.id, { onDelete: "cascade" }),
    roleLabel: text("role_label").notNull(),
    stageOrder: integer("stage_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    teamAgentUniqueIdx: uniqueIndex("work_team_members_team_agent_idx").on(
      table.teamId,
      table.agentId,
    ),
    agentIdx: index("work_team_members_agent_idx").on(table.agentId),
  }),
);
