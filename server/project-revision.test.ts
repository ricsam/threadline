import { afterEach, beforeEach, expect, test } from "bun:test";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "./app";
import { openDatabase } from "./db";

let directory: string, app: ReturnType<typeof createApp>, key: string, owner: string;
const timestamp = "2026-01-01T00:00:00.000Z";
function token(userId: string, scopes = '["read","write"]') {
  const value = `tlk_${randomBytes(32).toString("base64url")}`;
  app.db.query("INSERT INTO api_keys(id,userId,hash,name,prefix,scopes,source,createdAt,expiresAt) VALUES (?,?,?,?,?,?,'manual',?,?)")
    .run(randomUUID(), userId, createHash("sha256").update(value).digest("hex"), "Test", value.slice(0, 12), scopes, timestamp, "2099-01-01T00:00:00.000Z");
  return value;
}
async function request(path: string, method = "GET", body?: unknown, bearer = key) {
  const response = await app.request(`/api/${path}`, { method, headers: { Authorization: `Bearer ${bearer}`, "Content-Type": "application/json", "X-Workspace-Slug": "test" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: response.status, data: await response.json() };
}
beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "threadline-project-revision-test-"));
  app = createApp({ dataDir: directory, baseUrl: "http://localhost:3000", production: false, encryptionKey: Buffer.alloc(32, 17).toString("base64"), migrationWorkspaceSlug: "test", pluginDefinitions: [] });
  owner = randomUUID();
  app.db.query("INSERT INTO users(id,name,email,role,createdAt) VALUES (?,'Owner',?,'member',?)").run(owner, `${owner}@test.invalid`, timestamp);
  app.db.query("INSERT INTO workspace_members(workspaceId,userId,role,defaultAccess) VALUES ('default',?,'member','full')").run(owner);
  key = token(owner);
});
afterEach(async () => { await app.plugins.close(); app.db.close(); rmSync(directory, { recursive: true, force: true }); });

test("metadata revisions cover legacy writes, exact identity, no-ops and stale preconditions", async () => {
  const created = await request("projects", "POST", { slug: "exact-slug", name: "Original" });
  expect(created.status).toBe(200);
  const original = created.data.project;
  expect(original.revision).toBe(1);
  const patch = (body: unknown) => request("projects/exact-slug", "PATCH", body);
  const changed = await patch({ name: "Changed", description: "Description" });
  expect(changed.data.project).toMatchObject({ id: original.id, slug: original.slug, createdAt: original.createdAt, revision: 2 });
  expect((await patch({ name: "Changed", expectedRevision: 2 })).data.project.revision).toBe(2);
  expect((await patch({ name: "Changed", expectedRevision: 1 })).status).toBe(409);
  expect((await patch({ description: "New", expectedRevision: 2 })).data.project.revision).toBe(3);
  for (const expectedRevision of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1, "3", null])
    expect((await patch({ name: "Rejected", expectedRevision })).status).toBe(400);
  expect((await request("projects")).data.projects[0].revision).toBe(3);
  expect((await patch({ slug: "renamed", name: "Rejected", expectedRevision: 3 })).status).toBe(400);
});

test("archive and restore increment once while no-ops preserve archive attribution", async () => {
  await request("projects", "POST", { slug: "lifecycle", name: "Lifecycle" });
  const patch = (body: unknown, bearer = key) => request("projects/lifecycle", "PATCH", body, bearer);
  expect((await patch({ archived: false, expectedRevision: 1 })).data.project.revision).toBe(1);
  const archived = (await patch({ archived: true, expectedRevision: 1 })).data.project;
  expect(archived).toMatchObject({ revision: 2, archivedById: owner });
  expect(archived.archivedAt).not.toBeNull();
  expect((await patch({ archived: true })).data.project).toEqual(archived);
  expect((await patch({ name: "Blocked", expectedRevision: 2 })).status).toBe(409);
  expect((await patch({ archived: false, expectedRevision: 1 })).status).toBe(409);
  expect((await patch({ archived: false, expectedRevision: 2 })).data.project).toMatchObject({ revision: 3, archivedAt: null, archivedById: null });
  expect((await patch({ archived: false })).data.project.revision).toBe(3);
  expect((await patch({ archived: true }, token(owner, '["read"]'))).status).toBe(403);
});

test("project write permissions and archived draft publishing restrictions remain intact", async () => {
  const project = (await request("projects", "POST", { slug: "restricted", name: "Restricted" })).data.project;
  const draft = (await request("issues", "POST", { body: "# Draft", state: "draft", projectId: project.id })).data.issue;
  // A project's owner keeps Full access; without an owner, permissions alone decide.
  app.db.query("UPDATE projects SET ownerId=NULL WHERE id=?").run(project.id);
  app.db.query("UPDATE workspace_members SET defaultAccess='read' WHERE userId=?").run(owner);
  expect((await request("projects/restricted", "PATCH", { name: "Denied", expectedRevision: 1 })).status).toBe(403);
  expect((await request("projects/restricted", "PATCH", { archived: true, expectedRevision: 1 })).status).toBe(403);
  expect((await request("projects/restricted")).data.project.revision).toBe(1);
  app.db.query("UPDATE workspace_members SET defaultAccess='full' WHERE userId=?").run(owner);
  expect((await request("projects/restricted", "PATCH", { archived: true })).status).toBe(200);
  expect((await request(`issues/${draft.id}/publish`, "POST", { expectedUpdatedAt: draft.updatedAt })).status).toBe(409);
  expect((await request(`issues/${draft.id}`)).data.issue.state).toBe("draft");
});

test("migration gives existing projects revision one and is repeatable", () => {
  const path = join(directory, "old.sqlite");
  let db = openDatabase(path, 32);
  db.query("INSERT INTO projects(id,slug,name,description,createdAt,workspaceId) VALUES ('old','old','Old','',?,'default')").run(timestamp);
  db.close();
  db = openDatabase(path);
  expect(db.query("SELECT revision FROM projects WHERE id='old'").get()).toEqual({ revision: 1 });
  db.query("UPDATE projects SET revision=9 WHERE id='old'").run();
  db.close();
  db = openDatabase(path);
  expect(db.query("SELECT revision FROM projects WHERE id='old'").get()).toEqual({ revision: 9 });
  db.close();
});

test("publish requires fresh timestamp and creator access, records history, and never reopens published issues", async () => {
  const draft = (await request("issues", "POST", { body: "# Draft", state: "draft" })).data.issue;
  const publish = (body: unknown, bearer = key) => request(`issues/${draft.id}/publish`, "POST", body, bearer);
  expect((await publish({})).status).toBe(400);
  expect((await publish({ expectedUpdatedAt: timestamp })).status).toBe(409);
  const admin = randomUUID();
  app.db.query("INSERT INTO users(id,name,email,role,createdAt) VALUES (?,'Admin',?,'admin',?)").run(admin, `${admin}@test.invalid`, timestamp);
  expect((await publish({ expectedUpdatedAt: draft.updatedAt }, token(admin))).status).toBe(404);
  expect((await publish({ expectedUpdatedAt: draft.updatedAt }, token(owner, '["read"]'))).status).toBe(403);
  const published = await publish({ expectedUpdatedAt: draft.updatedAt });
  expect(published.status).toBe(200);
  expect(published.data.issue.state).toBe("open");
  expect(published.data.issue.updatedAt).not.toBe(draft.updatedAt);
  expect((await request(`issues/${draft.id}/history`)).data.history.some((event: any) => event.changes.some((change: any) => change.field === "state" && change.after === "open"))).toBe(true);
  expect((await publish({ expectedUpdatedAt: published.data.issue.updatedAt })).status).toBe(409);
  const closed = (await request(`issues/${draft.id}`, "PATCH", { state: "closed" })).data.issue;
  expect((await publish({ expectedUpdatedAt: closed.updatedAt })).status).toBe(409);
  expect((await request(`issues/${draft.id}`)).data.issue.state).toBe("closed");
});

test("publish shares deadline validation and rolls back conflicting draft publication", async () => {
  const child = (await request("issues", "POST", { body: "# Child" })).data.issue;
  const draft = (await request("issues", "POST", { body: `# Draft\nDepends on !${child.number}`, state: "draft" })).data.issue;
  for (const [issue, deadlineAt] of [[child, "2027-02-01T00:00:00.000Z"], [draft, "2027-01-01T00:00:00.000Z"]] as const)
    expect((await request(`issues/${issue.id}/deadline`, "PATCH", { deadlineAt, expectedUpdatedAt: issue.updatedAt })).status).toBe(200);
  const before = (await request(`issues/${draft.id}`)).data.issue;
  expect((await request(`issues/${draft.id}/publish`, "POST", { expectedUpdatedAt: before.updatedAt })).status).toBe(409);
  expect((await request(`issues/${draft.id}`)).data.issue).toEqual(before);
});
