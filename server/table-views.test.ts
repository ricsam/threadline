import { afterEach, beforeEach, expect, test } from "bun:test";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { createApp } from "./app";
import { openDatabase } from "./db";
import { registerViews } from "./views";
import type { AppEnv } from "./api-access";
import type { BoardAutomation } from "./board-automation";
import type { User } from "../shared/types";
import { defaultIssueFilters } from "../shared/issue-filters";

let directory: string, app: ReturnType<typeof createApp>, owner: User, key: string;
const timestamp = "2026-01-01T00:00:00.000Z";
const filters = { conjunction: "and", conditions: [{ id: "tag", field: "labels", operator: "is", value: "label:focus" }] };
function token(userId: string, readOnly = false) {
  const value = `tlk_${randomBytes(32).toString("base64url")}`;
  app.db.query("INSERT INTO api_keys(id,userId,hash,name,prefix,scopes,source,createdAt,expiresAt) VALUES (?,?,?,?,?,?,'manual',?,?)")
    .run(randomUUID(), userId, createHash("sha256").update(value).digest("hex"), "Test", value.slice(0, 12), JSON.stringify(readOnly ? ["read"] : ["read", "write"]), timestamp, "2099-01-01T00:00:00.000Z");
  return value;
}
function member(role = "member", ids: string[] = [], permission = "read") {
  const id = randomUUID();
  app.db.query("INSERT INTO users(id,name,email,role,createdAt) VALUES (?,'Member',?,'member',?)").run(id, `${id}@test.invalid`, timestamp);
  app.db.query("INSERT INTO workspace_members(workspaceId,userId,role,defaultAccess,viewScope,viewPermission,viewIds) VALUES ('default',?,?,'full','selected',?,?)").run(id, role, permission, JSON.stringify(ids));
  return { id, key: token(id) };
}
async function request(path: string, method = "GET", body?: unknown, bearer = key, workspace = "test") {
  const result = await app.request(`/api/${path}`, { method, headers: { Authorization: `Bearer ${bearer}`, "Content-Type": "application/json", "X-Workspace-Slug": workspace }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: result.status, data: await result.json() };
}
async function create(extra = {}) {
  const result = await request("views", "POST", { name: "Filtered table", kind: "table", visibility: "workspace", ...extra });
  expect(result.status).toBe(201); return result.data.view;
}
beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "threadline-table-view-"));
  app = createApp({ dataDir: directory, baseUrl: "http://localhost:3000", production: false, encryptionKey: Buffer.alloc(32, 19).toString("base64"), migrationWorkspaceSlug: "test", pluginDefinitions: [] });
  const created = member("admin"); key = created.key;
  owner = { id: created.id, name: "Owner", email: `${created.id}@test.invalid`, role: "member", createdAt: timestamp, workspaceId: "default" };
});
afterEach(async () => { await app.plugins.close(); app.db.close(); rmSync(directory, { recursive: true, force: true }); });

test("migration 35 preserves all view bytes, grants, placements, aliases and triggers and is idempotent", () => {
  const path = join(directory, "schema34.sqlite");
  let db = openDatabase(path, 34);
  db.query("INSERT INTO users(id,name,email,role,createdAt) VALUES ('old','Old','old@test.invalid','member',?)").run(timestamp);
  db.exec("INSERT INTO workspace_members(workspaceId,userId,role,defaultAccess,viewIds) VALUES ('default','old','member','read','[\"board\"]')");
  db.query("INSERT INTO workspace_invitations(id,workspaceId,email,defaultAccess,projectAccess,createdAt,viewIds) VALUES ('invite','default','new@test.invalid','none','[]',?,'[\"board\"]')").run(timestamp);
  for (const [id, kind] of [["board", "board"], ["canvas", "canvas"]]) db.query("INSERT INTO views(id,workspaceId,name,kind,visibility,ownerId,config,revision,createdAt,updatedAt) VALUES (?,'default',?,?,'workspace','old',?,8,?,?)")
    .run(id!, id!, kind!, JSON.stringify({ preserved: kind }), timestamp, timestamp);
  db.query("INSERT INTO issues(number,title,body,status,priority,labels,authorId,createdAt,updatedAt,workspaceId) VALUES (1,'Issue','# Issue','todo','normal','[]','old',?,?,'default')").run(timestamp, timestamp);
  db.exec("INSERT INTO view_board_cards VALUES ('board',1,'todo',4); INSERT INTO view_board_synced_cards VALUES ('board',1,'done',9)");
  const before = db.query("SELECT * FROM views ORDER BY id").all();
  const schemas = db.query("SELECT type,name,sql FROM sqlite_schema WHERE type IN ('view','trigger') ORDER BY type,name").all();
  db.close(); db = openDatabase(path);
  expect(db.query("SELECT * FROM views ORDER BY id").all()).toEqual(before);
  // Migration 38 only adds its own content-revision triggers, and migration 40 its project-role triggers.
  expect(db.query(`SELECT type,name,sql FROM sqlite_schema WHERE type IN ('view','trigger') AND name NOT LIKE 'content_revision_%'
    AND name NOT IN ('projects_owner_insert','projects_owner_update','project_editors_member','workspace_member_project_roles') ORDER BY type,name`).all()).toEqual(schemas);
  expect(db.query("SELECT * FROM workspace_board_cards").all()).toEqual([{ boardId: "board", issueId: 1, lane: "todo", position: 4 }]);
  expect(db.query("SELECT * FROM workspace_board_synced_cards").all()).toEqual([{ boardId: "board", issueId: 1, lane: "done", position: 9 }]);
  expect(db.query("SELECT viewIds FROM workspace_members WHERE userId='old'").get()).toEqual({ viewIds: '["board"]' });
  expect(db.query("SELECT viewIds FROM workspace_invitations WHERE id='invite'").get()).toEqual({ viewIds: '["board"]' });
  expect(db.query("PRAGMA foreign_key_check").all()).toEqual([]);
  expect(db.query("PRAGMA integrity_check").get()).toEqual({ integrity_check: "ok" });
  expect(db.query("PRAGMA foreign_keys").get()).toEqual({ foreign_keys: 1 });
  db.close(); db = openDatabase(path);
  expect(db.query("SELECT * FROM views ORDER BY id").all()).toEqual(before);
  db.exec("INSERT INTO views(id,workspaceId,name,kind,visibility,ownerId,config,revision,createdAt,updatedAt) VALUES ('table','default','Table','table','private','old','{}',1,'now','now')");
  expect(() => db.exec("INSERT INTO views(id,workspaceId,name,kind,visibility,ownerId,config,revision,createdAt,updatedAt) VALUES ('bad','default','Bad','unknown','private','old','{}',1,'now','now')")).toThrow();
  db.exec("DELETE FROM views WHERE id='board'");
  expect(db.query("SELECT * FROM view_board_cards").all()).toEqual([]);
  expect(db.query("SELECT * FROM view_board_synced_cards").all()).toEqual([]);
  expect(db.query("SELECT viewIds FROM workspace_members WHERE userId='old'").get()).toEqual({ viewIds: "[]" });
  expect(db.query("SELECT viewIds FROM workspace_invitations WHERE id='invite'").get()).toEqual({ viewIds: "[]" });
  db.close();
});

test("table configuration defaults, seeded filters, independent saved state and shared metadata revisions", async () => {
  const first = await create({ filters, search: "release" }), second = await create({ name: "Other table" });
  expect(first.kind).toBe("table"); expect(first.revision).toBe(1);
  expect((await request(`views/${first.id}/table`)).data.table).toEqual({ filters, search: "release", revision: 1 });
  expect((await request(`views/${second.id}/table`)).data.table).toEqual({ filters: defaultIssueFilters, search: "", revision: 1 });
  expect((await request(`views/${first.id}/table`, "PATCH", { revision: 1, search: "changed" })).data.table).toEqual({ filters, search: "changed", revision: 2 });
  expect((await request(`views/${first.id}/table`, "PATCH", { revision: 1, search: "stale" })).status).toBe(409);
  expect((await request(`views/${first.id}`)).data.view.revision).toBe(2);
  expect((await request(`views/${first.id}`, "PATCH", { revision: 2, name: "New title" })).data.view.revision).toBe(3);
  expect((await request(`views/${first.id}/table`, "PATCH", { revision: 2, filters })).status).toBe(409);
  expect((await request(`views/${first.id}/table`, "PATCH", { revision: 3, search: "", filters: { conjunction: "and", conditions: [] } })).status).toBe(200);
  expect((await request(`views/${second.id}/table`)).data.table.search).toBe("");
  expect(app.db.query("SELECT * FROM view_board_cards").all()).toEqual([]);
});

test("table settings obey private/shared/selected/read-only scope without broadening issue access", async () => {
  const table = await create(), privateView = await create({ visibility: "private" });
  const reader = member("member", [table.id]), writer = member("member", [table.id], "write"), other = member();
  app.db.query("UPDATE workspace_members SET defaultAccess='none' WHERE userId=?").run(reader.id);
  expect((await request(`views/${table.id}/table`, "GET", undefined, reader.key)).status).toBe(200);
  expect((await request(`views/${table.id}/table`, "PATCH", { revision: 1, search: "denied" }, reader.key)).status).toBe(403);
  expect((await request(`views/${table.id}/table`, "GET", undefined, other.key)).status).toBe(404);
  expect((await request(`views/${privateView.id}/table`, "GET", undefined, writer.key)).status).toBe(404);
  expect((await request(`views/${table.id}/table`, "PATCH", { revision: 1, filters }, writer.key)).status).toBe(200);
  expect((await request(`views/${table.id}`, "PATCH", { revision: 2, name: "Denied" }, writer.key)).status).toBe(403);
  expect((await request(`views/${table.id}/table`, "PATCH", { revision: 2 }, token(owner.id, true))).status).toBe(403);
  expect((await request(`views/${table.id}/table`, "GET", undefined, key, "missing")).status).toBe(404);
  await request("issues", "POST", { body: "# Hidden from reader" });
  expect((await request("issues", "GET", undefined, reader.key)).data.issues).toEqual([]);
  app.db.query("DELETE FROM workspace_members WHERE userId=?").run(writer.id);
  expect((await request(`views/${table.id}/table`, "GET", undefined, writer.key)).status).toBe(404);
});

test("strict table writes reject other-kind endpoints, malformed filters, foreign references and layout fields", async () => {
  const table = await create();
  const board = (await request("views", "POST", { kind: "board", name: "Board" })).data.view;
  expect((await request(`views/${table.id}/board`)).status).toBe(404);
  expect((await request(`views/${table.id}/canvas`)).status).toBe(404);
  expect((await request(`views/${board.id}/table`)).status).toBe(404);
  for (const body of [{ revision: 1, cards: [] }, { revision: 1, name: "Illegal rename" }, { revision: 1, search: "x".repeat(1001) }, { revision: 1, filters: { conjunction: "bad", conditions: [] } }, { search: "No revision" }])
    expect((await request(`views/${table.id}/table`, "PATCH", body)).status).toBe(400);
  const unknown = { conjunction: "and", conditions: [{ id: "p", field: "project", operator: "is", value: "foreign-or-missing" }] };
  expect((await request(`views/${table.id}/table`, "PATCH", { revision: 1, filters: unknown })).status).toBe(404);
  expect((await request("views", "POST", { name: "Bad table", kind: "table", filters: unknown })).status).toBe(404);
  // Every value of a multi-value condition is a reference, including excluded projects.
  const excluded = { conjunction: "and", conditions: [{ id: "p", field: "project", operator: "isNoneOf", value: "", values: ["none", "foreign-or-missing"] }] };
  expect((await request(`views/${table.id}/table`, "PATCH", { revision: 1, filters: excluded })).status).toBe(404);
  for (const condition of [{ field: "title", operator: "isNoneOf", value: "", values: ["x"] }, { field: "labels", operator: "isNoneOf", value: "", values: ["label:a", "label:a"] },
    { field: "labels", operator: "isNot", value: "", values: ["label:a"] }])
    expect((await request(`views/${table.id}/table`, "PATCH", { revision: 1, filters: { conjunction: "and", conditions: [{ id: "c", ...condition }] } })).status).toBe(400);
  expect((await request(`views/${table.id}/table`)).data.table.revision).toBe(1);
  const tags = { conjunction: "or", conditions: [{ id: "c", field: "labels", operator: "isNoneOf", value: "", values: ["label:a", "none"] }] };
  expect((await request(`views/${table.id}/table`, "PATCH", { revision: 1, filters: tags })).data.table).toEqual({ filters: tags, search: "", revision: 2 });
});

test("table writes recheck access after awaited JSON parsing and do not touch issues/history", async () => {
  const table = await create();
  const before = app.db.query("SELECT * FROM issues").all();
  const router = new Hono<AppEnv>();
  router.use("*", async (c, next) => { c.set("user", owner); await next(); });
  router.onError((error, c) => c.json({ error: error.message }, error instanceof HTTPException ? error.status : 500));
  registerViews(router, app.db, async () => {
    await Promise.resolve(); app.db.query("DELETE FROM workspace_members WHERE userId=?").run(owner.id);
    return { revision: 1, search: "Denied" };
  }, {} as BoardAutomation);
  expect((await router.request(`/api/views/${table.id}/table`, { method: "PATCH" })).status).toBe(404);
  expect(app.db.query("SELECT config,revision FROM views WHERE id=?").get(table.id)).toEqual({ config: JSON.stringify({ filters: defaultIssueFilters, search: "" }), revision: 1 });
  expect(app.db.query("SELECT * FROM issues").all()).toEqual(before);
});
