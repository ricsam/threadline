import { afterEach, beforeEach, expect, test } from "bun:test";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "./app";

// Local-only regression coverage: each test owns exactly its mkdtemp directory.
type Account = { id: string; cookie: string };
type Issue = { id: string; number: number; title: string; updatedAt: string; state: string; closeReason?: string | null; duplicateOfId?: string | null; deadline?: { at: string } | null };
let directory: string, app: ReturnType<typeof createApp>;
let admin: Account, member: Account, reader: Account;
const project = { id: randomUUID(), slug: "alpha" };
const timestamp = "2026-01-01T00:00:00.000Z";
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aX1sAAAAASUVORK5CYII=", "base64");

function session(userId: string) {
  const token = randomBytes(32).toString("base64url");
  app.db.query("INSERT INTO sessions VALUES (?,?,?)").run(createHash("sha256").update(token).digest("hex"), userId, Date.now() + 60000);
  return `session=${token}`;
}
function account(name: string, role: "admin" | "member", access: "full" | "read", systemRole: "admin" | "member" = "member"): Account {
  const id = randomUUID();
  app.db.query("INSERT INTO users(id,name,email,role,createdAt) VALUES (?,?,?,?,?)").run(id, name, `${id}@test.invalid`, systemRole, timestamp);
  app.db.query("INSERT OR IGNORE INTO workspace_members(workspaceId,userId,role,defaultAccess) VALUES ('default',?,?,?)").run(id, role, access);
  return { id, cookie: session(id) };
}
function apiKey(userId: string, write: boolean) {
  const value = `tlk_${randomBytes(32).toString("base64url")}`;
  app.db.query("INSERT INTO api_keys(id,userId,hash,name,prefix,scopes,source,createdAt,expiresAt) VALUES (?,?,?,?,?,?,'manual',?,?)")
    .run(randomUUID(), userId, createHash("sha256").update(value).digest("hex"), "Local test", value.slice(0, 12), JSON.stringify(write ? ["read", "write"] : ["read"]), timestamp, "2099-01-01T00:00:00.000Z");
  return value;
}
async function request(path: string, method = "GET", body?: unknown, auth: Account = admin) {
  const response = await app.request(`/api/${path}`, { method, headers: { Cookie: auth.cookie, Origin: "http://localhost:3000", "Content-Type": "application/json", "X-Workspace-Slug": "test" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: response.status, data: await response.json() };
}
async function create(body: string, extra: Record<string, unknown> = {}, auth: Account = admin) {
  const result = await request(`projects/${project.slug}/issues`, "POST", { body, ...extra }, auth);
  expect(result.status).toBe(200);
  return result.data.issue as Issue;
}
async function upload(name: string, auth: Account = admin) {
  const form = new FormData();
  form.set("file", new File([new Uint8Array(png)], name, { type: "image/png" }));
  const response = await app.request("/api/uploads", { method: "POST", headers: { Cookie: auth.cookie, Origin: "http://localhost:3000", "X-Workspace-Slug": "test" }, body: form });
  expect(response.status).toBe(200);
  return (await response.json()).attachment as { id: string; url: string };
}
const remove = (id: string, auth: Account = admin, query = "") => request(`issues/${id}${query}`, "DELETE", undefined, auth);
const exists = (id: string) => !!app.db.query("SELECT 1 FROM issues WHERE id=?").get(id);
const count = (sql: string, ...params: string[]) => (app.db.query(`SELECT COUNT(*) AS n FROM ${sql}`).get(...params) as { n: number }).n;

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "threadline-issue-deletion-"));
  app = createApp({ dataDir: directory, baseUrl: "http://localhost:3000", production: false, encryptionKey: Buffer.alloc(32, 23).toString("base64"), migrationWorkspaceSlug: "test", pluginDefinitions: [] });
  admin = account("Admin", "admin", "full");
  member = account("Member", "member", "full");
  reader = account("Reader", "member", "read");
  app.db.query("INSERT INTO projects(id,slug,name,description,createdAt,workspaceId,creatorId) VALUES (?,?,'Alpha','',?,'default',?)").run(project.id, project.slug, timestamp, admin.id);
});
afterEach(async () => { await app.plugins.close(); app.db.close(); rmSync(directory, { recursive: true, force: true }); });

test("an administrator deletes an issue with everything kept only about it", async () => {
  const only = await upload("only.png"), shared = await upload("shared.png");
  const keeper = await create(`# Keeper\n![Shared](${shared.url})`);
  const duplicate = await create("# Duplicate report");
  const victim = await create(`# Victim secret title\n![Only](${only.url}) ![Shared](${shared.url})\n[@Member](mention:${member.id}) #test`, { lane: "todo" });
  expect((await request(`issues/${victim.id}/comments`, "POST", { body: `A comment ![Again](${only.url})` })).status).toBe(200);
  // The keeper depends on the victim and follows it on the board, so its history names the victim.
  const keeperBody = `# Keeper\n![Shared](${shared.url})\n\nDepends on !${victim.number}`;
  expect((await request(`issues/${keeper.id}`, "PATCH", { body: keeperBody })).status).toBe(200);
  expect((await request(`projects/${project.slug}/board/issues`, "POST", { issueIds: [keeper.id], lane: "todo" })).status).toBe(200);
  expect((await request(`issues/${duplicate.id}/close`, "POST", { reason: "duplicate", duplicateOfId: victim.id })).status).toBe(200);
  const canvas = (await request("views", "POST", { name: "Plan", kind: "canvas" })).data.view as { id: string };
  const saved = await request(`views/${canvas.id}/canvas`, "PUT", { rootIds: [victim.id, keeper.id], hiddenIds: [], positions: { [victim.id]: { x: 0, y: 0 }, [keeper.id]: { x: 300, y: 0 } }, sides: { [victim.id]: { right: "dependencies" } }, revision: 0 });
  expect(saved.status).toBe(200);
  const board = (await request("views", "POST", { name: "Board", kind: "board" })).data.view as { id: string };
  app.db.query("INSERT INTO view_board_cards VALUES (?,?,'todo',0),(?,?,'todo',1)").run(board.id, victim.id, board.id, keeper.id);
  app.db.query("INSERT INTO view_board_synced_cards VALUES (?,?,'todo',2)").run(board.id, victim.id);
  app.db.query("INSERT INTO plugin_links VALUES ('github',?,'pull:1','Open PR #1','https://github.com/example/repo/pull/1','Open','info')").run(victim.id);
  app.db.query("INSERT INTO workspace_plugin_state VALUES ('default','r5d',?,'[]'),('default','github',?,'\"2026-01-01T00:00:00Z\"'),('default','r5d',?,'[]')")
    .run(`manual:${victim.id}`, `pullUpdated:${victim.id}:1`, `manual:${keeper.id}`);
  expect(JSON.stringify(app.db.query("SELECT changes FROM issue_history WHERE issueId=?").all(keeper.id))).toContain("Victim secret title");
  expect(count("issues WHERE workspaceId='default'")).toBe(3);
  // The mention notified the member; the comment joined that notification.
  expect(count("notifications WHERE issueId=? AND userId=?", victim.id, member.id)).toBe(1);
  expect((await request("notifications", "GET", undefined, member)).data.unreadCount).toBe(1);

  const deleted = await remove(victim.id);
  expect(deleted).toEqual({ status: 200, data: { ok: true, deleted: [{ id: victim.id, number: victim.number, title: "Victim secret title" }] } });

  expect((await request(`issues/${victim.id}`)).status).toBe(404);
  expect((await request(`issues/by-number/${victim.number}`)).status).toBe(404);
  expect((await remove(victim.id)).status).toBe(404);
  expect(((await request("issues")).data.issues as Issue[]).map((issue) => issue.id).sort()).toEqual([keeper.id, duplicate.id].sort());
  for (const table of ["comments", "issue_history", "notifications", "board_issues", "issue_tagged_users", "issue_attachments", "plugin_links", "view_board_cards", "view_board_synced_cards"])
    expect(count(`${table} WHERE issueId=?`, victim.id)).toBe(0);
  expect(count("view_board_cards WHERE issueId=?", keeper.id)).toBe(1);
  expect(count("notification_events")).toBe(0);
  const inbox = (await request("notifications", "GET", undefined, member)).data as { notifications: unknown[]; unreadCount: number };
  expect({ notifications: inbox.notifications, unreadCount: inbox.unreadCount }).toEqual({ notifications: [], unreadCount: 0 });
  expect((await request(`projects/${project.slug}/board`)).data.board.cards).toEqual([{ issueId: keeper.id, lane: "todo" }]);
  expect((await request(`projects/${project.slug}`)).data.project.issueCount).toBe(2);
  // Only the file no other issue references is gone, from the database and the disk.
  expect(count("attachments WHERE id=?", only.id)).toBe(0);
  expect(existsSync(join(directory, "uploads", only.id))).toBe(false);
  expect(existsSync(join(directory, "uploads", shared.id))).toBe(true);
  expect((await app.request(shared.url, { headers: { Cookie: reader.cookie } })).status).toBe(200);
  expect((await app.request(only.url, { headers: { Cookie: admin.cookie } })).status).toBe(404);
  // Other issues keep their content; references to the deleted issue stop resolving.
  const kept = (await request(`issues/${keeper.id}`)).data.issue as Issue & { body: string };
  expect(kept.body).toBe(keeperBody);
  expect(kept.updatedAt).not.toBe(victim.updatedAt);
  expect((await request(`issues/${keeper.id}/dependencies`)).data.dependencies).toEqual([]);
  const closed = (await request(`issues/${duplicate.id}`)).data.issue as Issue;
  expect({ state: closed.state, closeReason: closed.closeReason, duplicateOfId: closed.duplicateOfId }).toEqual({ state: "closed", closeReason: "duplicate", duplicateOfId: null });
  const history = (await request(`issues/${keeper.id}/history`)).data.history as { changes: { field: string; after: { previous: unknown } | null }[] }[];
  expect(history.flatMap((entry) => entry.changes).find((change) => change.field === "boardOrder")?.after?.previous).toEqual({ unavailable: true });
  expect(JSON.stringify(app.db.query("SELECT changes FROM issue_history").all())).not.toContain("Victim secret title");
  // Canvases forget it without a new revision; plugin state about it goes, other issues' stays.
  const shown = (await request(`views/${canvas.id}/canvas`)).data;
  expect(shown.canvas.rootIds).toEqual([keeper.id]);
  expect(shown.canvas.revision).toBe(saved.data.canvas.revision);
  expect((app.db.query("SELECT config FROM views WHERE id=?").get(canvas.id) as { config: string }).config).not.toContain(`"${victim.id}"`);
  expect((app.db.query("SELECT key FROM workspace_plugin_state ORDER BY key").all() as { key: string }[]).map((row) => row.key)).toEqual([`manual:${keeper.id}`]);
  // Numbers are never reused.
  expect((await create("# After deletion")).number).toBe(victim.number + 1);
});

test("only workspace owners and administrators delete published issues; authors delete their own drafts", async () => {
  const published = await create("# Member's published issue", {}, member);
  expect(await remove(published.id, member)).toEqual({ status: 403, data: { error: "Only workspace owners and administrators can delete published issues" } });
  expect((await remove(published.id, reader)).status).toBe(403);
  expect(exists(published.id)).toBe(true);

  const draft = await create("# Member's draft", { state: "draft" }, member);
  // Personal drafts stay invisible to everyone else, administrators included.
  expect((await remove(draft.id)).status).toBe(404);
  expect((await remove(draft.id, member)).status).toBe(200);
  expect(exists(draft.id)).toBe(false);

  // Ownership alone is enough, as for managing the workspace.
  app.db.query("UPDATE workspaces SET ownerId=? WHERE id='default'").run(member.id);
  expect((await remove(published.id, member)).status).toBe(200);
  const another = await create("# Another");
  const instanceAdmin = account("Instance admin", "member", "read", "admin");
  expect((await remove(another.id, instanceAdmin)).status).toBe(200);

  // Archived projects stay read-only until restored; authorization comes first.
  const archived = await create("# In an archived project");
  const { revision } = (await request(`projects/${project.slug}`)).data.project as { revision: number };
  expect((await request(`projects/${project.slug}`, "PATCH", { archived: true, expectedRevision: revision })).status).toBe(200);
  app.db.query("UPDATE workspaces SET ownerId=NULL WHERE id='default'").run();
  expect((await remove(archived.id, member)).status).toBe(403);
  expect(await remove(archived.id)).toEqual({ status: 409, data: { error: "Project is archived" } });
  expect((await request(`projects/${project.slug}`, "PATCH", { archived: false })).status).toBe(200);
  expect((await remove(archived.id)).status).toBe(200);

  // API keys need the write scope, and invalid IDs are simply not found.
  const target = await create("# Through an API key");
  const call = (key: string) => app.request(`/api/issues/${target.id}`, { method: "DELETE", headers: { Authorization: `Bearer ${key}`, "X-Workspace-Slug": "test" } });
  expect((await call(apiKey(admin.id, false))).status).toBe(403);
  expect((await call(apiKey(admin.id, true))).status).toBe(200);
  for (const id of ["abc", "0", "999999"]) expect((await remove(id)).status).toBe(404);
});

test("every author deletes their own drafts, whatever their permission and in archived projects", async () => {
  const creator = account("Creator", "member", "full");
  app.db.query("UPDATE workspace_members SET defaultAccess='create-issue' WHERE userId=?").run(creator.id);
  const limited = account("Read and create", "member", "full");
  app.db.query("UPDATE workspace_members SET defaultAccess='read+create-issue' WHERE userId=?").run(limited.id);
  const drafts = [];
  for (const author of [creator, limited, member]) drafts.push(await create(`# Draft ${author.id}`, { state: "draft" }, author));
  const published = await create("# Published before archiving");
  const { revision } = (await request(`projects/${project.slug}`)).data.project as { revision: number };
  expect((await request(`projects/${project.slug}`, "PATCH", { archived: true, expectedRevision: revision })).status).toBe(200);
  // Members without Full access could never restore the project themselves.
  expect((await request(`projects/${project.slug}`, "PATCH", { archived: false }, limited)).status).toBe(403);
  // Drafts stay their author's alone; the archive still protects published issues.
  expect((await remove(drafts[0]!.id, limited)).status).toBe(404);
  expect(await remove(published.id)).toEqual({ status: 409, data: { error: "Project is archived" } });
  expect((await remove(drafts[0]!.id, creator)).status).toBe(200);
  expect((await request("issues/delete", "POST", { issueIds: [drafts[1]!.id] }, limited)).status).toBe(200);
  expect((await remove(drafts[2]!.id, member)).status).toBe(200);
  expect(drafts.some((draft) => exists(draft.id))).toBe(false);
  expect(exists(published.id)).toBe(true);
});

test("bulk deletion deletes every selected issue or none of them", async () => {
  const [a, b, c] = [await create("# A"), await create("# B"), await create("# C")];
  const theirs = await create("# Theirs", {}, member), draft = await create("# Their draft", { state: "draft" }, member);
  const bulk = (issueIds: string[], auth: Account = admin) => request("issues/delete", "POST", { issueIds }, auth);
  expect((await bulk([a.id, b.id, "999999"])).status).toBe(404);
  expect((await bulk([a.id, draft.id])).status).toBe(404);
  expect((await bulk([theirs.id, draft.id], member)).status).toBe(403);
  expect((await bulk([a.id, a.id])).status).toBe(400);
  expect((await bulk([])).status).toBe(400);
  expect([a, b, c, theirs, draft].every((issue) => exists(issue.id))).toBe(true);
  const result = await bulk([c.id, a.id, theirs.id]);
  expect(result).toEqual({ status: 200, data: { ok: true, deleted: [c, a, theirs].map(({ id, number, title }) => ({ id, number, title })) } });
  expect([a, c, theirs].some((issue) => exists(issue.id))).toBe(false);
  expect(exists(b.id) && exists(draft.id)).toBe(true);
  expect((await bulk([draft.id], member)).status).toBe(200);
});

test("a stale expectedUpdatedAt keeps the issue", async () => {
  const issue = await create("# Edited meanwhile");
  expect((await request(`issues/${issue.id}/comments`, "POST", { body: "New activity" })).status).toBe(200);
  expect(await remove(issue.id, admin, `?expectedUpdatedAt=${encodeURIComponent(issue.updatedAt)}`))
    .toEqual({ status: 409, data: { error: "Issue changed since it was read; read it again before deleting" } });
  expect((await remove(issue.id, admin, "?expectedUpdatedAt=yesterday")).status).toBe(400);
  const latest = (await request(`issues/${issue.id}`)).data.issue as Issue;
  expect((await remove(issue.id, admin, `?expectedUpdatedAt=${encodeURIComponent(latest.updatedAt)}`)).status).toBe(200);
});

test("deleting a deadline's source updates the schedule of the issues that remain", async () => {
  const child = await create("# Child");
  const parent = await create(`# Parent\nDepends on !${child.number}`);
  const deadline = await request(`issues/${parent.id}/deadline`, "PATCH", { deadlineAt: "2030-01-10T12:00:00.000Z", expectedUpdatedAt: parent.updatedAt });
  expect(deadline.status).toBe(200);
  expect(((await request(`issues/${child.id}`)).data.issue as Issue).deadline?.at).toBe("2030-01-10T12:00:00.000Z");
  // The parent holds the workspace's only deadline, so none remains afterwards.
  expect((await remove(parent.id)).status).toBe(200);
  expect(((await request(`issues/${child.id}`)).data.issue as Issue).deadline).toBeNull();
  const changes = (app.db.query("SELECT changes FROM issue_history WHERE issueId=? ORDER BY id DESC LIMIT 1").get(child.id) as { changes: string }).changes;
  expect(JSON.parse(changes)).toEqual([{ field: "effectiveDeadline", before: "2030-01-10T12:00:00.000Z", after: null }]);
});
