import { afterEach, beforeEach, expect, test } from "bun:test";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "./app";
import { workspaceService } from "./workspaces";
import type { User } from "../shared/types";

let directory: string, app: ReturnType<typeof createApp>, owner: User, cookie: string;
const timestamp = "2026-01-01T00:00:00.000Z";
function user(name: string, member = false): User {
  const id = randomUUID(), email = `${id}@test.invalid`;
  app.db.query("INSERT INTO users(id,name,email,role,createdAt) VALUES (?,?,?,'member',?)").run(id, name, email, timestamp);
  if (member) app.db.query("INSERT INTO workspace_members(workspaceId,userId,role,defaultAccess) VALUES ('default',?,'member','read')").run(id);
  return { id, name, email, role: "member", createdAt: timestamp };
}
function session(user: User) {
  const token = randomBytes(32).toString("base64url");
  app.db.query("INSERT INTO sessions VALUES (?,?,?)").run(createHash("sha256").update(token).digest("hex"), user.id, Date.now() + 60000);
  return `session=${token}`;
}
async function request(path: string, method = "GET", body?: unknown, auth = cookie) {
  const response = await app.request(`/api/${path}`, { method, headers: { Cookie: auth, Origin: "http://localhost:3000", "Content-Type": "application/json", "X-Workspace-Slug": "test" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: response.status, data: await response.json() };
}
async function view(name = "Shared", visibility = "workspace", kind = "board") {
  const result = await request("views", "POST", { name, visibility, kind });
  expect(result.status).toBe(201); return result.data.view;
}
function accept(person: User) {
  app.db.query("INSERT INTO verified_account_emails(userId,email) VALUES (?,?)").run(person.id, person.email);
  workspaceService(app.db).acceptInvitations(person);
}
const permissions = (viewIds: string[] = [], viewScope = "selected", viewPermission = "read") => ({ viewScope, viewPermission, viewIds });
beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "threadline-view-invitations-"));
  app = createApp({ dataDir: directory, baseUrl: "http://localhost:3000", production: false, encryptionKey: Buffer.alloc(32, 18).toString("base64"), migrationWorkspaceSlug: "test", pluginDefinitions: [] });
  owner = user("Owner", true);
  app.db.query("UPDATE workspace_members SET role='admin',defaultAccess='full' WHERE userId=?").run(owner.id);
  cookie = session(owner);
});
afterEach(async () => { await app.plugins.close(); app.db.close(); rmSync(directory, { recursive: true, force: true }); });

test("selected read-only invitation is applied to verified email and excludes future/private views", async () => {
  const selected = await view(), other = await view("Other"), privateView = await view("Private", "private");
  const person = user("Invitee");
  const invited = await request("workspaces/test/invitations", "POST", { email: person.email, defaultAccess: "read", ...permissions([selected.id]) });
  expect(invited.status).toBe(200);
  expect(invited.data.invitation.viewIds).toEqual([selected.id]);
  workspaceService(app.db).acceptInvitations(person);
  expect(app.db.query("SELECT 1 FROM workspace_members WHERE userId=?").get(person.id)).toBeNull();
  accept(person);
  const auth = session(person), future = await view("Future");
  const listed = await request("views", "GET", undefined, auth);
  expect(listed.data.views.map((item: any) => item.id)).toEqual([selected.id]);
  expect(listed.data.views[0].access).toBe("read");
  for (const id of [other.id, privateView.id, future.id]) expect((await request(`views/${id}`, "GET", undefined, auth)).status).toBe(404);
  expect((await request(`views/${selected.id}/board`, "PATCH", { revision: selected.revision, name: "Changed" }, auth)).status).toBe(403);
  expect((await request(`views/${selected.id}`, "DELETE", undefined, auth)).status).toBe(403);
});

test("all/future read+write invitation includes later boards and canvases but not private views", async () => {
  const person = user("All views");
  expect((await request("workspaces/test/invitations", "POST", { email: person.email, defaultAccess: "none", ...permissions([], "all", "write") })).status).toBe(200);
  accept(person);
  const board = await view(), canvas = await view("Graph", "workspace", "canvas");
  await view("Secret", "private");
  const auth = session(person), listed = await request("views", "GET", undefined, auth);
  expect(listed.data.views.map((item: any) => item.id).sort()).toEqual([board.id, canvas.id].sort());
  expect(listed.data.views.every((item: any) => item.access === "write")).toBe(true);
  expect((await request(`views/${board.id}/board`, "PATCH", { revision: board.revision, search: "focus" }, auth)).status).toBe(200);
  expect((await request("issues", "GET", undefined, auth)).data.issues).toEqual([]);
});

test("view scope fields are atomic, foreign/private/nonexistent selections rejected", async () => {
  const privateView = await view("Private", "private");
  app.db.query("INSERT INTO workspaces(id,slug,name,visibility,createdAt) VALUES ('foreign','foreign','Foreign','hidden',?)").run(timestamp);
  app.db.query("INSERT INTO workspace_members(workspaceId,userId,role,defaultAccess) VALUES ('foreign',?,'admin','full')").run(owner.id);
  const foreignResponse = await app.request("/api/views", { method: "POST", headers: { Cookie: cookie, Origin: "http://localhost:3000", "Content-Type": "application/json", "X-Workspace-Slug": "foreign" }, body: JSON.stringify({ name: "Foreign", kind: "board", visibility: "workspace" }) });
  const foreign = (await foreignResponse.json()).view;
  for (const extra of [{ viewScope: "all" }, { viewIds: [] }, permissions([privateView.id]), permissions([foreign.id]), permissions(["missing"]), permissions([privateView.id], "all"), permissions(["x", "x"])]) {
    expect((await request("workspaces/test/invitations", "POST", { email: "new@test.invalid", defaultAccess: "none", ...extra })).status).toBe(400);
  }
  expect(app.db.query("SELECT * FROM workspace_invitations").all()).toHaveLength(0);
});

test("legacy updates preserve view grants; explicit revocation applies immediately", async () => {
  const selected = await view(), person = user("Member", true), auth = session(person);
  const endpoint = `workspaces/test/members/${person.id}`;
  expect((await request(endpoint, "PATCH", { defaultAccess: "read", ...permissions([selected.id], "selected", "write") })).status).toBe(200);
  expect((await request(endpoint, "PATCH", { defaultAccess: "full" })).data.member.viewIds).toEqual([selected.id]);
  expect((await request(`views/${selected.id}`, "GET", undefined, auth)).status).toBe(200);
  expect((await request(endpoint, "PATCH", { defaultAccess: "full", ...permissions() })).status).toBe(200);
  expect((await request(`views/${selected.id}`, "GET", undefined, auth)).status).toBe(404);
  // Project Full does not implicitly grant access to unrelated shared views.
  const loaded = await request("workspaces/test/members");
  expect(loaded.data.members.find((member: any) => member.id === person.id).viewScope).toBe("selected");
});

test("invitation defaults are least privilege, update omissions preserve choices, acceptance ignores private/deleted selections", async () => {
  const person = user("Pending"), selected = await view(), deleted = await view("Delete later");
  const base = { email: person.email, defaultAccess: "read" };
  const empty = await request("workspaces/test/invitations", "POST", base);
  expect(empty.data.invitation).toMatchObject(permissions());
  await request("workspaces/test/invitations", "POST", { ...base, ...permissions([selected.id, deleted.id], "selected", "write") });
  const preserved = await request("workspaces/test/invitations", "POST", { ...base, defaultAccess: "none" });
  expect(preserved.data.invitation.viewIds.sort()).toEqual([selected.id, deleted.id].sort());
  await request(`views/${selected.id}`, "PATCH", { revision: selected.revision, visibility: "private" });
  expect((await request(`views/${deleted.id}`, "DELETE", { revision: deleted.revision })).status).toBe(200);
  accept(person);
  const row = app.db.query("SELECT viewScope,viewPermission,viewIds FROM workspace_members WHERE userId=?").get(person.id) as any;
  expect(row).toMatchObject({ viewScope: "selected", viewPermission: "write", viewIds: "[]" });
});

test("existing members cannot be escalated by a pending invitation on acceptance", async () => {
  const person = user("Already member");
  await request("workspaces/test/invitations", "POST", { email: person.email, defaultAccess: "full", ...permissions([], "all", "write") });
  app.db.query("INSERT INTO workspace_members(workspaceId,userId,role,defaultAccess) VALUES ('default',?,'member','none')").run(person.id);
  accept(person);
  const row = app.db.query("SELECT defaultAccess,viewScope,viewPermission,viewIds FROM workspace_members WHERE userId=?").get(person.id);
  expect(row).toEqual({ defaultAccess: "none", viewScope: "selected", viewPermission: "read", viewIds: "[]" });
});

test("bulk grants and add-by-email support view permissions and remove/re-add cannot resurrect selections", async () => {
  const selected = await view(), person = user("Existing account"), second = user("Second", true);
  const add = await request("workspaces/test/members/add", "POST", { emails: [person.email], ...permissions([selected.id]) });
  expect(add.status).toBe(200);
  const auth = session(person);
  expect((await request(`views/${selected.id}`, "GET", undefined, auth)).status).toBe(200);
  const bulk = await request("workspaces/test/members/bulk", "POST", { userIds: [person.id, second.id], action: "update", ...permissions([], "all", "write") });
  expect(bulk.status).toBe(200); expect(bulk.data.changed).toBe(2);
  expect((await request("workspaces/test/members/bulk", "POST", { userIds: [person.id], action: "remove", ...permissions() })).status).toBe(400);
  expect((await request(`workspaces/test/members/${person.id}`, "DELETE")).status).toBe(200);
  expect((await request("views", "GET", undefined, auth)).status).toBe(404);
  expect((await request("workspaces/test/members/add", "POST", { emails: [person.email] })).status).toBe(200);
  expect((await request("views", "GET", undefined, auth)).data.views).toEqual([]);
});
