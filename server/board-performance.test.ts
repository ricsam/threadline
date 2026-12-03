import { afterEach, beforeEach, expect, test } from "bun:test";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "./app";
import { contentRevision } from "./content-revision";
import { markdownReferenceStats } from "./markdown-references";

let directory: string;
let app: ReturnType<typeof createApp>;
let adminKey: string;
let adminId: string;
let memberId: string;
let memberKey: string;
const timestamp = "2026-01-01T00:00:00.000Z";

function createApiKey(userId: string) {
  const value = `tlk_${randomBytes(32).toString("base64url")}`;
  app.db.query(
    "INSERT INTO api_keys(id,userId,hash,name,prefix,scopes,source,createdAt,expiresAt) VALUES (?,?,?,?,?,?,'manual',?,?)",
  ).run(
    randomUUID(),
    userId,
    createHash("sha256").update(value).digest("hex"),
    "Test",
    value.slice(0, 12),
    '["read","write"]',
    timestamp,
    "2099-01-01T00:00:00.000Z",
  );
  return value;
}

async function req(path: string, method = "GET", body?: unknown, bearer = adminKey) {
  const response = await app.request(`/api/${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${bearer}`,
      "Content-Type": "application/json",
      "X-Workspace-Slug": "test",
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: response.status, data: await response.json() as any };
}

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "threadline-board-perf-"));
  app = createApp({
    dataDir: directory,
    baseUrl: "http://localhost:3000",
    production: false,
    encryptionKey: Buffer.alloc(32, 23).toString("base64"),
    migrationWorkspaceSlug: "test",
    pluginDefinitions: [],
  });
  adminId = randomUUID();
  memberId = randomUUID();
  app.db.query("INSERT INTO users(id,name,email,role,createdAt) VALUES (?,'Admin',?,'admin',?)").run(adminId, `${adminId}@test.invalid`, timestamp);
  app.db.query("INSERT INTO users(id,name,email,role,createdAt) VALUES (?,'Member',?,'member',?)").run(memberId, `${memberId}@test.invalid`, timestamp);
  app.db.query("INSERT OR REPLACE INTO workspace_members(workspaceId,userId,role,defaultAccess) VALUES ('default',?,'admin','full')").run(adminId);
  app.db.query("INSERT OR REPLACE INTO workspace_members(workspaceId,userId,role,defaultAccess) VALUES ('default',?,'member','read')").run(memberId);
  adminKey = createApiKey(adminId);
  memberKey = createApiKey(memberId);
});

afterEach(async () => {
  await app.plugins.close();
  app.db.close();
  rmSync(directory, { recursive: true, force: true });
});

test("batched issue list and external-links endpoints match single-issue serialization and ACLs", async () => {
  const p1 = (await req("projects", "POST", { name: "Alpha", slug: "alpha", description: "" })).data.project;
  const p2 = (await req("projects", "POST", { name: "Secret", slug: "secret", description: "" })).data.project;
  app.db.query("INSERT INTO workspace_project_access(workspaceId,userId,projectId,access) VALUES ('default',?,?,'none')").run(memberId, p2.id);

  const secretIssue = (await req(`projects/${p2.slug}/issues`, "POST", { body: "# Secret target" })).data.issue;
  const parent = (await req(`projects/${p1.slug}/issues`, "POST", { body: `# Parent\n\nMentions [@Member](mention:${memberId})` })).data.issue;
  const child = (await req(`projects/${p1.slug}/issues`, "POST", { body: `# Child\n\nDepends on !${parent.number} #bug` })).data.issue;
  const dup = (await req(`projects/${p1.slug}/issues`, "POST", { body: "# Dup of secret" })).data.issue;
  const memberOwn = (await req(`projects/${p1.slug}/issues`, "POST", { body: "# Member draft", state: "draft" }, adminKey)).data.issue;
  expect(memberOwn.state).toBe("draft");

  // Add comment, deadline (child depends on parent, so parent inherits child's deadline), and close dup as duplicate of secret issue.
  expect((await req(`issues/${child.id}/comments`, "POST", { body: "First comment" })).status).toBe(200);
  expect((await req(`issues/${child.id}/comments`, "POST", { body: "Second comment" })).status).toBe(200);
  const freshChild = (await req(`issues/${child.id}`)).data.issue;
  expect((await req(`issues/${child.id}/deadline`, "PATCH", { deadlineAt: "2027-06-01T00:00:00.000Z", expectedUpdatedAt: freshChild.updatedAt })).status).toBe(200);
  expect((await req(`issues/${dup.id}/close`, "POST", { reason: "duplicate", duplicateOfId: secretIssue.id })).status).toBe(200);

  // Verify admin project list matches single-issue GET field-for-field.
  const adminList = (await req(`projects/${p1.slug}/issues`)).data.issues as any[];
  expect(adminList.length).toBe(4);
  for (const item of adminList) {
    const single = (await req(`issues/${item.id}`)).data.issue;
    expect(item).toEqual(single);
  }

  // Verify member sees redacted duplicateOfId (secret issue hidden), excludes admin's draft, and has read access.
  const memberList = (await req(`projects/${p1.slug}/issues`, "GET", undefined, memberKey)).data.issues as any[];
  expect(memberList.map((i) => i.id)).not.toContain(memberOwn.id);
  const memberDup = memberList.find((i) => i.id === dup.id);
  expect(memberDup.duplicateOfId).toBeNull();
  const memberChild = memberList.find((i) => i.id === child.id);
  expect(memberChild.commentCount).toBe(2);
  expect(memberChild.access).toBe("read");
  expect(memberChild.deadline).toMatchObject({ at: "2027-06-01T00:00:00.000Z", inherited: false });
  const memberParent = memberList.find((i) => i.id === parent.id);
  expect(memberParent.taggedUserIds).toEqual([memberId]);
  expect(memberParent.deadline).toMatchObject({ at: "2027-06-01T00:00:00.000Z", inherited: true, source: { id: child.id } });

  // Verify /api/issues matches single-issue GET for member too.
  const memberAll = (await req("issues", "GET", undefined, memberKey)).data.issues as any[];
  expect(memberAll.map((i) => i.id)).not.toContain(secretIssue.id);
  for (const item of memberAll) {
    const single = (await req(`issues/${item.id}`, "GET", undefined, memberKey)).data.issue;
    expect(item).toEqual(single);
  }

  // Verify /api/issues/external-links batches visibility and reports unreadable/nonexistent IDs as missing.
  const batch = await req(`issues/external-links?ids=${parent.id},${secretIssue.id},${memberOwn.id},999999`, "GET", undefined, memberKey);
  expect(batch.status).toBe(200);
  expect(batch.data.links).toEqual({ [parent.id]: [] });
  expect(batch.data.missing.sort()).toEqual([secretIssue.id, memberOwn.id, "999999"].sort());
});

test("dependency edge cache reuses parsed edges across reads while rechecking ACLs and invalidating on content edits", async () => {
  const p1 = (await req("projects", "POST", { name: "Public", slug: "public", description: "" })).data.project;
  const p2 = (await req("projects", "POST", { name: "Private", slug: "private", description: "" })).data.project;
  const a = (await req(`projects/${p1.slug}/issues`, "POST", { body: "# A", lane: "todo" })).data.issue;
  const b = (await req(`projects/${p2.slug}/issues`, "POST", { body: `# B\nDepends on !${a.number}` })).data.issue;
  const c = (await req(`projects/${p1.slug}/issues`, "POST", { body: `# C\nDepends on !${b.number}`, lane: "todo" })).data.issue;

  // Cold read populates workspace edge cache.
  const first = await req("issues/dependency-edges");
  expect(first.status).toBe(200);
  expect(first.data.edges).toEqual([
    { source: b.id, target: a.id },
    { source: c.id, target: b.id },
  ]);

  const parseReads = () => { const s = markdownReferenceStats(); return s.hits + s.misses; };
  const afterFirst = parseReads();

  // Subsequent reads (edges + dependency progress) hit cached workspace edges without re-reading Markdown.
  expect((await req("issues/dependency-edges")).data.edges).toEqual(first.data.edges);
  expect((await req(`projects/${p1.slug}/board/dependency-progress`)).data.progress).toEqual({
    [c.id]: { total: 1, closed: 0 },
  });
  expect(parseReads()).toBe(afterFirst);

  // Revoking member's access to p2 (without advancing content_revision) immediately hides edges through b!
  const revBeforeAcl = contentRevision(app.db);
  app.db.query("INSERT INTO workspace_project_access(workspaceId,userId,projectId,access) VALUES ('default',?,?,'none')").run(memberId, p2.id);
  expect(contentRevision(app.db)).toBe(revBeforeAcl);
  expect((await req("issues/dependency-edges", "GET", undefined, memberKey)).data.edges).toEqual([]);
  expect((await req(`projects/${p1.slug}/board/dependency-progress`, "GET", undefined, memberKey)).data.progress).toEqual({});
  expect(parseReads()).toBe(afterFirst);

  // Editing issue C advances content_revision and updates edges immediately.
  expect((await req(`issues/${c.id}`, "PATCH", { body: `# C\nDepends on !${a.number}` })).status).toBe(200);
  expect((await req("issues/dependency-edges", "GET", undefined, memberKey)).data.edges).toEqual([
    { source: c.id, target: a.id },
  ]);
  expect(parseReads()).toBeGreaterThan(afterFirst);
});

test("board card reorder leaves content_revision unchanged and fast-paths deadline checks without bypassing trigger conflicts", async () => {
  const p = (await req("projects", "POST", { name: "Board", slug: "board", description: "" })).data.project;
  const a = (await req(`projects/${p.slug}/issues`, "POST", { body: "# A", lane: "todo" })).data.issue;
  const b = (await req(`projects/${p.slug}/issues`, "POST", { body: "# B", lane: "todo" })).data.issue;
  expect((await req(`issues/${a.id}/deadline`, "PATCH", { deadlineAt: "2027-01-01T00:00:00.000Z", expectedUpdatedAt: a.updatedAt })).status).toBe(200);
  expect((await req(`issues/${b.id}/deadline`, "PATCH", { deadlineAt: "2027-02-01T00:00:00.000Z", expectedUpdatedAt: b.updatedAt })).status).toBe(200);

  const revBefore = contentRevision(app.db);
  const reorder = await req(`projects/${p.slug}/board/issues/reorder`, "POST", {
    issueIds: [b.id],
    lane: "in_progress",
    beforeIssueId: null,
  });
  expect(reorder.status).toBe(200);
  expect(contentRevision(app.db)).toBe(revBefore);
  expect(reorder.data.board.cards.find((card: any) => card.issueId === b.id)?.lane).toBe("in_progress");

  // Adding a conflicting comment via a lane trigger still advances content_revision and rolls back with 409.
  expect((await req(`projects/${p.slug}/board`, "PATCH", {
    lanes: ["todo", "in_progress", "done"],
    laneTriggers: { done: [{ type: "comment", body: `Depends on !${b.number}` }] },
  })).status).toBe(200);
  const conflict = await req(`projects/${p.slug}/board/issues/reorder`, "POST", {
    issueIds: [a.id],
    lane: "done",
    beforeIssueId: null,
  });
  expect(conflict.status).toBe(409);
  expect((await req(`projects/${p.slug}/board`)).data.board.cards.find((card: any) => card.issueId === a.id)?.lane).toBe("todo");
});
