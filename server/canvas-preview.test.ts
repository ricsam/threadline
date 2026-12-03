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
async function request(path: string, method = "GET", body?: unknown, auth = cookie, workspace = "test") {
  const response = await app.request(`/api/${path}`, { method, headers: { Cookie: auth, Origin: "http://localhost:3000", "Content-Type": "application/json", "X-Workspace-Slug": workspace }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: response.status, data: await response.json() };
}
async function create(body: string, extra = {}) {
  const result = await request("issues", "POST", { body, ...extra });
  expect(result.status).toBe(200); return result.data.issue;
}
beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "threadline-canvas-preview-"));
  app = createApp({ dataDir: directory, baseUrl: "http://localhost:3000", production: false, encryptionKey: Buffer.alloc(32, 18).toString("base64"), migrationWorkspaceSlug: "test", pluginDefinitions: [] });
  owner = randomUUID();
  app.db.query("INSERT INTO users(id,name,email,role,createdAt) VALUES (?,'Owner',?,'member',?)").run(owner, `${owner}@test.invalid`, timestamp);
  app.db.query("INSERT INTO workspace_members(workspaceId,userId,role,defaultAccess) VALUES ('default',?,'member','full')").run(owner);
  cookie = session(owner);
});
afterEach(async () => { await app.plugins.close(); app.db.close(); rmSync(directory, { recursive: true, force: true }); });
const empty = () => ({ rootIds: [] as string[], hiddenIds: [] as string[], positions: {}, sides: {}, revision: 0 });

test("preview expands body/comment dependencies and hidden descendants without creating or updating storage", async () => {
  const leaf = await create("# Leaf"), mid = await create(`# Middle\nDepends on !${leaf.number}`), root = await create("# Root");
  await request(`issues/${root.id}/comments`, "POST", { body: `Depends on !${mid.number}` });
  const draft = { ...empty(), rootIds: [root.id], hiddenIds: [mid.id], positions: { [root.id]: { x: 123, y: 456 } } };
  const preview = await request("me/canvas/preview", "POST", draft);
  expect(preview.status).toBe(200);
  expect(preview.data.issues.map((i: any) => i.id)).toEqual([root.id, leaf.id]);
  expect(preview.data.canvas).toEqual(draft);
  expect(app.db.query("SELECT * FROM dependency_canvases").all()).toEqual([]);
  expect((await request("me/canvas")).data.canvas).toEqual(empty());
  expect((await request("me/canvas", "PUT", draft)).data.canvas.revision).toBe(1);
  const before = app.db.query("SELECT * FROM dependency_canvases").all();
  expect((await request("me/canvas/preview", "POST", empty())).status).toBe(200);
  expect(app.db.query("SELECT * FROM dependency_canvases").all()).toEqual(before);
  // A preview does not silently rebase a stale draft over another tab's save.
  expect((await request("me/canvas", "PUT", draft)).status).toBe(409);
});

test("preview filters inaccessible, draft and foreign-workspace roots; read-only members can preview private layouts", async () => {
  const visible = await create("# Visible"), draftIssue = await create("# Draft", { state: "draft" });
  const projectId = randomUUID();
  app.db.query("INSERT INTO projects(id,slug,name,description,createdAt,workspaceId,creatorId) VALUES (?,'secret','Secret','',?,'default',?)").run(projectId, timestamp, owner);
  const secret = await create("# Secret", { projectId });
  const viewer = randomUUID();
  app.db.query("INSERT INTO users(id,name,email,role,createdAt) VALUES (?,'Viewer',?,'member',?)").run(viewer, `${viewer}@test.invalid`, timestamp);
  app.db.query("INSERT INTO workspace_members(workspaceId,userId,role,defaultAccess) VALUES ('default',?,'member','read')").run(viewer);
  app.db.query("INSERT INTO workspace_project_access(workspaceId,userId,projectId,access) VALUES ('default',?,?,'none')").run(viewer, projectId);
  const result = await request("me/canvas/preview", "POST", { ...empty(), rootIds: [visible.id, secret.id, draftIssue.id, "999999"] }, session(viewer));
  expect(result.status).toBe(200);
  expect(result.data.canvas.rootIds).toEqual([visible.id]);
  expect(result.data.issues.map((i: any) => i.id)).toEqual([visible.id]);
  expect(JSON.stringify(result.data)).not.toContain("Secret");
  expect((await request("me/canvas/preview", "POST", empty(), cookie, "not-joined")).status).toBe(404);
  expect((await request("me/canvas/preview", "POST", empty(), "")).status).toBe(401);
});

test("preview validates settings and bounds without touching the saved canvas", async () => {
  for (const input of [{ ...empty(), rootIds: ["1", "1"] }, { ...empty(), rootIds: Array.from({ length: 101 }, (_, i) => String(i + 1)) }, { ...empty(), positions: { "1": { x: 1e8, y: 0 } } }, { ...empty(), revision: -1 }]) {
    expect((await request("me/canvas/preview", "POST", input)).status).toBe(400);
  }
  expect(app.db.query("SELECT * FROM dependency_canvases").all()).toEqual([]);
});
