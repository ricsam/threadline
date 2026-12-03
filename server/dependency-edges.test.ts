import { afterEach, beforeEach, expect, test } from "bun:test";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "./app";

let directory: string, app: ReturnType<typeof createApp>, owner: string, cookie: string;
const timestamp = "2026-01-01T00:00:00.000Z";
function session(userId: string) {
  const token = randomBytes(32).toString("base64url");
  app.db.query("INSERT INTO sessions VALUES (?,?,?)").run(createHash("sha256").update(token).digest("hex"), userId, Date.now() + 60000);
  return `session=${token}`;
}
function member(role: "admin" | "member", access: "full" | "read") {
  const id = randomUUID();
  app.db.query("INSERT INTO users(id,name,email,role,createdAt) VALUES (?,'Member',?,'member',?)").run(id, `${id}@test.invalid`, timestamp);
  app.db.query("INSERT INTO workspace_members(workspaceId,userId,role,defaultAccess) VALUES ('default',?,?,?)").run(id, role, access);
  return { id, cookie: session(id) };
}
async function request(path: string, method = "GET", body?: unknown, auth = cookie) {
  const response = await app.request(`/api/${path}`, { method, headers: { Cookie: auth, Origin: "http://localhost:3000", "Content-Type": "application/json", "X-Workspace-Slug": "test" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: response.status, data: await response.json() };
}
async function create(body: string, extra = {}, auth = cookie) {
  const result = await request("issues", "POST", { body, ...extra }, auth);
  expect(result.status).toBe(200);
  return result.data.issue as { id: string; number: number; body: string };
}
const read = async (id: string) => (await request(`issues/${id}`)).data as { issue: { body: string; updatedAt: string }; comments: { id: string; body: string }[] };
const prerequisites = async (id: string) => ((await request(`issues/${id}/dependencies`)).data.dependencies as { id: string }[]).map((item) => item.id);
const history = (id: string) => app.db.query("SELECT action,changes FROM issue_history WHERE issueId=? ORDER BY id").all(id) as { action: string; changes: string }[];
const removeEdges = (edges: { issueId: string; dependencyId: string }[], auth = cookie) => request("issues/dependencies/remove", "POST", { edges }, auth);

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "threadline-dependency-edges-"));
  app = createApp({ dataDir: directory, baseUrl: "http://localhost:3000", production: false, encryptionKey: Buffer.alloc(32, 21).toString("base64"), migrationWorkspaceSlug: "test", pluginDefinitions: [] });
  owner = randomUUID();
  app.db.query("INSERT INTO users(id,name,email,role,createdAt) VALUES (?,'Owner',?,'member',?)").run(owner, `${owner}@test.invalid`, timestamp);
  app.db.query("INSERT INTO workspace_members(workspaceId,userId,role,defaultAccess) VALUES ('default',?,'admin','full')").run(owner);
  cookie = session(owner);
});
afterEach(async () => { await app.plugins.close(); app.db.close(); rmSync(directory, { recursive: true, force: true }); });

test("adding joins an existing directive and removing restores the body with history", async () => {
  const [a, b, c] = [await create("# A"), await create("# B"), await create("# C")];
  const parent = await create(`# Parent\n\nContext\n\nDepends on: !${a.number}`);
  const added = await request("issues/dependencies", "POST", { issueIds: [parent.id], dependencyIds: [b.id] });
  expect(added.status).toBe(200);
  expect(added.data.issues[0].body).toBe(`# Parent\n\nContext\n\nDepends on: !${a.number}, !${b.number}`);
  expect(await prerequisites(parent.id)).toEqual([a.id, b.id]);

  const removed = await removeEdges([{ issueId: parent.id, dependencyId: a.id }]);
  expect(removed.status).toBe(200);
  expect(removed.data.issues.map((issue: { id: string }) => issue.id)).toEqual([parent.id]);
  expect((await read(parent.id)).issue.body).toBe(`# Parent\n\nContext\n\nDepends on: !${b.number}`);
  expect(await prerequisites(parent.id)).toEqual([b.id]);
  await removeEdges([{ issueId: parent.id, dependencyId: b.id }]);
  expect((await read(parent.id)).issue.body).toBe("# Parent\n\nContext");
  const bodies = history(parent.id).filter((entry) => entry.action === "updated" && entry.changes.includes("\"body\""));
  expect(bodies).toHaveLength(3);
  // Removing a dependency that is already gone changes nothing.
  const before = (await read(parent.id)).issue.updatedAt, entries = history(parent.id).length;
  expect((await removeEdges([{ issueId: parent.id, dependencyId: b.id }])).status).toBe(200);
  expect((await read(parent.id)).issue.updatedAt).toBe(before);
  expect(history(parent.id)).toHaveLength(entries);
  void c;
});

test("removes the dependency from the body and from comments the user may edit", async () => {
  const leaf = await create("# Leaf"), other = await create("# Other");
  const parent = await create(`# Parent\n\nDepends on !${leaf.number} and !${other.number}`);
  const kept = await request(`issues/${parent.id}/comments`, "POST", { body: `Also blocked by !${leaf.number} and !${other.number}` });
  const only = await request(`issues/${parent.id}/comments`, "POST", { body: `Blocked by !${leaf.number}` });
  expect(kept.status).toBe(200); expect(only.status).toBe(200);
  const result = await removeEdges([{ issueId: parent.id, dependencyId: leaf.id }]);
  expect(result.status).toBe(200);
  const after = await read(parent.id);
  expect(after.issue.body).toBe(`# Parent\n\nDepends on !${other.number}`);
  expect(after.comments.map((comment) => comment.body)).toEqual([`Also blocked by !${other.number}`]);
  expect(await prerequisites(parent.id)).toEqual([other.id]);
  expect(history(parent.id).map((entry) => entry.action)).toEqual(expect.arrayContaining(["comment_edited", "comment_deleted"]));
});

test("another person's comment blocks removal atomically unless a workspace manager removes it", async () => {
  const author = member("member", "full"), editor = member("member", "full");
  const leaf = await create("# Leaf"), parent = await create(`# Parent\n\nDepends on !${leaf.number}`);
  expect((await request(`issues/${parent.id}/comments`, "POST", { body: `Depends on !${leaf.number}` }, author.cookie)).status).toBe(200);
  const blocked = await removeEdges([{ issueId: parent.id, dependencyId: leaf.id }], editor.cookie);
  expect(blocked.status).toBe(409);
  expect(blocked.data.error).toContain("comment by someone else");
  expect((await read(parent.id)).issue.body).toBe(`# Parent\n\nDepends on !${leaf.number}`);
  expect(await prerequisites(parent.id)).toEqual([leaf.id]);
  // A workspace administrator may edit any comment, as in the comment editor.
  expect((await removeEdges([{ issueId: parent.id, dependencyId: leaf.id }])).status).toBe(200);
  expect(await prerequisites(parent.id)).toEqual([]);
  expect((await read(parent.id)).comments).toEqual([]);
});

test("permissions, validation and forms that cannot be edited safely change nothing", async () => {
  const reader = member("member", "read");
  const leaf = await create("# Leaf"), parent = await create(`# Parent\n\nDepends on !${leaf.number}`);
  expect((await removeEdges([{ issueId: parent.id, dependencyId: leaf.id }], reader.cookie)).status).toBe(403);
  expect((await removeEdges([{ issueId: parent.id, dependencyId: parent.id }])).status).toBe(400);
  expect((await removeEdges([{ issueId: parent.id, dependencyId: "999999" }])).status).toBe(404);
  expect((await request("issues/dependencies/remove", "POST", { edges: [] })).status).toBe(400);
  expect((await request("issues/dependencies/remove", "POST", { edges: [{ issueId: parent.id, dependencyId: leaf.id, extra: 1 }] })).status).toBe(400);
  const draft = await create("# Draft", { state: "draft" });
  expect((await removeEdges([{ issueId: draft.id, dependencyId: leaf.id }])).status).toBe(400);
  const entity = await create(`# Entity\n\nDepends on &#33;${leaf.number}`);
  expect(await prerequisites(entity.id)).toEqual([leaf.id]);
  const refused = await removeEdges([{ issueId: entity.id, dependencyId: leaf.id }, { issueId: parent.id, dependencyId: leaf.id }]);
  expect(refused.status).toBe(409);
  expect(refused.data.error).toContain(`!${entity.number}`);
  // The batch is atomic: the editable parent keeps its dependency too.
  expect(await prerequisites(parent.id)).toEqual([leaf.id]);
  expect((await read(parent.id)).issue.body).toBe(`# Parent\n\nDepends on !${leaf.number}`);
});

test("canvas previews follow edge edits without saving the canvas", async () => {
  const leaf = await create("# Leaf"), middle = await create("# Middle"), root = await create("# Root");
  const draft = { rootIds: [root.id], hiddenIds: [], positions: {}, revision: 0 };
  expect((await request("me/canvas/preview", "POST", draft)).data.edges).toEqual([]);
  expect((await request("issues/dependencies", "POST", { issueIds: [root.id], dependencyIds: [middle.id] })).status).toBe(200);
  expect((await request("issues/dependencies", "POST", { issueIds: [middle.id], dependencyIds: [leaf.id] })).status).toBe(200);
  const connected = await request("me/canvas/preview", "POST", draft);
  expect(connected.data.edges).toEqual([{ source: root.id, target: middle.id }, { source: middle.id, target: leaf.id }]);
  expect((await removeEdges([{ issueId: root.id, dependencyId: middle.id }])).status).toBe(200);
  const removed = await request("me/canvas/preview", "POST", draft);
  expect(removed.data.issues.map((issue: { id: string }) => issue.id)).toEqual([root.id]);
  expect(removed.data.edges).toEqual([]);
  expect(app.db.query("SELECT * FROM dependency_canvases").all()).toEqual([]);
});
