import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import express from "express";
import request from "supertest";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ logActivity: vi.fn(), floorActive: vi.fn() }));
vi.mock("../services/index.js", () => ({
  accessService: () => ({}), projectService: () => ({}), workspaceOperationService: () => ({}), logActivity: mocks.logActivity,
}));
vi.mock("../services/managed-sandbox-host-floor.js", async (original) => ({
  ...await original<typeof import("../services/managed-sandbox-host-floor.js")>(), managedSandboxFloorActive: mocks.floorActive,
}));
import { errorHandler } from "../middleware/index.js";
import { projectRoutes } from "./projects.js";

let root: string;
beforeEach(() => {
  vi.clearAllMocks();
  mocks.floorActive.mockResolvedValue(false);
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "host-folder-route-")));
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const operator = { type: "board", userId: "user-1", companyIds: ["company-1"], source: "local_implicit", isInstanceAdmin: false };
function create(actor: Record<string, unknown>, body: unknown = { parentPath: root, name: "new" }) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { (req as any).actor = actor; next(); });
  app.use("/api", projectRoutes({} as any));
  app.use(errorHandler);
  return request(app).post("/api/companies/company-1/host-folders").send(body as object);
}

it("creates the folder and logs it", async () => {
  const res = await create(operator);
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  expect(res.body).toEqual({ path: path.join(root, "new") });
  expect(fs.existsSync(path.join(root, "new"))).toBe(true);
  expect(mocks.logActivity).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
    companyId: "company-1", action: "host_folder.created", details: { path: path.join(root, "new") },
  }));
});

it("refuses agents, ordinary members and the managed-sandbox-only policy", async () => {
  expect((await create({ type: "agent", agentId: "agent-1", companyId: "company-1" })).status).toBe(403);
  expect((await create({ ...operator, source: "session", memberships: [{ companyId: "company-1", status: "active", membershipRole: "owner" }] })).status).toBe(403);
  mocks.floorActive.mockResolvedValue(true);
  expect((await create(operator)).status).toBe(422);
  expect(fs.readdirSync(root)).toEqual([]);
  expect(mocks.logActivity).not.toHaveBeenCalled();
});
