import type { Database } from "bun:sqlite";
import type { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import type { AppEnv } from "./api-access";
import { issueFiltersField } from "./issue-filters";
import { workspaceIdFor } from "./project-access";
import { defaultSavedBoardConfig, registerSavedBoards } from "./saved-boards";
import { viewAccess, type ViewRow } from "./view-access";
import type { BoardAutomation } from "./board-automation";
import { defaultIssueFilters, issueFilterValues, type IssueFilterGroup } from "../shared/issue-filters";
import type { SavedTableView, TableViewConfig } from "../shared/views";
import type { User } from "../shared/types";

const revision = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER - 1);
const name = z.string().trim().min(1).max(100);
const visibility = z.enum(["private", "workspace"]);
const create = z.object({ name, kind: z.enum(["board", "canvas", "table"]), visibility: visibility.default("private"),
  filters: issueFiltersField().optional(), search: z.string().max(1000).optional() }).strict();
const patch = z.object({ revision, name: name.optional(), visibility: visibility.optional() }).strict();
const tablePatch = z.object({ revision, filters: issueFiltersField().optional(), search: z.string().max(1000).optional() }).strict();
const fail = (status: 400 | 404 | 409, message: string): never => { throw new HTTPException(status, { message }); };

export function registerViews(app: Hono<AppEnv>, db: Database, json: (c: any) => Promise<unknown>, automation: BoardAutomation) {
  const access = viewAccess(db);
  registerSavedBoards(app, db, json, "view", automation);
  const validateFilters = (filters: IssueFilterGroup | undefined, user: User) => {
    for (const condition of filters?.conditions ?? []) {
      if (condition.field !== "project") continue;
      for (const id of issueFilterValues(condition)) if (id !== "none" && !db.query("SELECT 1 FROM projects WHERE id=? AND workspaceId=?").get(id, workspaceIdFor(user))) fail(404, "Project not found");
    }
  };
  const tableConfig = (row: ViewRow): SavedTableView => ({ ...JSON.parse(row.config) as TableViewConfig, revision: row.revision });
  app.get("/api/views/:id/table", (c) => c.json({ table: tableConfig(access.requireView(c.req.param("id"), c.get("user"), "read", "table")) }));
  app.patch("/api/views/:id/table", async (c) => {
    access.requireView(c.req.param("id"), c.get("user"), "write", "table");
    const input = tablePatch.parse(await json(c)), user = c.get("user");
    const table = db.transaction(() => {
      const row = access.requireView(c.req.param("id"), user, "write", "table");
      if (input.revision !== row.revision) fail(409, "View revision conflict");
      validateFilters(input.filters, user);
      const current = tableConfig(row);
      const config: TableViewConfig = { filters: input.filters ?? current.filters, search: input.search ?? current.search };
      db.query("UPDATE views SET config=?,revision=revision+1,updatedAt=? WHERE id=?")
        .run(JSON.stringify(config), new Date().toISOString(), row.id);
      return { ...config, revision: row.revision + 1 };
    }).immediate();
    return c.json({ table });
  });
  app.get("/api/views", (c) => {
    const user = c.get("user");
    return c.json(db.transaction(() => {
      access.member(user);
      const rows = db.query("SELECT * FROM views WHERE workspaceId=? ORDER BY createdAt,id").all(workspaceIdFor(user)) as ViewRow[];
      return { views: rows.flatMap((row) => { const view = access.summary(row, user); return view ? [view] : []; }), canCreateShared: access.canCreateShared(user) };
    })());
  });
  app.post("/api/views", async (c) => {
    const input = create.parse(await json(c)), user = c.get("user");
    const view = db.transaction(() => {
      access.requireCreate(user, input.visibility);
      if (input.kind === "canvas" && (input.filters !== undefined || input.search !== undefined)) fail(400, "Canvas does not support board filters");
      validateFilters(input.filters, user);
      const config = input.kind === "board" ? { ...defaultSavedBoardConfig(), ...(input.filters ? { filters: input.filters } : {}), ...(input.search !== undefined ? { search: input.search } : {}) }
        : input.kind === "table" ? { filters: input.filters ?? defaultIssueFilters, search: input.search ?? "" }
        : { rootIds: [], hiddenIds: [], positions: {} };
      return access.summary(access.create(user, { ...input, config }), user)!;
    }).immediate();
    return c.json({ view }, 201);
  });
  app.get("/api/views/:id", (c) => {
    const user = c.get("user");
    return c.json({ view: access.summary(access.requireView(c.req.param("id"), user), user)! });
  });
  app.patch("/api/views/:id", async (c) => {
    access.requireView(c.req.param("id"), c.get("user"), "manage");
    const input = patch.parse(await json(c)), user = c.get("user");
    const view = db.transaction(() => {
      const row = access.requireView(c.req.param("id"), user, "manage");
      if (input.revision !== row.revision) fail(409, "View revision conflict");
      if (input.visibility === "workspace" && row.visibility === "private") access.requireCreate(user, "workspace");
      const nextVisibility = input.visibility ?? row.visibility;
      const ownerId = nextVisibility === "private" && row.visibility === "workspace" ? user.id : row.ownerId;
      // A shared canvas must never remain reachable through the personal alias.
      db.query(`UPDATE views SET name=?,visibility=?,ownerId=?,legacyCanvasUserId=?,revision=revision+1,updatedAt=? WHERE id=?`)
        .run(input.name ?? row.name, nextVisibility, ownerId, nextVisibility === "workspace" ? null : row.legacyCanvasUserId, new Date().toISOString(), row.id);
      return access.summary(access.requireView(row.id, user), user)!;
    }).immediate();
    return c.json({ view });
  });
  app.delete("/api/views/:id", async (c) => {
    access.requireView(c.req.param("id"), c.get("user"), "manage");
    const input = z.object({ revision }).strict().parse(await json(c)), user = c.get("user");
    db.transaction(() => {
      const row = access.requireView(c.req.param("id"), user, "manage");
      if (input.revision !== row.revision) fail(409, "View revision conflict");
      db.query("DELETE FROM views WHERE id=?").run(row.id);
    }).immediate();
    return c.json({ ok: true });
  });
}
