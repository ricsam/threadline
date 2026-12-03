import { afterEach, beforeEach, expect, test } from "bun:test";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "./app";
import { openDatabase } from "./db";
import { deadlineService } from "./issue-deadlines";
import { markdownReferenceStats } from "./markdown-references";
import type { User } from "../shared/types";

let directory: string, app: ReturnType<typeof createApp>, key: string, owner: string;
const timestamp = "2026-01-01T00:00:00.000Z";
const early = "2027-01-01T00:00:00.000Z", late = "2027-02-01T00:00:00.000Z";
function token(userId: string) {
  const value = `tlk_${randomBytes(32).toString("base64url")}`;
  app.db.query("INSERT INTO api_keys(id,userId,hash,name,prefix,scopes,source,createdAt,expiresAt) VALUES (?,?,?,?,?,?,'manual',?,?)")
    .run(randomUUID(), userId, createHash("sha256").update(value).digest("hex"), "Test", value.slice(0, 12), '["read","write"]', timestamp, "2099-01-01T00:00:00.000Z");
  return value;
}
async function request(path: string, method = "GET", body?: unknown, bearer = key) {
  const response = await app.request(`/api/${path}`, { method, headers: { Authorization: `Bearer ${bearer}`, "Content-Type": "application/json", "X-Workspace-Slug": "test" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: response.status, data: await response.json() };
}
async function create(body: string, extra = {}) {
  const result = await request("issues", "POST", { body, ...extra });
  expect(result.status).toBe(200); return result.data.issue;
}
async function get(id: string) { return (await request(`issues/${id}`)).data.issue; }
async function deadline(id: string, deadlineAt: string | null) {
  return request(`issues/${id}/deadline`, "PATCH", { deadlineAt, expectedUpdatedAt: (await get(id)).updatedAt });
}
beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "threadline-deadline-test-"));
  app = createApp({ dataDir: directory, baseUrl: "http://localhost:3000", production: false, encryptionKey: Buffer.alloc(32, 17).toString("base64"), migrationWorkspaceSlug: "test", pluginDefinitions: [] });
  owner = randomUUID();
  app.db.query("INSERT INTO users(id,name,email,role,createdAt) VALUES (?,'Owner',?,'member',?)").run(owner, `${owner}@test.invalid`, timestamp);
  app.db.query("INSERT INTO workspace_members(workspaceId,userId,role,defaultAccess) VALUES ('default',?,'member','full')").run(owner);
  key = token(owner);
});
afterEach(async () => { await app.plugins.close(); app.db.close(); rmSync(directory, { recursive: true, force: true }); });

test("chains and diamonds use earliest explicit ancestor and latest explicit descendant; clear recomputes history", async () => {
  const child = await create("# Child");
  const mid = await create(`# Middle\nDepends on !${child.number}`);
  const parent = await create(`# Parent\nDepends on !${mid.number}`);
  const other = await create(`# Other\nDepends on !${child.number}`);
  expect((await deadline(parent.id, late)).status).toBe(200);
  expect((await deadline(other.id, early)).status).toBe(200);
  expect((await get(child.id)).deadline).toMatchObject({ at: early, source: { id: other.id }, inherited: true });
  expect((await deadline(child.id, late)).status).toBe(409);
  expect((await deadline(child.id, early)).status).toBe(200);
  expect((await request(`issues/${parent.id}/deadline`)).data.min).toMatchObject({ at: early, issue: { id: child.id } });
  expect((await deadline(parent.id, "2026-12-01T00:00:00Z")).status).toBe(409);
  expect((await deadline(child.id, null)).status).toBe(200);
  expect((await deadline(other.id, null)).status).toBe(200);
  expect((await get(child.id)).deadline).toMatchObject({ at: late, source: { id: parent.id } });
  const history = (await request(`issues/${child.id}/history`)).data.history;
  expect(history.flatMap((h: any) => h.changes).some((c: any) => c.field === "effectiveDeadline" && c.before === early && c.after === late)).toBe(true);
  expect((await request("issues")).data.issues.find((i: any) => i.id === child.id).deadline.at).toBe(late);
});

test("graph mutation and comment conflicts roll back atomically; cycles allow equality", async () => {
  const a = await create("# A"), b = await create("# B");
  await deadline(a.id, early); await deadline(b.id, late);
  const before = await get(a.id);
  const body = `# A\nDependencies: !${b.number}`;
  expect((await request(`issues/${a.id}`, "PATCH", { body })).status).toBe(409);
  expect((await get(a.id)).body).toBe(before.body);
  expect((await request(`issues/${a.id}/comments`, "POST", { body })).status).toBe(409);
  expect((await request(`issues/${a.id}`)).data.comments).toEqual([]);
  expect((await get(a.id)).updatedAt).toBe(before.updatedAt);
  const comment = (await request(`issues/${a.id}/comments`, "POST", { body: "Original" })).data.comment;
  expect((await request(`comments/${comment.id}`, "PATCH", { body, expectedUpdatedAt: comment.updatedAt })).status).toBe(409);
  expect((await request(`issues/${a.id}`)).data.comments[0].body).toBe("Original");
  await deadline(b.id, early);
  expect((await request(`issues/${a.id}`, "PATCH", { body })).status).toBe(200);
  expect((await request(`issues/${b.id}/comments`, "POST", { body: `Blocked by !${a.number}` })).status).toBe(200);
  expect((await deadline(a.id, late)).status).toBe(409);
  expect((await deadline(b.id, "2026-12-01T00:00:00Z")).status).toBe(409);
  expect((await deadline(a.id, null)).status).toBe(200);
  expect((await get(a.id)).deadline.at).toBe(early);
});

test("editing and deleting comment directives recomputes inherited deadline", async () => {
  const child = await create("# Child"), parent = await create("# Parent");
  await deadline(parent.id, early);
  const comment = (await request(`issues/${parent.id}/comments`, "POST", { body: `Depends on !${child.number}` })).data.comment;
  expect((await get(child.id)).deadline.at).toBe(early);
  await request(`comments/${comment.id}`, "PATCH", { body: "No relation", expectedUpdatedAt: comment.updatedAt });
  expect((await get(child.id)).deadline).toBeNull();
  await request(`comments/${comment.id}`, "PATCH", { body: `Depends on !${child.number}` });
  expect((await get(child.id)).deadline.at).toBe(early);
  await request(`comments/${comment.id}`, "DELETE");
  expect((await get(child.id)).deadline).toBeNull();
});

test("draft schedule is isolated until atomic publishing validation", async () => {
  const child = await create("# Child"); await deadline(child.id, late);
  const draft = await create(`# Draft\nDepends on !${child.number}`, { state: "draft" });
  expect((await deadline(draft.id, early)).status).toBe(200);
  expect((await request(`issues/${draft.id}`, "PATCH", { state: "open" })).status).toBe(409);
  expect((await get(draft.id)).state).toBe("draft");
  await deadline(draft.id, late);
  expect((await request(`issues/${draft.id}`, "PATCH", { state: "open" })).status).toBe(200);
});

test("hidden ancestors and descendants constrain writes but never disclose references", async () => {
  const projectId = randomUUID();
  app.db.query("INSERT INTO projects(id,slug,name,description,createdAt,workspaceId,creatorId) VALUES (?,'secret','Secret','',?,'default',?)").run(projectId, timestamp, owner);
  const child = await create("# Public child"), parent = await create(`# Secret parent\nDepends on !${child.number}`, { projectId });
  await deadline(parent.id, early);
  const viewer = randomUUID();
  app.db.query("INSERT INTO users(id,name,email,role,createdAt) VALUES (?,'Viewer',?,'member',?)").run(viewer, `${viewer}@test.invalid`, timestamp);
  app.db.query("INSERT INTO workspace_members(workspaceId,userId,role,defaultAccess) VALUES ('default',?,'member','full')").run(viewer);
  app.db.query("INSERT INTO workspace_project_access(workspaceId,userId,projectId,access) VALUES ('default',?,?,'none')").run(viewer, projectId);
  const bearer = token(viewer);
  const current = (await request(`issues/${child.id}`, "GET", undefined, bearer)).data.issue;
  expect(current.deadline).toEqual({ at: early, source: null, inherited: true });
  const constraints = await request(`issues/${child.id}/deadline`, "GET", undefined, bearer);
  expect(constraints.data.max).toEqual({ at: early, issue: null });
  const rejected = await request(`issues/${child.id}/deadline`, "PATCH", { deadlineAt: late, expectedUpdatedAt: current.updatedAt }, bearer);
  expect(rejected.status).toBe(409);
  expect(JSON.stringify(rejected.data)).not.toContain("Secret parent");
  expect(rejected.data.deadlineConstraints.max.issue).toBeNull();
  await deadline(child.id, early);
  const grandparent = await create(`# Public ancestor\nDepends on !${parent.number}`);
  const min = (await request(`issues/${grandparent.id}/deadline`, "GET", undefined, bearer)).data.min;
  expect(min).toEqual({ at: early, issue: { id: child.id, number: child.number, title: child.title, state: "open" } });
  await deadline(child.id, null);
  expect((await request(`issues/${grandparent.id}/deadline`, "GET", undefined, bearer)).data.min).toEqual({ at: early, issue: null });
  await deadline(parent.id, null); await deadline(grandparent.id, late);
  expect((await request(`issues/${child.id}`, "GET", undefined, bearer)).data.issue.deadline).toMatchObject({ at: late, source: { id: grandparent.id } });
});

test("optimistic concurrency, invalid date, timezone normalization and persistence", async () => {
  const a = await create("# A");
  expect((await deadline(a.id, "2027-01-01T02:00:00+02:00")).data.deadlineAt).toBe(early);
  expect((await get(a.id)).updatedAt).toBe((await deadline(a.id, early)).data.updatedAt);
  expect((await request(`issues/${a.id}/deadline`, "PATCH", { deadlineAt: late, expectedUpdatedAt: a.updatedAt })).status).toBe(409);
  expect((await deadline(a.id, "tomorrow")).status).toBe(400);
  const db = openDatabase(join(directory, "app.sqlite"));
  expect((db.query("SELECT deadlineAt FROM issues WHERE id=?").get(a.id) as any).deadlineAt).toBe(early);
  expect((db.query("SELECT MAX(version) AS version FROM migrations").get() as any).version).toBe(41);
  db.close();
});

test("read-only and archived projects cannot configure deadlines; lane comments roll back", async () => {
  const p = (await request("projects", "POST", { name: "Actions", slug: "actions", description: "" })).data.project;
  const a = await create("# A", { projectId: p.id }), b = await create("# B");
  await deadline(a.id, early); await deadline(b.id, late);
  const board = (await request("projects/actions/board")).data.board;
  expect((await request("projects/actions/board", "PATCH", { lanes: board.lanes, laneTriggers: { todo: [{ type: "comment", body: `Depends on !${b.number}` }] } })).status).toBe(200);
  expect((await request("projects/actions/board/issues", "POST", { issueIds: [a.id], lane: "todo" })).status).toBe(409);
  expect((await request(`issues/${a.id}`)).data.comments).toEqual([]);
  expect((await request("projects/actions/board")).data.board.cards).toEqual([]);
  app.db.query("UPDATE projects SET archivedAt=? WHERE id=?").run(timestamp, p.id);
  expect((await deadline(a.id, early)).status).toBe(409);
  app.db.query("UPDATE workspace_members SET defaultAccess='read' WHERE userId=?").run(owner);
  // Another creator avoids the deliberate creator write privilege.
  const reader = randomUUID();
  app.db.query("INSERT INTO users(id,name,email,role,createdAt) VALUES (?,'Reader',?,'member',?)").run(reader, `${reader}@test.invalid`, timestamp);
  app.db.query("INSERT INTO workspace_members(workspaceId,userId,role,defaultAccess) VALUES ('default',?,'member','read')").run(reader);
  const current = await get(b.id);
  expect((await request(`issues/${b.id}/deadline`, "PATCH", { deadlineAt: early, expectedUpdatedAt: current.updatedAt }, token(reader))).status).toBe(403);
});

test("additive migration preserves old issues and repeated opening preserves deadlines", () => {
  const path = join(directory, "migration.sqlite"), db = openDatabase(path, 31);
  db.query("INSERT INTO users(id,name,email,role,createdAt) VALUES ('owner','Owner','migration@test.invalid','admin',?)").run(timestamp);
  db.query(`INSERT INTO issues(workspaceId,number,projectId,title,body,status,priority,labels,authorId,createdAt,updatedAt,isDraft) VALUES ('default',1,NULL,'Keep','# Keep','backlog','none','[]','owner',?,?,0)`).run(timestamp, timestamp);
  db.close();
  const migrated = openDatabase(path);
  expect(migrated.query("SELECT body,deadlineAt FROM issues").get()).toEqual({ body: "# Keep", deadlineAt: null });
  migrated.query("UPDATE issues SET deadlineAt=?").run(early); migrated.close();
  const reopened = openDatabase(path);
  expect((reopened.query("SELECT deadlineAt FROM issues").get() as any).deadlineAt).toBe(early); reopened.close();
});

test("no-deadline workspaces beyond the dependency cap remain readable and writable", async () => {
  app.db.transaction(() => {
    const insert = app.db.query(`INSERT INTO issues(workspaceId,number,projectId,title,body,status,priority,labels,authorId,createdAt,updatedAt,isDraft) VALUES ('default',?,NULL,'Large','# Large','backlog','none','[]',?,?,?,0)`);
    for (let i = 1; i <= 10001; i++) insert.run(i, owner, timestamp, timestamp);
  })();
  expect((await request("issues/1")).status).toBe(200);
  expect((await request("issues/1", "PATCH", { body: "# Edited" })).status).toBe(200);
});

test("deterministic random cyclic graph bounds match a BFS oracle", () => {
  const user = { id: owner, role: "member", workspaceId: "default", workspaceSlug: "test" } as User;
  const service = deadlineService(app.db, "http://localhost:3000", () => {});
  let seed = 71819;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  for (let iteration = 0; iteration < 35; iteration++) {
    app.db.query("DELETE FROM issues").run();
    const count = 15, dates: (string | null)[] = [], links: number[][] = [];
    for (let i = 0; i < count; i++) {
      dates.push(random() < 0.4 ? null : new Date(Date.UTC(2027, 0, 1 + Math.floor(random() * 8))).toISOString());
      links.push(Array.from({ length: count }, (_, n) => n).filter((n) => n !== i && random() < 0.15));
    }
    for (let i = 0; i < count; i++) app.db.query(`INSERT INTO issues(id,workspaceId,number,projectId,title,body,status,priority,labels,authorId,createdAt,updatedAt,isDraft,deadlineAt) VALUES (?,'default',?,NULL,?,?,'backlog','none','[]',?,?,?,0,?)`)
      .run(i + 1, i + 1, `Issue ${i}`, `# Issue ${i}\nDepends on ${links[i]!.map((n) => `!${n + 1}`).join(" ")}`, owner, timestamp, timestamp, dates[i]!);
    const graph = service.graph(user);
    for (let id = 0; id < count; id++) for (const ancestors of [false, true]) {
      const seen = new Set([id]), queue = [id];
      for (let index = 0; index < queue.length; index++) {
        const next = ancestors ? links.flatMap((targets, source) => targets.includes(queue[index]!) ? [source] : []) : links[queue[index]!]!;
        for (const n of next) if (!seen.has(n)) { seen.add(n); queue.push(n); }
      }
      const sources = queue.filter((n) => n !== id && dates[n]).sort((a, b) => (ancestors ? dates[a]!.localeCompare(dates[b]!) : dates[b]!.localeCompare(dates[a]!)) || a - b);
      const expected = sources[0];
      const actual = graph.constraints(String(id + 1))[ancestors ? "max" : "min"];
      expect(actual?.at ?? null).toBe(expected === undefined ? null : dates[expected]!);
      expect(actual?.issue?.id ?? null).toBe(expected === undefined ? null : String(expected + 1));
    }
  }
});

test("unrelated writes keep the built schedule; issue and comment edits rebuild it", async () => {
  const child = await create("# Child"), parent = await create("# Parent");
  await deadline(parent.id, early);
  await request(`issues/${parent.id}/comments`, "POST", { body: `Depends on !${child.number}` });
  expect((await get(child.id)).deadline.at).toBe(early);
  // Every Markdown body is read through the shared parse cache when the schedule is built.
  const reads = () => { const { hits, misses } = markdownReferenceStats(); return hits + misses; };
  const before = reads();
  // Plugins, API keys and sign-ins write all the time; none of it is issue content.
  app.db.query("INSERT INTO workspace_plugin_state VALUES ('default','r5d','feed','{\"cursor\":\"1\"}')").run();
  app.db.query("UPDATE api_keys SET lastUsedAt=?").run(new Date().toISOString());
  app.db.query("INSERT INTO sessions VALUES (?,?,?)").run(randomUUID(), owner, Date.now() + 60000);
  expect((await get(child.id)).deadline.at).toBe(early);
  expect((await request(`issues/${child.id}/deadline`)).data.max.at).toBe(early);
  expect(reads()).toBe(before);
  app.db.query("UPDATE comments SET body='No relation' WHERE issueId=?").run(parent.id);
  expect((await get(child.id)).deadline).toBeNull();
  expect(reads()).toBeGreaterThan(before);
});

test("a schedule built from content a transaction rolled back is never reused", async () => {
  const child = await create("# Child"), parent = await create(`# Parent\nDepends on !${child.number}`), other = await create("# Other");
  await deadline(parent.id, early);
  const user = { id: owner, role: "member", workspaceId: "default", workspaceSlug: "test" } as User;
  const service = deadlineService(app.db, "http://localhost:3000", () => {});
  expect(service.graph(user).effective(child.id)?.at).toBe(early);
  expect(() => app.db.transaction(() => {
    app.db.query("UPDATE issues SET body='# Parent' WHERE id=?").run(parent.id);
    expect(service.graph(user).effective(child.id)).toBeNull();
    throw new Error("rolled back");
  })()).toThrow("rolled back");
  expect(service.graph(user).effective(child.id)?.at).toBe(early);
  // As many content writes in a later transaction reach the same revision.
  app.db.transaction(() => {
    app.db.query("UPDATE issues SET title='Renamed' WHERE id=?").run(other.id);
    expect(service.graph(user).effective(child.id)?.at).toBe(early);
  })();
  expect(service.graph(user).effective(child.id)?.at).toBe(early);
});
