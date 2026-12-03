import { afterEach, beforeEach, expect, test } from "bun:test";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "./app";

// Local-only regression coverage: each test owns exactly its mkdtemp directory.
type Account = { id: string; cookie: string };
type Issue = { id: string; number: number; title: string; body: string; labels: string[]; taggedUserIds: string[]; updatedAt: string };
let directory: string, app: ReturnType<typeof createApp>;
let admin: Account, alex: Account, sam: Account;
const project = { id: randomUUID(), slug: "alpha" };
const timestamp = "2026-01-01T00:00:00.000Z";

function account(name: string, role: "admin" | "member"): Account {
  const id = randomUUID();
  app.db.query("INSERT INTO users(id,name,email,role,createdAt) VALUES (?,?,?,'member',?)").run(id, name, `${id}@test.invalid`, timestamp);
  app.db.query("INSERT INTO workspace_members(workspaceId,userId,role,defaultAccess) VALUES ('default',?,?,'full')").run(id, role);
  const token = randomBytes(32).toString("base64url");
  app.db.query("INSERT INTO sessions VALUES (?,?,?)").run(createHash("sha256").update(token).digest("hex"), id, Date.now() + 60000);
  return { id, cookie: `session=${token}` };
}
async function request(path: string, method = "GET", body?: unknown, auth: Account = admin) {
  const response = await app.request(`/api/${path}`, { method, headers: { Cookie: auth.cookie, Origin: "http://localhost:3000", "Content-Type": "application/json", "X-Workspace-Slug": "test" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: response.status, data: await response.json() };
}
async function create(body: string, slug: string | null = project.slug) {
  const result = await request(slug ? `projects/${slug}/issues` : "issues", "POST", { body });
  expect(result.status).toBe(200);
  return result.data.issue as Issue;
}
const read = async (issue: Issue) => (await request(`issues/${issue.id}`)).data.issue as Issue;
const link = (account: Account, name: string) => `[@${name}](mention:${account.id})`;
const historyCount = (issue: Issue) => (app.db.query("SELECT COUNT(*) AS n FROM issue_history WHERE issueId=?").get(issue.id) as { n: number }).n;

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "threadline-bulk-mentions-"));
  app = createApp({ dataDir: directory, baseUrl: "http://localhost:3000", production: false, encryptionKey: Buffer.alloc(32, 29).toString("base64"), migrationWorkspaceSlug: "test", pluginDefinitions: [] });
  admin = account("Admin", "admin");
  alex = account("Alex", "member");
  sam = account("Sam", "member");
  app.db.query("INSERT INTO projects(id,slug,name,description,createdAt,workspaceId,creatorId) VALUES (?,?,'Alpha','',?,'default',?)").run(project.id, project.slug, timestamp, admin.id);
});
afterEach(async () => { await app.plugins.close(); app.db.close(); rmSync(directory, { recursive: true, force: true }); });

test("text before the mentions adds one line naming every chosen teammate, in order, to each issue", async () => {
  const first = await create(`# First\n\nAsked ${link(alex, "Alex")} earlier.`);
  const second = await create("# Second");
  const line = `Implemented by: ${link(sam, "Sam")}, ${link(alex, "Alex")}`;
  const tagged = await request(`projects/${project.slug}/issues/tag`, "POST", { issueIds: [first.id, second.id], userIds: [sam.id, alex.id], prefix: "Implemented by:" });
  expect(tagged.status).toBe(200);
  expect((tagged.data.issues as Issue[]).map((issue) => issue.body)).toEqual([`${first.body}\n\n${line}\n`, `${second.body}\n\n${line}\n`]);
  // Alex was already mentioned in the first issue, but the line still names Alex.
  for (const issue of tagged.data.issues as Issue[]) expect([...issue.taggedUserIds].sort()).toEqual([alex.id, sam.id].sort());
  const saved = await read(first);
  expect(saved.body).toBe(`${first.body}\n\n${line}\n`);
  expect(saved.title).toBe("First");

  // Repeating the request is a no-op: same bodies, timestamps and history.
  const before = [await read(first), await read(second)];
  const counts = [historyCount(first), historyCount(second)];
  const again = await request("issues/tagged-users", "POST", { issueIds: [first.id, second.id], userIds: [sam.id, alex.id], prefix: "  Implemented by:  " });
  expect(again.status).toBe(200);
  expect((again.data.issues as Issue[]).map((issue) => [issue.body, issue.updatedAt])).toEqual(before.map((issue) => [issue.body, issue.updatedAt]));
  expect([historyCount(first), historyCount(second)]).toEqual(counts);
});

test("without text the existing behavior is unchanged, and unlinked issues take text too", async () => {
  const issue = await create(`# Plain\n\nAsked ${link(alex, "Alex")} earlier.`);
  const plain = await request(`projects/${project.slug}/issues/tag`, "POST", { issueIds: [issue.id], userIds: [alex.id, sam.id] });
  expect(plain.status).toBe(200);
  expect(plain.data.issues[0].body).toBe(`${issue.body}\n\n${link(sam, "Sam")}\n`);
  const empty = await request(`projects/${project.slug}/issues/tag`, "POST", { issueIds: [issue.id], userIds: [alex.id, sam.id], prefix: "   " });
  expect(empty.data.issues[0].body).toBe(plain.data.issues[0].body);

  const unlinked = await create("# Unlinked", null);
  const shipped = await request("issues/tagged-users", "POST", { issueIds: [unlinked.id], userIds: [alex.id], prefix: "Shipped in #release-2 by" });
  expect(shipped.status).toBe(200);
  expect(shipped.data.issues[0].body).toBe(`# Unlinked\n\nShipped in #release-2 by ${link(alex, "Alex")}\n`);
  // The text is Markdown: its hashtag is a tag of the issue like any other.
  expect(shipped.data.issues[0].labels).toEqual(["release-2"]);
});

test("text that cannot introduce the line is refused before anything changes", async () => {
  const issue = await create("# Untouched");
  for (const [prefix, error] of [
    ["# Implemented by:", "ordinary text"], ["- Implemented by:", "ordinary text"], ["```", "ordinary text"],
    ["Implemented\nby:", "one line"], ["x".repeat(201), "200 characters"],
  ] as const) {
    const result = await request("issues/tagged-users", "POST", { issueIds: [issue.id], userIds: [alex.id], prefix });
    expect(result.status).toBe(400);
    expect(result.data.error).toContain(error);
  }
  expect((await request("issues/tagged-users", "POST", { issueIds: [issue.id], userIds: [alex.id], prefix: "x".repeat(1001) })).status).toBe(400);
  expect((await request("issues/tagged-users", "POST", { issueIds: [issue.id], userIds: [alex.id], prefix: 3 })).status).toBe(400);
  const saved = await read(issue);
  expect([saved.body, saved.updatedAt, saved.taggedUserIds]).toEqual([issue.body, issue.updatedAt, []]);
});
