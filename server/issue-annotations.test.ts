import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "./app";
import { openDatabase } from "./db";
import { ANNOTATIONS_PER_ISSUE_LIMIT, parseAnnotationInput } from "../shared/annotations";

// Local-only regression coverage: each test owns exactly its mkdtemp directory.
type Account = { id: string; cookie: string };
type Issue = { id: string; number: number; updatedAt: string; badges?: unknown[] };
let directory: string, app: ReturnType<typeof createApp>;
let admin: Account, member: Account, reader: Account;
const project = { id: randomUUID(), slug: "alpha" };
const timestamp = "2026-01-01T00:00:00.000Z";

function session(userId: string) {
  const token = randomBytes(32).toString("base64url");
  app.db.query("INSERT INTO sessions VALUES (?,?,?)").run(createHash("sha256").update(token).digest("hex"), userId, Date.now() + 60000);
  return `session=${token}`;
}
function account(name: string, role: "admin" | "member", access: "full" | "read"): Account {
  const id = randomUUID();
  app.db.query("INSERT INTO users(id,name,email,role,createdAt) VALUES (?,?,?,'member',?)").run(id, name, `${id}@test.invalid`, timestamp);
  app.db.query("INSERT INTO workspace_members(workspaceId,userId,role,defaultAccess) VALUES ('default',?,?,?)").run(id, role, access);
  return { id, cookie: session(id) };
}
function apiKey(userId: string, write: boolean) {
  const value = `tlk_${randomBytes(32).toString("base64url")}`;
  app.db.query("INSERT INTO api_keys(id,userId,hash,name,prefix,scopes,source,createdAt,expiresAt) VALUES (?,?,?,?,?,?,'manual',?,?)")
    .run(randomUUID(), userId, createHash("sha256").update(value).digest("hex"), "Local test", value.slice(0, 12), JSON.stringify(write ? ["read", "write"] : ["read"]), timestamp, "2099-01-01T00:00:00.000Z");
  return value;
}
async function raw(path: string, method = "GET", body?: string, headers: Record<string, string> = {}) {
  const response = await app.request(`/api/${path}`, { method, headers: { "Content-Type": "application/json", "X-Workspace-Slug": "test", ...headers }, ...(body === undefined ? {} : { body }) });
  return { status: response.status, data: await response.json() };
}
const request = (path: string, method = "GET", body?: unknown, auth: Account = admin, workspace = "test") =>
  raw(path, method, body === undefined ? undefined : JSON.stringify(body), { Cookie: auth.cookie, Origin: "http://localhost:3000", "X-Workspace-Slug": workspace });
async function create(body: string, extra: Record<string, unknown> = {}, auth: Account = admin) {
  const result = await request(`projects/${project.slug}/issues`, "POST", { body, ...extra }, auth);
  expect(result.status).toBe(200);
  return result.data.issue as Issue;
}
const annotate = (issueId: string, source: string, key: string, body: unknown, auth: Account = admin) =>
  request(`issues/${issueId}/annotations/${source}/${key}`, "PUT", body, auth);
const list = async (issueId: string, auth: Account = admin) => {
  const result = await request(`issues/${issueId}/annotations`, "GET", undefined, auth);
  expect(result.status).toBe(200);
  return result.data.annotations as { source: string; key: string; kind: string; label: string; value: unknown; updatedAt: string }[];
};
const rows = (issueId: string) => (app.db.query("SELECT COUNT(*) AS n FROM issue_annotations WHERE issueId=?").get(issueId) as { n: number }).n;
const ci = { kind: "badge", label: "CI", status: "Passing", tone: "success", url: "https://ci.example.com/runs/42", description: "All 112 checks passed" };

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "threadline-annotations-"));
  app = createApp({ dataDir: directory, baseUrl: "http://localhost:3000", production: false, encryptionKey: Buffer.alloc(32, 29).toString("base64"), migrationWorkspaceSlug: "test", pluginDefinitions: [] });
  admin = account("Admin", "admin", "full");
  member = account("Member", "member", "full");
  reader = account("Reader", "member", "read");
  app.db.query("INSERT INTO projects(id,slug,name,description,createdAt,workspaceId,creatorId) VALUES (?,?,'Alpha','',?,'default',?)").run(project.id, project.slug, timestamp, admin.id);
});
afterEach(async () => { await app.plugins.close(); app.db.close(); rmSync(directory, { recursive: true, force: true }); });

describe("migration 42", () => {
  test("adds the annotations table to a schema-41 database, once, changing nothing else", () => {
    const path = join(directory, "upgrade.sqlite");
    const old = openDatabase(path, 41);
    const tables = () => (old.query("SELECT name FROM sqlite_schema WHERE type='table' ORDER BY name").all() as { name: string }[]).map((row) => row.name);
    const before = tables();
    expect(before).not.toContain("issue_annotations");
    old.close();
    for (let open = 0; open < 2; open++) {
      const db = openDatabase(path);
      expect((db.query("SELECT name FROM sqlite_schema WHERE type='table' ORDER BY name").all() as { name: string }[]).map((row) => row.name))
        .toEqual([...before, "issue_annotations"].sort());
      expect(db.query("SELECT version FROM migrations WHERE version>=41 ORDER BY version").all()).toEqual([{ version: 41 }, { version: 42 }]);
      expect(db.query("PRAGMA foreign_key_list(issue_annotations)").all()).toContainEqual(expect.objectContaining({ table: "issues", from: "issueId", to: "id", on_delete: "CASCADE" }));
      db.close();
    }
  });
});

describe("validation", () => {
  test("each kind takes exactly its fields, with limits on every text, URL and value", () => {
    const ok = (input: unknown, key = "build") => {
      const result = parseAnnotationInput(input, key);
      if ("error" in result) throw new Error(result.error);
      return result.fields;
    };
    const problem = (input: unknown) => {
      const result = parseAnnotationInput(input, "build");
      expect(result).toHaveProperty("error");
      return (result as { error: string }).error;
    };
    expect(ok(ci)).toEqual({ kind: "badge", label: "CI", status: "Passing", tone: "success", url: "https://ci.example.com/runs/42", description: "All 112 checks passed", value: null });
    // Trimmed texts; an empty status, url or description is none; tone defaults to neutral.
    expect(ok({ kind: "badge", label: "  CI ", status: " ", url: "", description: null, tone: null })).toEqual({ kind: "badge", label: "CI", status: null, tone: "neutral", url: null, description: null, value: null });
    expect(ok({ kind: "link", label: "Sentry", url: "HTTPS://Sentry.Example.com/a?b=1#c", description: "Line one\r\nline two" }))
      .toMatchObject({ url: "https://sentry.example.com/a?b=1#c", description: "Line one\nline two", tone: "neutral", status: null });
    expect(ok({ kind: "button", label: "Deploy", url: "http://localhost:8080/deploy", tone: "warning" })).toMatchObject({ kind: "button", tone: "warning" });
    // Metadata is labelled with its key unless it has a label; any JSON value, null included.
    expect(ok({ kind: "metadata", value: { os: ["linux", "mac"], retries: 2, flaky: false } }, "matrix")).toMatchObject({ label: "matrix", value: { os: ["linux", "mac"], retries: 2, flaky: false } });
    expect(ok({ kind: "metadata", value: null, label: "" }, "nothing")).toMatchObject({ label: "nothing", value: null });
    expect(ok({ kind: "metadata", value: "x".repeat(4094) })).toMatchObject({ kind: "metadata" });

    expect(problem({ kind: "pill", label: "CI" })).toBe("The kind must be badge, link, button or metadata");
    expect(problem([ci])).toContain("Send a JSON object");
    expect(problem({ ...ci, value: 1 })).toBe("A badge takes label, status, tone, url and description, not value");
    expect(problem({ kind: "link", label: "Docs", url: "https://docs.example.com", tone: "info" })).toBe("A link takes label, url and description, not tone");
    expect(problem({ kind: "button", label: "Run", url: "https://ci.example.com", status: "x" })).toBe("A button takes label, url, tone and description, not status");
    expect(problem({ kind: "metadata", value: 1, url: "https://example.com" })).toBe("Metadata takes value, label and description, not url");
    expect(problem({ kind: "link", label: "Docs" })).toBe("A link needs url. A link takes label, url and description");
    expect(problem({ kind: "badge", label: null })).toContain("A badge needs label");
    expect(problem({ kind: "metadata" })).toBe("Metadata needs value. Metadata takes value, label and description");
    expect(problem({ kind: "badge", label: "  " })).toBe("The label cannot be empty");
    expect(problem({ kind: "badge", label: "x".repeat(81) })).toBe("The label must be at most 80 characters");
    expect(ok({ kind: "badge", label: "🚀".repeat(80) }).label).toHaveLength(160);
    expect(problem({ kind: "badge", label: "Two\nlines" })).toBe("The label must be one line without control characters");
    expect(problem({ kind: "badge", label: "Tab\there" })).toBe("The label must be one line without control characters");
    expect(problem({ kind: "badge", label: "evil\u202Etxt.exe" })).toBe("The label cannot contain bidirectional override or isolate characters");
    expect(problem({ kind: "badge", label: "isolate\u2067x" })).toBe("The label cannot contain bidirectional override or isolate characters");
    expect(problem({ kind: "badge", label: "lone \uD800 surrogate" })).toBe("The label is not valid Unicode text");
    expect(problem({ kind: "badge", label: "CI", status: "x".repeat(41) })).toBe("The status must be at most 40 characters");
    expect(problem({ kind: "badge", label: "CI", description: "x".repeat(501) })).toBe("The description must be at most 500 characters");
    expect(problem({ kind: "badge", label: "CI", description: "bell\u0007" })).toBe("The description cannot contain control characters other than line breaks");
    expect(problem({ kind: "badge", label: "CI", tone: "loud" })).toBe("The tone must be neutral, info, success, warning or danger");
    expect(problem({ kind: "badge", label: 7 })).toBe("The label must be a string");
    for (const url of ["ftp://example.com/file", "javascript:alert(1)", "/relative/path", "example.com", "data:text/html,hi"])
      expect(problem({ kind: "link", label: "L", url })).toBe("The url must be an absolute http or https URL");
    expect(problem({ kind: "link", label: "L", url: "https://user:secret@example.com/" })).toBe("The url cannot contain credentials");
    expect(problem({ kind: "link", label: "L", url: "https://exa mple.com/" })).toBe("The url cannot contain spaces or control characters; percent-encode them");
    expect(problem({ kind: "link", label: "L", url: `https://example.com/${"a".repeat(2048)}` })).toBe("The url must be at most 2048 characters");
    expect(problem({ kind: "link", label: "L", url: "" })).toBe("The url must be an absolute http or https URL");
    expect(problem({ kind: "metadata", value: "x".repeat(4095) })).toBe("The value must be at most 4096 bytes as JSON; this one is 4097");
    // Bytes of UTF-8, not characters: "é" takes two.
    expect(ok({ kind: "metadata", value: "é".repeat(2047) })).toMatchObject({ kind: "metadata" });
    expect(problem({ kind: "metadata", value: "é".repeat(2048) })).toBe("The value must be at most 4096 bytes as JSON; this one is 4098");
    expect(problem({ kind: "metadata", value: { big: Infinity } })).toBe("The value must be JSON: strings, finite numbers, booleans, null, arrays and objects");
  });

  test("REST answers 400 with the problem, checks names and caps the body", async () => {
    const { id } = await create("# Validated");
    expect(await annotate(id, "ci", "build", { kind: "link", label: "Docs" })).toEqual({ status: 400, data: { error: "A link needs url. A link takes label, url and description" } });
    expect((await annotate(id, "CI", "build", ci)).data.error).toBe("The source must be 1 to 40 lowercase letters and digits, with single dots, dashes or underscores between them, such as ci or deploy-bot");
    for (const [source, key] of [["ci--x", "build"], ["-ci", "build"], ["c".repeat(41), "build"], ["ci", "Build"], ["ci", "k".repeat(101)], ["ci", "a..b"], ["ci", "a_"]])
      expect((await annotate(id, source, key, ci)).status).toBe(400);
    expect((await annotate(id, "c".repeat(40), `${"k".repeat(50)}.${"k".repeat(49)}`, ci)).status).toBe(201);
    expect((await annotate(id, "deploy-bot.v2", "e2e_chrome-1", ci)).status).toBe(201);
    expect((await raw(`issues/${id}/annotations/ci/build`, "PUT", "{\"kind\":\"metadata\",\"value\":1e400}", { Cookie: admin.cookie, Origin: "http://localhost:3000" })).status).toBe(400);
    expect(await raw(`issues/${id}/annotations/ci/build`, "PUT", "{not json", { Cookie: admin.cookie, Origin: "http://localhost:3000" })).toEqual({ status: 400, data: { error: "Invalid JSON" } });
    const large = await raw(`issues/${id}/annotations/ci/build`, "PUT", JSON.stringify({ kind: "metadata", value: "x".repeat(17_000) }), { Cookie: admin.cookie, Origin: "http://localhost:3000" });
    expect(large).toEqual({ status: 413, data: { error: "Request too large" } });
    expect((await request(`issues/${id}/annotations?source=Not%20a%20source`)).status).toBe(400);
    expect((await request("issues/abc/annotations")).status).toBe(404);
    expect((await request("issues/999999/annotations")).status).toBe(404);
    expect(rows(id)).toBe(2);
  });
});

describe("writes", () => {
  test("PUT creates (201) and replaces (200) by source and key; DELETE removes one or a whole source", async () => {
    const issue = await create("# Annotated");
    const first = await annotate(issue.id, "ci", "build", ci);
    expect(first.status).toBe(201);
    expect(first.data.created).toBe(true);
    expect(first.data.annotation).toMatchObject({ source: "ci", key: "build", ...ci, value: null, createdById: admin.id, updatedById: admin.id });
    expect(first.data.annotation.createdAt).toBe(first.data.annotation.updatedAt);
    // The same content again changes nothing, not even updatedAt.
    const same = await annotate(issue.id, "ci", "build", ci, member);
    expect(same).toEqual({ status: 200, data: { annotation: first.data.annotation, created: false } });
    await Bun.sleep(5);
    const replaced = await annotate(issue.id, "ci", "build", { kind: "badge", label: "CI", status: "Failing", tone: "danger" }, member);
    expect(replaced.status).toBe(200);
    expect(replaced.data.created).toBe(false);
    expect(replaced.data.annotation).toMatchObject({ status: "Failing", tone: "danger", url: null, description: null, createdById: admin.id, createdAt: first.data.annotation.createdAt, updatedById: member.id });
    expect(replaced.data.annotation.updatedAt > first.data.annotation.updatedAt).toBe(true);
    // A key can change kind; every field of the old one is replaced.
    expect((await annotate(issue.id, "ci", "build", { kind: "metadata", value: { attempt: 2 } })).data.annotation).toMatchObject({ kind: "metadata", label: "build", status: null, tone: "neutral", url: null, value: { attempt: 2 } });

    await annotate(issue.id, "ci", "coverage", { kind: "badge", label: "Coverage", status: "87%" });
    await annotate(issue.id, "sentry", "issue", { kind: "link", label: "Sentry issue", url: "https://sentry.example.com/issues/1" });
    await annotate(issue.id, "deploy-bot", "deploy", { kind: "button", label: "Deploy", url: "https://deploy.example.com/run", tone: "info" });
    await annotate(issue.id, "deploy-bot", "environment", { kind: "metadata", value: "staging" });
    // By source, then key.
    expect((await list(issue.id)).map((item) => `${item.source}/${item.key}`)).toEqual(["ci/build", "ci/coverage", "deploy-bot/deploy", "deploy-bot/environment", "sentry/issue"]);
    expect((await request(`issues/${issue.id}/annotations?source=deploy-bot`)).data.annotations.map((item: { key: string }) => item.key)).toEqual(["deploy", "environment"]);

    expect(await request(`issues/${issue.id}/annotations/ci/build`, "DELETE")).toEqual({ status: 200, data: { ok: true } });
    expect(await request(`issues/${issue.id}/annotations/ci/build`, "DELETE")).toEqual({ status: 404, data: { error: "Annotation not found" } });
    expect(await request(`issues/${issue.id}/annotations/deploy-bot`, "DELETE")).toEqual({ status: 200, data: { removed: 2 } });
    expect(await request(`issues/${issue.id}/annotations/deploy-bot`, "DELETE")).toEqual({ status: 200, data: { removed: 0 } });
    expect((await list(issue.id)).map((item) => `${item.source}/${item.key}`)).toEqual(["ci/coverage", "sentry/issue"]);
  });

  test("annotations are not edits: no updatedAt, history, notification or stale guard change", async () => {
    const issue = await create(`# Quiet\n[@Member](mention:${member.id})`);
    const before = (await request(`issues/${issue.id}`)).data.issue;
    const history = (await request(`issues/${issue.id}/history`)).data.history.length;
    const notifications = (app.db.query("SELECT COUNT(*) AS n FROM notifications").get() as { n: number }).n;
    await annotate(issue.id, "ci", "build", ci);
    await annotate(issue.id, "ci", "build", { ...ci, status: "Failing" });
    await request(`issues/${issue.id}/annotations/ci/build`, "DELETE");
    const after = (await request(`issues/${issue.id}`)).data.issue;
    expect(after.updatedAt).toBe(before.updatedAt);
    expect((await request(`issues/${issue.id}/history`)).data.history).toHaveLength(history);
    expect((app.db.query("SELECT COUNT(*) AS n FROM notifications").get() as { n: number }).n).toBe(notifications);
    // An expectedUpdatedAt read before annotating still works.
    expect((await request(`issues/${issue.id}`, "PATCH", { body: "# Quiet, edited", expectedUpdatedAt: before.updatedAt })).status).toBe(200);
  });

  test(`an issue holds at most ${ANNOTATIONS_PER_ISSUE_LIMIT}; replacing one at the limit still works`, async () => {
    const issue = await create("# Full");
    const insert = app.db.query("INSERT INTO issue_annotations (issueId,source,key,kind,label,tone,value,createdAt,updatedAt) VALUES (?,?,?,'metadata',?,'neutral','1',?,?)");
    for (let index = 0; index < ANNOTATIONS_PER_ISSUE_LIMIT - 1; index++) insert.run(issue.id, "bulk", `k${index}`, `k${index}`, timestamp, timestamp);
    expect((await annotate(issue.id, "ci", "build", ci)).status).toBe(201);
    const refused = await annotate(issue.id, "ci", "lint", ci);
    expect(refused.status).toBe(409);
    expect(refused.data.error).toContain("at most 100 annotations");
    expect((await annotate(issue.id, "ci", "build", { ...ci, status: "Failing" })).status).toBe(200);
    expect((await annotate(issue.id, "bulk", "k0", { kind: "metadata", value: 2 })).status).toBe(200);
    // The limit is per issue.
    expect((await annotate((await create("# Other")).id, "ci", "lint", ci)).status).toBe(201);
  });

  test("deleting an issue deletes its annotations (foreign keys cascade)", async () => {
    const victim = await create("# Victim"), keeper = await create("# Keeper");
    await annotate(victim.id, "ci", "build", ci);
    await annotate(victim.id, "ci", "meta", { kind: "metadata", value: [1, 2] });
    await annotate(keeper.id, "ci", "build", ci);
    expect(app.db.query("PRAGMA foreign_keys").get()).toEqual({ foreign_keys: 1 });
    expect((await request(`issues/${victim.id}`, "DELETE")).status).toBe(200);
    expect(rows(victim.id)).toBe(0);
    expect(rows(keeper.id)).toBe(1);
  });
});

describe("permissions", () => {
  test("readers read, editors write; drafts stay their author's; archived projects refuse writes", async () => {
    const issue = await create("# Shared");
    expect((await annotate(issue.id, "ci", "build", ci, member)).status).toBe(201);
    expect((await list(issue.id, reader)).map((item) => item.key)).toEqual(["build"]);
    expect(await annotate(issue.id, "ci", "lint", ci, reader)).toEqual({ status: 403, data: { error: "Issue edit permission required" } });
    expect((await request(`issues/${issue.id}/annotations/ci/build`, "DELETE", undefined, reader)).status).toBe(403);
    expect((await request(`issues/${issue.id}/annotations/ci`, "DELETE", undefined, reader)).status).toBe(403);

    // A reader may annotate their own issue, like editing it.
    const own = await create("# Reader's own", {}, member);
    app.db.query("UPDATE issues SET authorId=? WHERE id=?").run(reader.id, own.id);
    expect((await annotate(own.id, "ci", "build", ci, reader)).status).toBe(201);

    const draft = await create("# Draft", { state: "draft" }, member);
    expect((await annotate(draft.id, "ci", "build", ci, member)).status).toBe(201);
    expect((await list(draft.id, member)).length).toBe(1);
    expect(await request(`issues/${draft.id}/annotations`, "GET", undefined, admin)).toEqual({ status: 404, data: { error: "Issue not found" } });
    expect((await annotate(draft.id, "ci", "lint", ci, admin)).status).toBe(404);

    expect((await request(`projects/${project.slug}`, "PATCH", { archived: true })).status).toBe(200);
    expect(await annotate(issue.id, "ci", "lint", ci)).toEqual({ status: 409, data: { error: "Project is archived" } });
    expect((await request(`issues/${issue.id}/annotations/ci/build`, "DELETE")).status).toBe(409);
    expect((await request(`issues/${issue.id}/annotations/ci`, "DELETE")).status).toBe(409);
    expect((await list(issue.id, reader)).length).toBe(1);
  });

  test("another workspace's issues are not found, whatever the caller's role there", async () => {
    const issue = await create("# Elsewhere");
    await annotate(issue.id, "ci", "build", ci);
    app.db.query("INSERT INTO workspaces(id,slug,name,visibility,createdAt) VALUES ('second','second','Second','hidden',?)").run(timestamp);
    app.db.query("INSERT INTO workspace_members(workspaceId,userId,role,defaultAccess) VALUES ('second',?,'admin','full')").run(admin.id);
    expect(await request(`issues/${issue.id}/annotations`, "GET", undefined, admin, "second")).toEqual({ status: 404, data: { error: "Issue not found" } });
    expect((await request(`issues/${issue.id}/annotations/ci/lint`, "PUT", ci, admin, "second")).status).toBe(404);
    expect((await request(`issues/${issue.id}/annotations/ci/build`, "DELETE", undefined, admin, "second")).status).toBe(404);
    expect(rows(issue.id)).toBe(1);
  });

  test("API keys: read scope reads, write scope writes; sessions need the Origin", async () => {
    const issue = await create("# Keys");
    const readKey = apiKey(member.id, false), writeKey = apiKey(member.id, true);
    const bearer = (key: string) => ({ Authorization: `Bearer ${key}` });
    const body = JSON.stringify(ci);
    expect(await raw(`issues/${issue.id}/annotations/ci/build`, "PUT", body, bearer(readKey))).toEqual({ status: 403, data: { error: "API key does not allow this operation" } });
    expect(await raw(`issues/${issue.id}/annotations/ci`, "DELETE", undefined, bearer(readKey))).toEqual({ status: 403, data: { error: "API key does not allow this operation" } });
    const created = await raw(`issues/${issue.id}/annotations/ci/build`, "PUT", body, bearer(writeKey));
    expect(created.status).toBe(201);
    expect(created.data.annotation.createdById).toBe(member.id);
    expect((await raw(`issues/${issue.id}/annotations`, "GET", undefined, bearer(readKey))).data.annotations).toHaveLength(1);
    expect(await raw(`issues/${issue.id}/annotations/ci/lint`, "PUT", body, { Cookie: member.cookie })).toEqual({ status: 403, data: { error: "Invalid origin" } });
    expect(await raw(`issues/${issue.id}/annotations/ci/lint`, "PUT", body, { Cookie: member.cookie, Origin: "https://evil.example" })).toEqual({ status: 403, data: { error: "Invalid origin" } });
    expect((await raw(`issues/${issue.id}/annotations`, "GET", undefined, {})).status).toBe(401);
  });
});

describe("badges in issue payloads", () => {
  test("lists, details and the batched link refresh carry badges, never other kinds", async () => {
    const one = await create("# One"), two = await create("# Two"), draft = await create("# Draft", { state: "draft" }, member);
    expect(one.badges).toEqual([]);
    await annotate(one.id, "sentry", "errors", { kind: "badge", label: "Sentry", status: "3 events", tone: "warning", description: "Last seen 5m ago" });
    await annotate(one.id, "ci", "build", ci);
    await annotate(one.id, "ci", "meta", { kind: "metadata", value: { secret: "not in lists" } });
    await annotate(one.id, "ci", "logs", { kind: "link", label: "Logs", url: "https://ci.example.com/logs" });
    await annotate(draft.id, "ci", "build", ci, member);
    const expected = [
      { source: "ci", key: "build", label: "CI", status: "Passing", tone: "success", url: "https://ci.example.com/runs/42", description: "All 112 checks passed" },
      { source: "sentry", key: "errors", label: "Sentry", status: "3 events", tone: "warning", url: null, description: "Last seen 5m ago" },
    ];
    const all = (await request("issues")).data.issues as Issue[];
    expect(all.find((issue) => issue.id === one.id)!.badges).toEqual(expected);
    expect(all.find((issue) => issue.id === two.id)!.badges).toEqual([]);
    expect(JSON.stringify(all)).not.toContain("not in lists");
    const inProject = (await request(`projects/${project.slug}/issues`)).data.issues as Issue[];
    expect(inProject.find((issue) => issue.id === one.id)!.badges).toEqual(expected);
    expect((await request(`issues/${one.id}`)).data.issue.badges).toEqual(expected);
    expect((await request(`issues/by-number/${one.number}`)).data.issue.badges).toEqual(expected);
    // Writes return the issue with its badges too.
    expect((await request(`issues/${one.id}/vote`, "POST", { delta: 1 })).data.issue.badges).toEqual(expected);

    const batch = await request(`issues/external-links?ids=${one.id},${two.id},${draft.id},999999`);
    expect(batch.status).toBe(200);
    expect(batch.data).toEqual({ links: { [one.id]: [], [two.id]: [] }, missing: [draft.id, "999999"], badges: { [one.id]: expected, [two.id]: [] } });
    // The draft's author sees its badges; nobody else does.
    expect((await request(`issues/external-links?ids=${draft.id}`, "GET", undefined, member)).data.badges).toEqual({ [draft.id]: [expected[0]] });
  });

  test("lists of more than 200 issues read badges in one query per list", async () => {
    const insert = app.db.query("INSERT INTO issues (workspaceId,number,projectId,title,body,status,priority,labels,authorId,createdAt,updatedAt,isDraft) VALUES ('default',?,?,?,?,'backlog','none','[]',?,?,?,0) RETURNING id");
    const ids: string[] = [];
    for (let number = 1; number <= 210; number++) ids.push(String((insert.get(number, project.id, `Bulk ${number}`, `# Bulk ${number}`, admin.id, timestamp, timestamp) as { id: number }).id));
    app.db.query("UPDATE workspaces SET nextIssueNumber=211 WHERE id='default'").run();
    for (const id of [ids[0]!, ids[209]!]) await annotate(id, "ci", "build", ci);
    const issues = (await request("issues")).data.issues as Issue[];
    expect(issues).toHaveLength(210);
    expect(issues.filter((issue) => issue.badges?.length).map((issue) => issue.id)).toEqual([ids[0], ids[209]]);
    const statements: string[] = [];
    const query = app.db.query.bind(app.db);
    app.db.query = ((sql: string) => { statements.push(sql); return query(sql); }) as typeof app.db.query;
    try { await request(`projects/${project.slug}/issues`); }
    finally { app.db.query = query; }
    expect(statements.filter((sql) => sql.includes("FROM issue_annotations"))).toHaveLength(1);
  });
});
