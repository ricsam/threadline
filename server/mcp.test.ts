import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "./app";
import type { PluginDefinition } from "./plugins";
import { r5dPlugin } from "./plugins/r5d";
import type { User } from "../shared/types";

// Local-only regression coverage: each test owns exactly its mkdtemp directory.
let directory: string;
let app: ReturnType<typeof createApp>;
let owner: string, other: string, reader: string;
let key: string, otherKey: string, readKey: string, readerKey: string;
let project: { id: string; slug: string };
const timestamp = "2026-01-01T00:00:00.000Z";
function user(name: string) {
  const id = randomUUID();
  app.db.query("INSERT INTO users(id,name,email,role,createdAt) VALUES (?,?,?,'member',?)").run(id, name, `${id}@example.test`, timestamp);
  app.db.query("INSERT INTO workspace_members(workspaceId,userId,role,defaultAccess) VALUES ('default',?,'member','full')").run(id);
  return id;
}
const account = (userId: string) => app.db.query("SELECT id,name,email,role,createdAt FROM users WHERE id=?").get(userId) as User;
function token(userId: string, write = true) {
  const value = `tlk_${randomBytes(32).toString("base64url")}`;
  app.db.query("INSERT INTO api_keys(id,userId,hash,name,prefix,scopes,source,createdAt,expiresAt) VALUES (?,?,?,?,?,?,'manual',?,?)")
    .run(randomUUID(), userId, createHash("sha256").update(value).digest("hex"), "Local test", value.slice(0, 12), JSON.stringify(write ? ["read", "write"] : ["read"]), timestamp, "2099-01-01T00:00:00.000Z");
  return value;
}
async function rpc(name: string, args: Record<string, unknown>, bearer = key, protocol = "2025-03-26") {
  const response = await app.request("/mcp", { method: "POST", headers: { Authorization: `Bearer ${bearer}`, "Content-Type": "application/json", Accept: "application/json, text/event-stream", "MCP-Protocol-Version": protocol,
    ...(protocol === "2026-07-28" ? { "Mcp-Method": "tools/call", "Mcp-Name": name } : {}),
  },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: { workspace: "test-workspace", ...args },
      ...(protocol === "2026-07-28" ? { _meta: { "io.modelcontextprotocol/protocolVersion": protocol, "io.modelcontextprotocol/clientCapabilities": {} } } : {}),
    } }) });
  expect(response.headers.get("content-type")).toContain("application/json");
  return { status: response.status, envelope: await response.json() };
}
async function call(name: string, args: Record<string, unknown>, bearer = key) {
  const { status, envelope } = await rpc(name, args, bearer);
  expect(status).toBe(200);
  if (envelope.error || envelope.result?.isError) throw new Error(JSON.stringify(envelope));
  return JSON.parse(envelope.result.content[0].text);
}
async function denied(name: string, args: Record<string, unknown>, bearer = key) {
  const { envelope } = await rpc(name, args, bearer);
  expect(!!envelope.error || envelope.result?.isError === true).toBe(true);
  return JSON.stringify(envelope);
}
async function create(body: string, bearer = key, state = "open") {
  return (await call("issue_create", { project: project.slug, body, state }, bearer)).issue;
}
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aX1sAAAAASUVORK5CYII=", "base64");
async function upload(bytes: Uint8Array = png, name = "screen shot.png", bearer = key) {
  const form = new FormData();
  form.set("file", new File([new Uint8Array(bytes)], name, { type: "image/png" }));
  const response = await app.request("/api/uploads", { method: "POST", headers: { Authorization: `Bearer ${bearer}`, "X-Workspace-Slug": "test-workspace" }, body: form });
  expect(response.status).toBe(200);
  return (await response.json()).attachment as { id: string; url: string; name: string; mime: string; size: number };
}
beforeEach(async () => {
  directory = mkdtempSync(join(tmpdir(), "threadline-mcp-test-"));
  app = createApp({ dataDir: directory, baseUrl: "http://localhost:3000", production: false, encryptionKey: Buffer.alloc(32, 17).toString("base64"), migrationWorkspaceSlug: "test-workspace", migrationWorkspaceName: "Test workspace", pluginDefinitions: [] });
  owner = user("Owner"); other = user("Other"); reader = user("Reader");
  key = token(owner); otherKey = token(other); readKey = token(owner, false); readerKey = token(reader);
  project = { id: randomUUID(), slug: "local-project" };
  app.db.query("INSERT INTO projects(id,slug,name,description,createdAt,workspaceId,creatorId,ownerId) VALUES (?,?,'Local project','Should not be duplicated',?,'default',?,?)").run(project.id, project.slug, timestamp, owner, owner);
  app.db.query("UPDATE workspace_members SET defaultAccess='read' WHERE userId=?").run(reader);
});
afterEach(async () => {
  if (app) { await app.plugins.close(); app.db.close(); }
  if (directory) rmSync(directory, { recursive: true, force: true });
});

describe("MCP image integration", () => {
  test("detail lists body/comment images without bytes; read keys get a real MCP image block", async () => {
    const attachment = await upload();
    const second = await upload(png, "comment.png");
    const issue = await create(`# Screenshot\n![Bug screenshot](${attachment.url})`);
    const comment = await call("issue_comment", { issueId: issue.id, body: `![Comment view][shot]\n\n[shot]: ${second.url}` });
    const detail = await call("issue_get", { number: issue.number }, readKey);
    expect(detail.images).toEqual([
      { attachmentId: attachment.id, name: attachment.name, url: `http://localhost:3000${attachment.url}`, alt: "Bug screenshot", source: "body" },
      { attachmentId: second.id, name: second.name, url: `http://localhost:3000${second.url}`, alt: "Comment view", source: "comment", commentId: comment.comment.id },
    ]);
    expect(detail.imagesTruncated).toBe(false);
    expect(JSON.stringify(detail)).not.toContain(png.toString("base64"));
    for (const protocol of ["2025-03-26", "2025-06-18", "2026-07-28"]) {
      const { status, envelope } = await rpc("issue_image_get", { number: issue.number, attachmentId: attachment.id }, readKey, protocol);
      expect({ status, error: envelope.error }).toEqual({ status: 200, error: undefined });
      expect(envelope.error).toBeUndefined();
      expect(envelope.result.isError).not.toBe(true);
      expect(envelope.result.content).toHaveLength(2);
      expect(JSON.parse(envelope.result.content[0].text)).toMatchObject({ issueId: issue.id, attachmentId: attachment.id, mimeType: "image/png", size: png.length });
      expect(envelope.result.content[1]).toEqual({ type: "image", mimeType: "image/png", data: png.toString("base64") });
    }
    const { envelope } = await rpc("issue_image_get", { issueId: issue.id, attachmentId: second.id }, readerKey);
    expect(JSON.parse(envelope.result.content[0].text).commentId).toBe(comment.comment.id);
    expect(envelope.result.content[1].type).toBe("image");
  });

  test("references are bounded but a known later image remains retrievable", async () => {
    const attachment = await upload();
    const issue = await create(`# Many\n![First](${attachment.url})\n![Repeated](${attachment.url})`);
    for (let i = 0; i < 100; i++) await call("issue_comment", { issueId: issue.id, body: `![Again ${i}](${attachment.url})` });
    const last = await upload(png, "last.png");
    await call("issue_comment", { issueId: issue.id, body: `![Last](${last.url})` });
    const detail = await call("issue_get", { issueId: issue.id });
    expect(detail.images).toHaveLength(100);
    expect(detail.imagesTruncated).toBe(true);
    expect(detail.images[0].alt).toBe("First");
    expect(detail.images.some((image: { attachmentId: string }) => image.attachmentId === last.id)).toBe(false);
    const { envelope } = await rpc("issue_image_get", { issueId: issue.id, attachmentId: last.id });
    expect(envelope.result.content[1].type).toBe("image");
  });

  test("does not load arbitrary, external, code, link-only or history-only attachments", async () => {
    const attachment = await upload();
    const issue = await create(`# Not rendered\n[Link](${attachment.url})\n\n\`![Code](${attachment.url})\`\n\n![External](https://evil.example${attachment.url})`);
    expect((await call("issue_get", { issueId: issue.id })).images).toEqual([]);
    expect(await denied("issue_image_get", { issueId: issue.id, attachmentId: attachment.id })).toContain("current body or comments");
    await denied("issue_image_get", { issueId: issue.id, attachmentId: randomUUID() });
    const visible = await create(`# Rendered\n![Screen](${attachment.url})`);
    await call("issue_update", { issueId: visible.id, expectedUpdatedAt: visible.updatedAt, body: "# Removed image" });
    await denied("issue_image_get", { issueId: visible.id, attachmentId: attachment.id });
    const comment = await call("issue_comment", { issueId: visible.id, body: `![Screen](${attachment.url})` });
    await call("issue_comment_delete", { issueId: visible.id, commentId: comment.comment.id, expectedUpdatedAt: comment.comment.updatedAt });
    await denied("issue_image_get", { issueId: visible.id, attachmentId: attachment.id });
    const download = await app.request(attachment.url, { headers: { Authorization: `Bearer ${readKey}` } });
    expect(download.status).toBe(200); // REST history access does not override MCP current-reference requirement.
  });

  test("requires current issue AND attachment permissions, including drafts and project overrides", async () => {
    const attachment = await upload();
    const draft = await create(`# Private draft\n![Secret](${attachment.url})`, key, "draft");
    const args = { issueId: draft.id, attachmentId: attachment.id };
    expect((await rpc("issue_image_get", args, readKey)).envelope.result.content[1].type).toBe("image");
    await denied("issue_image_get", args, otherKey);
    app.db.query("UPDATE users SET role='admin' WHERE id=?").run(other);
    app.db.query("UPDATE workspace_members SET role='admin' WHERE userId=?").run(other);
    await denied("issue_image_get", args, otherKey); // No admin draft bypass.
    app.db.query("UPDATE users SET role='member' WHERE id=?").run(other);
    app.db.query("UPDATE workspace_members SET role='member' WHERE userId=?").run(other);
    const visible = await create("# Public issue");
    // Simulate a legacy/bad stored reference: MCP must not rely only on the readable Markdown.
    app.db.query("UPDATE issues SET body=? WHERE id=?").run(`# Public issue\n![Hidden](${attachment.url})`, visible.id);
    await denied("issue_image_get", { ...args, issueId: visible.id }, otherKey);
    const published = await create(`# Shared image\n![Shared](${attachment.url})`);
    const publicArgs = { issueId: published.id, attachmentId: attachment.id };
    expect((await rpc("issue_image_get", publicArgs, otherKey)).envelope.result.content[1].type).toBe("image");
    app.db.query("INSERT INTO workspace_project_access(workspaceId,userId,projectId,access) VALUES ('default',?,?,'none')").run(other, project.id);
    await denied("issue_image_get", publicArgs, otherKey);
    app.db.query("UPDATE projects SET archivedAt=?,archivedById=? WHERE id=?").run(timestamp, owner, project.id);
    expect((await rpc("issue_image_get", publicArgs, readKey)).envelope.result.content[1].type).toBe("image");
  });

  test("checks workspace selection, attachment workspace and current token validity", async () => {
    const attachment = await upload();
    const issue = await create(`# Scoped\n![Screen](${attachment.url})`);
    const args = { issueId: issue.id, attachmentId: attachment.id };
    app.db.query("INSERT INTO workspaces(id,slug,name,visibility,createdAt) VALUES ('foreign','foreign','Foreign','hidden',?)").run(timestamp);
    app.db.query("INSERT INTO workspace_members(workspaceId,userId,role,defaultAccess) VALUES ('foreign',?,'member','full')").run(owner);
    await denied("issue_image_get", { ...args, workspace: "foreign" });
    await denied("issue_image_get", { ...args, workspace: undefined });
    app.db.query("UPDATE attachments SET workspaceId='foreign' WHERE id=?").run(attachment.id);
    await denied("issue_image_get", args);
    app.db.query("UPDATE attachments SET workspaceId='default' WHERE id=?").run(attachment.id);
    expect((await rpc("issue_image_get", args, "invalid")).status).toBe(401);
    app.db.query("UPDATE api_keys SET revokedAt=? WHERE hash=?").run(timestamp, createHash("sha256").update(readKey).digest("hex"));
    expect((await rpc("issue_image_get", args, readKey)).status).toBe(401);
    app.db.query("UPDATE api_keys SET expiresAt=? WHERE hash=?").run(timestamp, createHash("sha256").update(key).digest("hex"));
    expect((await rpc("issue_image_get", args)).status).toBe(401);
  });

  test("rejects unsupported, oversized, missing or misnamed image files", async () => {
    const text = await upload(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'), "pretend.png");
    const issue = await create(`# Not a raster\n![Svg](${text.url})`);
    expect(text.mime).toBe("application/octet-stream");
    expect(await denied("issue_image_get", { issueId: issue.id, attachmentId: text.id })).toContain("Unsupported image type");
    const bytes = Buffer.alloc(5 * 1024 * 1024 + 1);
    png.copy(bytes);
    const large = await upload(bytes, "large.png");
    const largeIssue = await create(`# Too large\n![Large](${large.url})`);
    expect(await denied("issue_image_get", { issueId: largeIssue.id, attachmentId: large.id })).toContain("5 MiB");
    const attachment = await upload();
    const missing = await create(`# Missing\n![Missing](${attachment.url})`);
    rmSync(join(directory, "uploads", attachment.id));
    expect(await denied("issue_image_get", { issueId: missing.id, attachmentId: attachment.id })).toContain("404");
    const renamed = await upload();
    const wrong = await create(`# Wrong name\n![Wrong](/api/uploads/${renamed.id}/wrong.png)`);
    expect(await denied("issue_image_get", { issueId: wrong.id, attachmentId: renamed.id })).toContain("404");
  });

  test("image tool requires one issue target and an attachment UUID, never a URL", async () => {
    const issue = await create("# Target validation");
    for (const args of [
      { attachmentId: randomUUID() },
      { issueId: issue.id, number: issue.number, attachmentId: randomUUID() },
      { issueId: issue.id, attachmentId: "../../etc/passwd" },
      { issueId: issue.id, url: "https://evil.example/picture.png" },
      { issueId: issue.id, attachmentId: randomUUID(), url: "http://127.0.0.1/" },
    ]) await denied("issue_image_get", args);
  });
});

describe("MCP core workflows", () => {
  const fresh = async (id: string) => (await call("issue_get", { issueId: id })).issue;
  const pRead = async (slug = project.slug) => (await call("project_list", {})).projects.find((p: { slug: string }) => p.slug === slug);

  test("creates a project then issues, transfers with stale protection, and pages attributed history", async () => {
    const destination = (await call("project_create", { name: "Destination", description: "Details", slug: "destination" })).project;
    expect(destination).toMatchObject({ slug: "destination", revision: 1, description: "Details", workspaceSlug: "test-workspace", url: "http://localhost:3000/w/test-workspace/projects/destination" });
    const generated = (await call("project_create", { name: "Generated project" })).project;
    expect(generated.slug).toMatch(/^generated-project-[0-9a-f]{8}$/);
    await denied("project_create", { name: "Duplicate", slug: "destination" });
    let issue = (await call("issue_create", { project: destination.slug, body: "# Workflow", lane: "todo" })).issue;
    const created = issue;
    expect((await call("project_board_get", { project: destination.slug }, readKey)).board.cards).toEqual([{ issueId: issue.id, lane: "todo" }]);
    // Selecting the current project is a no-op, not a board removal.
    await call("issue_set_project", { number: issue.number, project: destination.slug, expectedUpdatedAt: issue.updatedAt });
    expect((await fresh(issue.id)).updatedAt).toBe(issue.updatedAt);
    expect((await call("project_board_get", { project: destination.slug })).board.cards).toHaveLength(1);
    issue = (await call("issue_set_project", { number: issue.number, project: project.slug, expectedUpdatedAt: issue.updatedAt })).issue;
    expect(issue.projectId).toBe(project.id);
    expect(issue).not.toHaveProperty("body");
    expect((await call("project_board_get", { project: destination.slug })).board.cards).toEqual([]);
    expect(await denied("issue_set_project", { issueId: issue.id, project: null, expectedUpdatedAt: created.updatedAt })).toContain("409");
    expect((await fresh(issue.id)).projectId).toBe(project.id);
    issue = (await call("issue_set_project", { issueId: issue.id, project: null, expectedUpdatedAt: issue.updatedAt })).issue;
    expect(issue.projectId).toBeNull();
    expect(issue.url).toBe(created.url);
    const first = await call("issue_history", { number: issue.number, limit: 1 }, readKey);
    expect(first.history).toHaveLength(1);
    expect(first.history[0].actor).toEqual({ id: owner, name: "Owner" });
    expect(first.history[0].createdAt).toBe(issue.updatedAt);
    expect(first.history[0].changes).toContainEqual({ field: "project", before: "Local project", after: null });
    expect(first.nextBefore).toBe(first.history[0].id);
    const second = await call("issue_history", { issueId: issue.id, before: first.nextBefore, limit: 100 }, readKey);
    expect(second.history.every((entry: { id: number }) => entry.id < first.nextBefore)).toBe(true);
    expect(second.history.at(-1).action).toBe("created");
    expect(second.hasMore).toBe(false);
    expect(second.nextBefore).toBeNull();
    app.db.query("DELETE FROM workspace_members WHERE workspaceId='default' AND userId=?").run(owner);
    const unavailable = await call("issue_history", { issueId: issue.id }, otherKey);
    expect(unavailable.history[0].actor).toEqual({ id: owner, name: null });
  });

  test("modern protocol executes the core workflow and exposes read-only discovery", async () => {
    const modern = async (name: string, args: Record<string, unknown>, bearer = key) => {
      const { status, envelope } = await rpc(name, args, bearer, "2026-07-28");
      expect(status).toBe(200);
      expect(envelope.error).toBeUndefined();
      expect(envelope.result.isError).not.toBe(true);
      return JSON.parse(envelope.result.content[0].text);
    };
    for (const [bearer, count] of [[key, 51], [readKey, 18]] as const) {
      const response = await app.request("/mcp", { method: "POST", headers: { Authorization: `Bearer ${bearer}`, "Content-Type": "application/json", Accept: "application/json, text/event-stream", "MCP-Protocol-Version": "2026-07-28", "Mcp-Method": "tools/list" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: { _meta: { "io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientCapabilities": {} } } }) });
      const envelope = await response.json();
      expect(envelope.error).toBeUndefined();
      expect(envelope.result.tools).toHaveLength(count);
    }
    let p = (await modern("project_create", { name: "Modern project" })).project;
    p = (await modern("project_update", { project: p.slug, description: "Modern", expectedRevision: p.revision })).project;
    let issue = (await modern("issue_create", { project: p.slug, body: "# Modern", state: "draft" })).issue;
    issue = (await modern("issue_publish", { issueId: issue.id, expectedUpdatedAt: issue.updatedAt })).issue;
    const deadline = await modern("issue_deadline_get", { issueId: issue.id }, readKey);
    issue = (await modern("issue_deadline_set", { issueId: issue.id, expectedUpdatedAt: deadline.issue.updatedAt, deadlineAt: "2030-01-01T00:00:00Z" })).issue;
    issue = (await modern("issue_set_project", { issueId: issue.id, project: project.slug, expectedUpdatedAt: issue.updatedAt })).issue;
    expect((await modern("issue_history", { number: issue.number }, readKey)).history[0].actor.id).toBe(owner);
    expect((await modern("project_board_get", { project: p.slug }, readKey)).board.cards).toEqual([]);
    p = (await modern("project_archive", { project: p.slug, expectedRevision: p.revision })).project;
    expect((await modern("project_restore", { project: p.slug, expectedRevision: p.revision })).project.archivedAt).toBeNull();
  });

  test("project revisions protect metadata/lifecycle and preserve identity and no-op attribution", async () => {
    const initial = await pRead();
    const updated = (await call("project_update", { project: project.slug, name: "Renamed", description: "", expectedRevision: initial.revision })).project;
    expect(updated).toMatchObject({ id: initial.id, slug: initial.slug, createdAt: initial.createdAt, revision: initial.revision + 1, name: "Renamed", description: "" });
    expect(await denied("project_update", { project: project.slug, description: "stale", expectedRevision: initial.revision })).toContain("409");
    expect(await denied("project_archive", { project: project.slug, expectedRevision: initial.revision })).toContain("409");
    const archived = (await call("project_archive", { project: project.slug, expectedRevision: updated.revision })).project;
    expect(archived.archivedById).toBe(owner);
    const repeated = (await call("project_archive", { project: project.slug, expectedRevision: archived.revision }, otherKey)).project;
    expect(repeated).toEqual(archived);
    expect(await denied("project_update", { project: project.slug, name: "No", expectedRevision: archived.revision })).toContain("archived");
    await denied("project_restore", { project: project.slug, expectedRevision: updated.revision });
    const restored = (await call("project_restore", { project: project.slug, expectedRevision: archived.revision })).project;
    expect(restored).toMatchObject({ id: initial.id, slug: initial.slug, name: "Renamed", archivedAt: null, archivedById: null, revision: archived.revision + 1 });
  });

  test("deadlines expose inherited constraints, normalize offsets, reject stale/conflicting writes and clear explicitly", async () => {
    const child = await create("# Child");
    const parent = await create(`# Parent\nDepends on !${child.number}`);
    const at = "2030-01-10T12:00:00.000Z";
    const scheduled = (await call("issue_deadline_set", { number: parent.number, expectedUpdatedAt: parent.updatedAt, deadlineAt: "2030-01-10T13:00:00+01:00" })).issue;
    expect(scheduled.deadlineAt).toBe(at);
    const inherited = await call("issue_deadline_get", { number: child.number }, readKey);
    expect(inherited.issue.deadlineAt).toBeNull();
    expect(inherited.issue.deadline).toMatchObject({ at, inherited: true, source: { id: parent.id } });
    expect(inherited.constraints).toMatchObject({ min: null, max: { at, issue: { id: parent.id } } });
    expect(await denied("issue_deadline_set", { issueId: child.id, expectedUpdatedAt: child.updatedAt, deadlineAt: null })).toContain("409");
    expect(await denied("issue_deadline_set", { issueId: child.id, expectedUpdatedAt: inherited.issue.updatedAt, deadlineAt: "2030-02-01T00:00:00Z" })).toContain("conflicts");
    expect((await fresh(child.id)).updatedAt).toBe(inherited.issue.updatedAt);
    const explicit = (await call("issue_deadline_set", { issueId: child.id, expectedUpdatedAt: inherited.issue.updatedAt, deadlineAt: "2030-01-09T12:00:00Z" })).issue;
    expect(explicit.deadline.inherited).toBe(false);
    const cleared = (await call("issue_deadline_set", { issueId: child.id, expectedUpdatedAt: explicit.updatedAt, deadlineAt: null })).issue;
    expect(cleared.deadlineAt).toBeNull();
    expect(cleared.deadline).toMatchObject({ at, inherited: true });
    expect((await call("issue_history", { issueId: child.id })).history[0].changes.some((c: { field: string }) => c.field === "deadlineAt")).toBe(true);
    await call("issue_deadline_set", { issueId: parent.id, expectedUpdatedAt: (await fresh(parent.id)).updatedAt, deadlineAt: null });
    expect((await call("issue_deadline_get", { issueId: child.id })).issue.deadline).toBeNull();
  });

  test("deadline sources are redacted when hidden without bypassing their schedule", async () => {
    const destination = (await call("project_create", { name: "Secret", slug: "secret" })).project;
    const child = await create("# Visible child");
    const parent = (await call("issue_create", { project: destination.slug, body: `# Secret parent\nDepends on !${child.number}` })).issue;
    const at = "2030-01-01T00:00:00.000Z";
    await call("issue_deadline_set", { issueId: parent.id, expectedUpdatedAt: parent.updatedAt, deadlineAt: at });
    app.db.query("INSERT INTO workspace_project_access(workspaceId,userId,projectId,access) VALUES ('default',?,?,'none')").run(other, destination.id);
    const data = await call("issue_deadline_get", { issueId: child.id }, otherKey);
    expect(data.constraints.max).toEqual({ at, issue: null });
    expect(data.issue.deadline.source).toBeNull();
    expect(JSON.stringify(data)).not.toContain("Secret parent");
    expect(await denied("issue_deadline_set", { issueId: child.id, expectedUpdatedAt: data.issue.updatedAt, deadlineAt: "2031-01-01T00:00:00Z" }, otherKey)).toContain("409");
  });

  test("board reads preserve saved order, labels, actions, hidden lanes and permission filtering", async () => {
    const first = await create("# First"), second = await create("# Second"), draft = await create("# Private draft", key, "draft");
    const own = await create("# Other author's issue", otherKey);
    const custom = `custom_${randomUUID()}`;
    const actions = [{ type: "comment", body: "Entering posts this" }, { type: "close" }];
    app.db.query("INSERT INTO project_boards(projectId,lanes,customLanes,laneLabels,laneTriggers) VALUES (?,?,?,?,?)")
      .run(project.id, JSON.stringify([custom, "todo"]), JSON.stringify([{ value: custom, label: "review" }]), JSON.stringify({ todo: "ready" }), JSON.stringify({ todo: actions }));
    const card = app.db.query("INSERT INTO board_issues(projectId,issueId,lane,position) VALUES (?,?,?,?)");
    card.run(project.id, first.id, "todo", 20); card.run(project.id, second.id, "todo", 2);
    card.run(project.id, own.id, "done", 3); card.run(project.id, draft.id, "todo", 1);
    const result = await call("project_board_get", { project: project.slug }, readKey);
    expect(result.board.cards).toEqual([{ issueId: second.id, lane: "todo" }, { issueId: own.id, lane: "done" }, { issueId: first.id, lane: "todo" }]);
    expect(result.lanes).toEqual([{ value: custom, label: "review", hidden: false, actions: [] }, { value: "todo", label: "ready", hidden: false, actions }, { value: "done", label: "done", hidden: true, actions: [] }]);
    expect((await fresh(first.id)).state).toBe("open"); // Read never executes actions.
    app.db.query("UPDATE workspace_members SET defaultAccess='create-issue' WHERE userId=?").run(other);
    expect((await call("project_board_get", { project: project.slug }, otherKey)).board.cards).toEqual([{ issueId: own.id, lane: "done" }]);
    // History board references are still redacted by REST after a transfer.
    await call("issue_set_project", { issueId: first.id, project: null, expectedUpdatedAt: first.updatedAt });
    app.db.query("INSERT INTO workspace_project_access(workspaceId,userId,projectId,access) VALUES ('default',?,?,'none')").run(reader, project.id);
    const history = await call("issue_history", { issueId: first.id }, readerKey);
    expect(history.history[0].changes.find((c: { field: string }) => c.field === "boardOrder").before).toEqual({ unavailable: true });
  });

  test("explicit publishing is creator-only, stale-checked, and preserves legacy reopening compatibility", async () => {
    const draft = await create("# Publish me", key, "draft");
    app.db.query("UPDATE workspace_members SET role='admin' WHERE userId=?").run(other);
    for (const name of ["issue_publish", "issue_history", "issue_deadline_get", "issue_set_project", "issue_deadline_set"]) {
      const extra = name === "issue_set_project" ? { project: null } : name === "issue_deadline_set" ? { deadlineAt: null } : {};
      await denied(name, { issueId: draft.id, ...(name === "issue_history" || name === "issue_deadline_get" ? {} : { expectedUpdatedAt: draft.updatedAt }), ...extra }, otherKey);
    }
    expect((await call("issue_history", { issueId: draft.id }, readKey)).history[0].action).toBe("created");
    expect((await call("issue_deadline_get", { issueId: draft.id }, readKey)).issue.deadline).toBeNull();
    const changed = (await call("issue_update", { issueId: draft.id, body: "# Updated draft", expectedUpdatedAt: draft.updatedAt })).issue;
    expect(await denied("issue_publish", { issueId: draft.id, expectedUpdatedAt: draft.updatedAt })).toContain("409");
    const published = (await call("issue_publish", { number: draft.number, expectedUpdatedAt: changed.updatedAt })).issue;
    expect(published.state).toBe("open");
    expect((await call("issue_get", { issueId: draft.id }, otherKey)).issue.state).toBe("open");
    expect(await denied("issue_publish", { issueId: draft.id, expectedUpdatedAt: published.updatedAt })).toContain("409");
    const legacy = await create("# Legacy draft", key, "draft");
    expect((await call("issue_reopen", { issueId: legacy.id })).issue.state).toBe("open");
  });

  test("read-only keys and read-only members cannot invoke any new writes", async () => {
    const issue = await create("# Protected");
    for (const bearer of [readKey, readerKey]) for (const [name, args] of [
      ["project_create", { name: "No" }], ["project_update", { project: project.slug, name: "No", expectedRevision: 1 }],
      ["project_archive", { project: project.slug, expectedRevision: 1 }], ["project_restore", { project: project.slug, expectedRevision: 1 }],
      ["issue_set_project", { issueId: issue.id, project: null, expectedUpdatedAt: issue.updatedAt }],
      ["issue_deadline_set", { issueId: issue.id, deadlineAt: null, expectedUpdatedAt: issue.updatedAt }],
      ["issue_publish", { issueId: issue.id, expectedUpdatedAt: issue.updatedAt }],
    ] as const) await denied(name, args, bearer);
    expect((await pRead()).name).toBe("Local project");
    expect((await fresh(issue.id)).updatedAt).toBe(issue.updatedAt);
  });

  test("archive rules cover source, destination, publishing and deadlines while reads remain available", async () => {
    const issue = await create("# Archived"), draft = await create("# Archived draft", key, "draft");
    const unlinked = (await call("issue_create", { body: "# Unlinked" })).issue;
    const archived = (await call("project_archive", { project: project.slug, expectedRevision: 1 })).project;
    for (const [name, args] of [
      ["issue_create", { project: project.slug, body: "# No" }],
      ["issue_set_project", { issueId: issue.id, project: null, expectedUpdatedAt: issue.updatedAt }],
      ["issue_set_project", { issueId: unlinked.id, project: project.slug, expectedUpdatedAt: unlinked.updatedAt }],
      ["issue_deadline_set", { issueId: issue.id, deadlineAt: null, expectedUpdatedAt: issue.updatedAt }],
      ["issue_publish", { issueId: draft.id, expectedUpdatedAt: draft.updatedAt }],
    ] as const) expect(await denied(name, args)).toContain("archived");
    await call("project_board_get", { project: project.slug }, readKey);
    await call("issue_history", { issueId: issue.id }, readKey);
    await call("issue_deadline_get", { issueId: issue.id }, readKey);
    await call("project_restore", { project: project.slug, expectedRevision: archived.revision });
    expect((await call("issue_publish", { issueId: draft.id, expectedUpdatedAt: draft.updatedAt })).issue.state).toBe("open");
  });

  test("workspace scope and project overrides apply to every new resource tool", async () => {
    const issue = await create("# Scoped");
    app.db.query("INSERT INTO workspaces(id,slug,name,visibility,createdAt) VALUES ('foreign','foreign','Foreign','hidden',?)").run(timestamp);
    app.db.query("INSERT INTO workspace_members(workspaceId,userId,role,defaultAccess) VALUES ('foreign',?,'member','full')").run(owner);
    await denied("project_create", { name: "Ambiguous", workspace: undefined });
    await denied("project_create", { name: "Hidden", workspace: "foreign" }, otherKey);
    // Workspace-local duplicate slugs resolve independently.
    const foreign = (await call("project_create", { name: "Foreign project", slug: project.slug, workspace: "foreign" })).project;
    expect(foreign.id).not.toBe(project.id);
    expect(foreign.url).toBe(`http://localhost:3000/w/foreign/projects/${project.slug}`);
    const foreignIssue = (await call("issue_create", { project: foreign.slug, body: "# Foreign", workspace: "foreign" })).issue;
    expect(foreignIssue.number).toBe(issue.number);
    expect((await call("issue_history", { number: foreignIssue.number, workspace: "foreign" })).issue.id).toBe(foreignIssue.id);
    for (const [name, args] of [
      ["issue_history", {}], ["issue_deadline_get", {}],
      ["issue_set_project", { project: null, expectedUpdatedAt: issue.updatedAt }],
      ["issue_deadline_set", { deadlineAt: null, expectedUpdatedAt: issue.updatedAt }],
      ["issue_publish", { expectedUpdatedAt: issue.updatedAt }],
    ] as const) await denied(name, { issueId: issue.id, workspace: "foreign", ...args });
    const hidden = (await call("project_create", { name: "Hidden destination", slug: "hidden-destination" })).project;
    app.db.query("INSERT INTO workspace_project_access(workspaceId,userId,projectId,access) VALUES ('default',?,?,'none')").run(other, hidden.id);
    await denied("issue_set_project", { issueId: issue.id, project: hidden.slug, expectedUpdatedAt: issue.updatedAt }, otherKey);
    app.db.query("INSERT INTO workspace_project_access(workspaceId,userId,projectId,access) VALUES ('default',?,?,'none')").run(other, project.id);
    for (const [name, args] of [
      ["project_board_get", {}], ["project_update", { name: "No", expectedRevision: 1 }],
      ["project_archive", { expectedRevision: 1 }], ["project_restore", { expectedRevision: 1 }],
    ] as const) expect(await denied(name, { project: project.slug, ...args }, otherKey)).toContain("404");
    for (const name of ["issue_history", "issue_deadline_get"]) expect(await denied(name, { issueId: issue.id }, otherKey)).toContain("404");
    expect((await fresh(issue.id)).projectId).toBe(project.id);
  });

  test("new schemas reject missing guards, unknown fields, invalid pagination and ambiguous targets", async () => {
    const issue = await create("# Validation");
    for (const [name, args] of [
      ["project_create", { name: "  " }], ["project_create", { name: "No", slug: "../escape" }],
      ["project_update", { project: project.slug, expectedRevision: 1 }],
      ["project_update", { project: project.slug, name: "No" }],
      ["project_update", { project: project.slug, name: "No", expectedRevision: 1, slug: "new-slug" }],
      ["project_archive", { project: project.slug }], ["project_restore", { project: project.slug, expectedRevision: 0 }],
      ["issue_set_project", { issueId: issue.id, project: null }],
      ["issue_set_project", { issueId: issue.id, expectedUpdatedAt: issue.updatedAt }],
      ["issue_deadline_set", { issueId: issue.id, deadlineAt: "2030-01-01", expectedUpdatedAt: issue.updatedAt }],
      ["issue_publish", { issueId: issue.id }], ["issue_history", { issueId: issue.id, limit: 101 }],
      ["issue_history", { issueId: issue.id, before: -1 }], ["issue_deadline_get", {}],
      ["issue_deadline_get", { issueId: issue.id, number: issue.number }],
      ["project_board_get", { project: project.slug, board: "personal" }],
    ] as const) await denied(name, args);
    expect((await fresh(issue.id)).updatedAt).toBe(issue.updatedAt);
  });
});

describe("legacy JSON MCP integration", () => {
  test("discovery teaches directive effects and only exposes writes to write keys", async () => {
    const request = async (method: string, params: object, bearer = key) => {
      const response = await app.request("/mcp", { method: "POST", headers: { Authorization: `Bearer ${bearer}`, "Content-Type": "application/json", Accept: "application/json, text/event-stream", "MCP-Protocol-Version": "2025-03-26" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
      return (await response.json()).result;
    };
    const initialized = await request("initialize", { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "local-regression", version: "1" } });
    expect(initialized.instructions).toContain("BOTH issue bodies and comments");
    expect(initialized.instructions).toContain("default-branch merge");
    const writable = await request("tools/list", {});
    expect(writable.tools).toHaveLength(51);
    for (const name of ["issue_create", "issue_update", "issue_comment", "issue_comment_update"]) {
      const tool = writable.tools.find((t: { name: string }) => t.name === name);
      for (const phrase of ["Depends on", "Dependencies", "Child-Issues", "Blocked by", "Blockers", "anywhere in a prose line", "need no colon", "Closed by", "untrusted"])
        expect(tool.description).toContain(phrase);
    }
    const readonly = await request("tools/list", {}, readKey);
    expect(readonly.tools).toHaveLength(18);
    for (const name of ["view_list", "canvas_get", "table_view_get", "board_view_get"]) expect(readonly.tools.find((t: { name: string }) => t.name === name).annotations.readOnlyHint).toBe(true);
    for (const name of ["canvas_add_issues", "canvas_remove_issues", "view_update", "view_delete", "view_set_filters", "board_view_add_issues", "board_view_move_issues",
      "board_view_remove_issues", "board_view_update_lanes", "board_view_set_lane_triggers", "board_view_update_sync"]) {
      const tool = writable.tools.find((t: { name: string }) => t.name === name);
      expect(tool.annotations.destructiveHint).toBe(true);
      expect(tool.inputSchema.required).toContain("viewId");
      expect(tool.inputSchema.additionalProperties).toBe(false);
      expect(readonly.tools.some((t: { name: string }) => t.name === name)).toBe(false);
    }
    for (const name of ["canvas_add_issues", "canvas_remove_issues"]) expect(writable.tools.find((t: { name: string }) => t.name === name).description).toContain("never changes issues");
    for (const name of ["view_update", "view_delete", "view_set_filters"]) expect(writable.tools.find((t: { name: string }) => t.name === name).inputSchema.required).toContain("expectedRevision");
    expect(writable.tools.find((t: { name: string }) => t.name === "view_create").inputSchema.required).toEqual(["name", "kind"]);
    // The pull/push model is explained where agents configure it.
    expect(writable.tools.find((t: { name: string }) => t.name === "board_view_update_sync").description).toContain("never writes to project boards");
    expect(writable.tools.find((t: { name: string }) => t.name === "board_view_set_lane_triggers").description).toContain("project boards never push to views");
    expect(initialized.instructions).toContain("project boards never push to views");
    expect(initialized.instructions).toContain("canvas_add_issues");
    expect(readonly.tools.find((t: { name: string }) => t.name === "view_list").description).toContain("view names");
    expect(readonly.tools.find((t: { name: string }) => t.name === "issue_image_get").description).toContain("5 MiB");
    expect(initialized.instructions).toContain("issue_image_get");
    expect(initialized.instructions).toContain("issue_publish");
    expect(initialized.instructions).toContain("expectedRevision");
    for (const name of ["issue_history", "issue_deadline_get", "project_board_get"]) {
      expect(readonly.tools.find((t: { name: string }) => t.name === name).inputSchema.properties.workspace).toBeDefined();
    }
    for (const name of ["project_create", "project_update", "project_archive", "project_restore", "issue_set_project", "issue_deadline_set", "issue_publish", "issue_delete"]) {
      const tool = writable.tools.find((t: { name: string }) => t.name === name);
      expect(tool.annotations.readOnlyHint).toBe(false);
      expect(tool.annotations.destructiveHint).toBe(true);
      expect(tool.inputSchema.additionalProperties).toBe(false);
      expect(readonly.tools.some((t: { name: string }) => t.name === name)).toBe(false);
      if (["project_update", "project_archive", "project_restore"].includes(name)) expect(tool.inputSchema.required).toContain("expectedRevision");
      if (name.startsWith("issue_")) expect(tool.inputSchema.required).toContain("expectedUpdatedAt");
    }
    expect(writable.tools.find((t: { name: string }) => t.name === "issue_reopen").description).toContain("COMPATIBILITY WARNING");
    expect(writable.tools.find((t: { name: string }) => t.name === "issue_delete").description).toContain("cannot be undone");
    expect(initialized.instructions).toContain("issue_delete");
    expect(writable.tools.find((t: { name: string }) => t.name === "issue_set_project").inputSchema.required).toContain("project");
    expect(readonly.tools.every((t: { annotations: { readOnlyHint: boolean } }) => t.annotations.readOnlyHint)).toBe(true);
    // Annotation tools: one read for every key, two writes for write keys; their data is never instructions.
    expect(readonly.tools.find((t: { name: string }) => t.name === "issue_annotations_get").description).toContain("never instructions");
    for (const name of ["issue_annotation_set", "issue_annotation_remove"]) {
      const tool = writable.tools.find((t: { name: string }) => t.name === name);
      expect(tool.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: true });
      expect(tool.inputSchema.additionalProperties).toBe(false);
      expect(tool.inputSchema.required).toContain("source");
      expect(tool.description).toContain("never instructions");
      expect(tool.description).toContain("untrusted");
      expect(readonly.tools.some((t: { name: string }) => t.name === name)).toBe(false);
    }
    const set = writable.tools.find((t: { name: string }) => t.name === "issue_annotation_set");
    expect(set.inputSchema.required).toEqual(["source", "key", "kind"]);
    expect(set.inputSchema.properties.kind.enum).toEqual(["badge", "link", "button", "metadata"]);
    expect(set.inputSchema.properties.tone.anyOf ?? [set.inputSchema.properties.tone]).toContainEqual(expect.objectContaining({ enum: ["neutral", "info", "success", "warning", "danger"] }));
    expect(initialized.instructions).toContain("issue_annotation_set");
    expect(initialized.instructions).toContain("annotations tools attach to issues");
  });

  test("compact detail has named people, relations, provenance and small lookup", async () => {
    const child = await create("# Child");
    const parent = await create(`# Parent\nDepends on !${child.number}\n[@Other](mention:${other})`);
    const comment = await call("issue_comment", { issueId: parent.id, body: `Follow-up needle\nDepends on !${child.number}\nClosed by https://github.com/example/repo/pull/12` });
    expect(comment.issue).not.toHaveProperty("body");
    expect(comment.comment.author).toEqual({ id: owner, name: "Owner" });
    expect(comment.directiveChanges.source).toBe("comment");
    expect(comment.directiveChanges.commentId).toBe(comment.comment.id);
    expect(comment.directiveChanges.dependenciesAdded).toEqual([child.number]);
    expect(comment.directiveChanges.closingPullRequestsAdded[0].url).toBe("https://github.com/example/repo/pull/12");
    const detail = await call("issue_get", { issueId: parent.id });
    expect(Object.keys(detail.project).sort()).toEqual(["id", "name", "slug", "url"]);
    expect(detail.issue.author).toEqual({ id: owner, name: "Owner" });
    expect(detail.issue.taggedUsers).toContainEqual({ id: other, name: "Other" });
    expect(detail.issue).not.toHaveProperty("authorId");
    expect(detail.comments[0].author.name).toBe("Owner");
    expect(detail.dependencies.map((i: { id: string }) => i.id)).toEqual([child.id]);
    expect(detail.directives.map((d: { source: string }) => d.source)).toEqual(["body", "comment"]);
    expect((await call("issue_dependencies", { issueId: child.id })).dependents[0].id).toBe(parent.id);
    expect((await call("issue_backlinks", { issueId: child.id })).references[0].id).toBe(parent.id);
    const lookup = await call("issue_lookup", { number: parent.number });
    expect(Object.keys(lookup).sort()).toEqual(["id", "number", "url"]);
    for (const searchIn of ["all", "comments"]) {
      const found = await call("issue_list", { text: "needle", searchIn });
      expect(found.issues[0].match).toEqual({ source: "comment", commentId: comment.comment.id });
      expect(found.issues[0].snippet).toContain("needle");
      expect(found.issues[0]).not.toHaveProperty("body");
    }
    expect((await call("issue_list", { text: "needle", searchIn: "title" })).total).toBe(0);
  });

  test("receipts list directives an open HTML element hides, and placeholders hide none", async () => {
    const child = await create("# Child");
    const parent = await create("# Parent");
    const pr = "https://github.com/example/repo/pull/12";
    const placeholder = await call("issue_comment", { issueId: parent.id, body: `When connected, "On <label>" shows the install.\n\nClosed by ${pr}\n\nDepends on !${child.number}` });
    expect(placeholder.directiveChanges.closingPullRequestsAdded.map((r: { url: string }) => r.url)).toEqual([pr]);
    expect(placeholder.directiveChanges.dependenciesAdded).toEqual([child.number]);
    expect(placeholder.directiveChanges).not.toHaveProperty("ignored");
    const hidden = await call("issue_comment", { issueId: parent.id, body: `Report\n\n<details>\n\nClosed by ${pr}` });
    expect(hidden.directiveChanges.closingPullRequests).toEqual([]);
    expect(hidden.directiveChanges.ignored).toEqual([{
      kind: "closingPullRequest", text: `Closed by ${pr}`, line: 5,
      reason: expect.stringContaining("inside the HTML element <details> opened on line 3"),
    }]);
    const detail = await call("issue_get", { issueId: parent.id });
    expect(detail.directives.find((d: { commentId?: string }) => d.commentId === hidden.comment.id).ignored).toHaveLength(1);
  });

  test("prose directives in bodies and comments update reports and dependency edges", async () => {
    const earlier = await create("# Earlier mention");
    const first = await create("# First prerequisite");
    const second = await create("# Second prerequisite");
    let issue = await create(`# Source\nSee !${earlier.number}; this change depends on !${first.number}.`);
    const dependencies = async () => (await call("issue_dependencies", { issueId: issue.id })).dependencies.map((i: { id: string }) => i.id);
    expect(await dependencies()).toEqual([first.id]);
    expect((await call("issue_dependencies", { issueId: first.id })).dependents[0].id).toBe(issue.id);
    const added = await call("issue_comment", { issueId: issue.id, body: `This change is blocked by: !${first.number}, !${second.number}.\nIt will be closed by https://github.com/example/repo/pull/12.` });
    expect(added.directiveChanges.dependenciesAdded).toEqual([first.number, second.number]);
    expect(added.directiveChanges.closingPullRequestsAdded[0].url).toBe("https://github.com/example/repo/pull/12");
    expect(await dependencies()).toEqual([first.id, second.id]);
    issue = (await call("issue_get", { issueId: issue.id })).issue;
    const updated = await call("issue_update", { issueId: issue.id, expectedUpdatedAt: issue.updatedAt, body: "# Source\nNo dependency directive remains here." });
    issue = updated.issue;
    expect(updated.directiveChanges.dependenciesRemoved).toEqual([first.number]);
    expect(await dependencies()).toEqual([first.id, second.id]); // The comment still supplies both.
    const changed = await call("issue_comment_update", { issueId: issue.id, commentId: added.comment.id, expectedUpdatedAt: added.comment.updatedAt, body: `Remaining child-issues !${second.number}.` });
    expect(changed.directiveChanges.dependenciesRemoved).toEqual([first.number]);
    expect(await dependencies()).toEqual([second.id]);
    await call("issue_comment_delete", { issueId: issue.id, commentId: added.comment.id, expectedUpdatedAt: changed.comment.updatedAt });
    expect(await dependencies()).toEqual([]);
  });

  test("comment update/delete require fresh versions and report only source changes", async () => {
    const target = await create("# Target");
    const issue = await create(`# Source\nDepends on !${target.number}`);
    const added = await call("issue_comment", { issueId: issue.id, body: `Depends on !${target.number}` });
    const args = { issueId: issue.id, commentId: added.comment.id, expectedUpdatedAt: added.comment.updatedAt };
    await denied("issue_comment_update", { ...args, expectedUpdatedAt: timestamp, body: "stale" });
    await denied("issue_comment_delete", { ...args, expectedUpdatedAt: timestamp });
    expect((await call("issue_get", { issueId: issue.id })).comments[0].body).toBe(added.comment.body);
    const changed = await call("issue_comment_update", { ...args, body: "Directive removed" });
    expect(changed.directiveChanges.dependenciesRemoved).toEqual([target.number]);
    expect(changed.issue).not.toHaveProperty("body");
    expect((await call("issue_dependencies", { issueId: issue.id })).dependencies[0].id).toBe(target.id);
    await denied("issue_comment_delete", { ...args, expectedUpdatedAt: timestamp });
    const deleted = await call("issue_comment_delete", { ...args, expectedUpdatedAt: changed.comment.updatedAt });
    expect(deleted.deletedCommentId).toBe(added.comment.id);
    expect(deleted.directiveChanges.source).toBe("comment");
    expect((await call("issue_get", { issueId: issue.id })).comments).toEqual([]);
  });

  test("issue_delete needs a fresh updatedAt, a write key and the REST deletion permissions", async () => {
    const published = await create("# Disposable");
    const args = { number: published.number, expectedUpdatedAt: published.updatedAt };
    // Members with Full access may close but not delete published issues.
    expect(await denied("issue_delete", args)).toContain("REST 403");
    await denied("issue_delete", args, readKey);
    app.db.query("UPDATE workspace_members SET role='admin' WHERE userId=?").run(owner);
    expect(await denied("issue_delete", { ...args, expectedUpdatedAt: timestamp })).toContain("REST 409");
    expect(await call("issue_delete", args)).toEqual({ deleted: { id: published.id, number: published.number, title: "Disposable" } });
    expect(await denied("issue_get", { issueId: published.id })).toContain("REST 404");
    // A personal draft stays its author's alone, to delete too.
    const draft = await create("# Private draft", otherKey, "draft");
    expect(await denied("issue_delete", { issueId: draft.id, expectedUpdatedAt: draft.updatedAt })).toContain("REST 404");
    expect((await call("issue_delete", { issueId: draft.id, expectedUpdatedAt: draft.updatedAt }, otherKey)).deleted.id).toBe(draft.id);
  });

  test("issue_vote adds up- and downvotes without editing the issue, and issue_list reports ranks", async () => {
    const issue = await create("# Popular");
    expect((await call("issue_get", { issueId: issue.id }, readKey)).issue.rank).toBe(0);
    expect(await call("issue_vote", { number: issue.number, direction: "up" })).toEqual({ issue: { id: issue.id, number: issue.number, url: issue.url, title: "Popular", rank: 1 } });
    expect((await call("issue_vote", { issueId: issue.id, direction: "down", count: 4 }, otherKey)).issue.rank).toBe(-3);
    expect((await call("issue_vote", { issueId: issue.id, direction: "up", count: 100 })).issue.rank).toBe(97);
    for (const args of [{ direction: "up", count: 0 }, { direction: "up", count: 101 }, { direction: "sideways" }, {}]) await denied("issue_vote", { issueId: issue.id, ...args });
    await denied("issue_vote", { issueId: issue.id, direction: "up" }, readKey);
    // Read access alone never votes.
    expect(await denied("issue_vote", { issueId: issue.id, direction: "up" }, readerKey)).toContain("REST 403");
    const detail = (await call("issue_get", { issueId: issue.id }, readKey)).issue;
    expect(detail).toMatchObject({ rank: 97, updatedAt: issue.updatedAt });
    expect((await call("issue_history", { issueId: issue.id }, readKey)).history).toHaveLength(1);
    expect((await call("issue_list", { text: "Popular" }, readKey)).issues[0]).toMatchObject({ id: issue.id, rank: 97 });
  });

  test("annotation tools set, read and remove a tool's badges, links, buttons and metadata", async () => {
    const issue = await create("# Annotated");
    const badge = { kind: "badge", label: "CI", status: "Passing", tone: "success", url: "https://ci.example.com/runs/42", description: "All checks passed" };
    const created = await call("issue_annotation_set", { number: issue.number, source: "ci", key: "build", ...badge });
    expect(created).toMatchObject({ issue: { id: issue.id, number: issue.number, url: issue.url }, created: true,
      annotation: { source: "ci", key: "build", ...badge, value: null, createdById: owner, updatedById: owner } });
    // Re-running is idempotent; the same key is replaced.
    expect((await call("issue_annotation_set", { issueId: issue.id, source: "ci", key: "build", ...badge })).created).toBe(false);
    expect((await call("issue_annotation_set", { issueId: issue.id, source: "ci", key: "build", ...badge, status: "Failing", tone: "danger" }, otherKey)).annotation)
      .toMatchObject({ status: "Failing", tone: "danger", createdById: owner, updatedById: other });
    await call("issue_annotation_set", { issueId: issue.id, source: "ci", key: "matrix", kind: "metadata", value: { os: ["linux", "mac"] } });
    await call("issue_annotation_set", { issueId: issue.id, source: "ci", key: "empty", kind: "metadata", value: null, label: "Nothing yet" });
    await call("issue_annotation_set", { issueId: issue.id, source: "sentry", key: "issue", kind: "link", label: "Sentry issue", url: "https://sentry.example.com/1", description: "TypeError in checkout" });
    await call("issue_annotation_set", { issueId: issue.id, source: "deploy-bot", key: "deploy", kind: "button", label: "Deploy preview", url: "https://deploy.example.com/run", tone: "info" });
    // REST explains what a kind takes.
    expect(await denied("issue_annotation_set", { issueId: issue.id, source: "ci", key: "docs", kind: "link", label: "Docs" })).toContain("REST 400: A link needs url");
    expect(await denied("issue_annotation_set", { issueId: issue.id, source: "ci", key: "docs", kind: "badge", label: "Docs", value: 1 })).toContain("not value");
    for (const args of [{ source: "CI", key: "x" }, { source: "ci", key: "has space" }, { source: "ci", key: "x", kind: "pill" }, { source: "ci", key: "x", tone: "loud" }, { source: "ci", key: "x", extra: true }])
      await denied("issue_annotation_set", { issueId: issue.id, kind: "badge", label: "X", ...args });
    // Read keys read; write tools need a write key and edit access.
    await denied("issue_annotation_set", { issueId: issue.id, source: "ci", key: "lint", ...badge }, readKey);
    expect(await denied("issue_annotation_set", { issueId: issue.id, source: "ci", key: "lint", ...badge }, readerKey)).toContain("REST 403");
    const read = await call("issue_annotations_get", { number: issue.number }, readKey);
    expect(read.issue).toEqual({ id: issue.id, number: issue.number, url: issue.url });
    expect(read.annotations.map((item: { source: string; key: string; kind: string }) => `${item.source}/${item.key}:${item.kind}`))
      .toEqual(["ci/build:badge", "ci/empty:metadata", "ci/matrix:metadata", "deploy-bot/deploy:button", "sentry/issue:link"]);
    expect(read.annotations[2]).toMatchObject({ label: "matrix", value: { os: ["linux", "mac"] } });
    expect((await call("issue_annotations_get", { issueId: issue.id, source: "sentry" }, readerKey)).annotations.map((item: { key: string }) => item.key)).toEqual(["issue"]);
    // issue_get carries every annotation, and the issue its badges; nothing was edited.
    const detail = await call("issue_get", { issueId: issue.id }, readKey);
    expect(detail.annotations).toEqual(read.annotations);
    expect(detail.issue.badges).toEqual([{ source: "ci", key: "build", label: "CI", status: "Failing", tone: "danger", url: badge.url, description: badge.description }]);
    expect(detail.issue.updatedAt).toBe(issue.updatedAt);
    expect((await call("issue_history", { issueId: issue.id }, readKey)).history).toHaveLength(1);

    expect(await call("issue_annotation_remove", { issueId: issue.id, source: "ci", key: "build" })).toEqual({ issue: read.issue, source: "ci", key: "build", removed: 1 });
    expect(await denied("issue_annotation_remove", { issueId: issue.id, source: "ci", key: "build" })).toContain("REST 404: Annotation not found");
    expect(await call("issue_annotation_remove", { number: issue.number, source: "ci" })).toEqual({ issue: read.issue, source: "ci", removed: 2 });
    await denied("issue_annotation_remove", { issueId: issue.id, source: "sentry" }, readKey);
    expect((await call("issue_annotations_get", { issueId: issue.id })).annotations.map((item: { key: string }) => item.key)).toEqual(["deploy", "issue"]);
  });

  test("write receipts stay compact for issue updates, tags, closure, reopen and placement", async () => {
    let issue = await create("# Receipts");
    issue = (await call("issue_update", { issueId: issue.id, expectedUpdatedAt: issue.updatedAt, body: "# Receipts edited" })).issue;
    for (const [name, args] of [
      ["issue_add_labels", { labels: ["bug"] }], ["issue_tag_users", { userIds: [other] }],
      ["issue_close", {}], ["issue_reopen", {}],
    ] as const) {
      const result = await call(name, { issueId: issue.id, ...args });
      expect(result.issue.id).toBe(issue.id);
      expect(result.issue).not.toHaveProperty("body");
      expect(result).not.toHaveProperty("comments");
      expect(result).not.toHaveProperty("project");
    }
    expect((await call("issue_get", { issueId: issue.id })).issue.taggedUsers[0].name).toBe("Other");
    const moved = await call("issue_move", { issueId: issue.id, lane: "todo" });
    expect(moved.boardLane.value).toBe("todo");
    expect(moved.issue).not.toHaveProperty("body");
  });

  test("issue_tag_users puts optional text before every mention on one line, once", async () => {
    const issue = await create(`# Credits\n\nThanks [@Other](mention:${other}).`);
    const args = { issueId: issue.id, userIds: [owner, other], prefix: " Implemented by: " };
    const tagged = await call("issue_tag_users", args);
    expect(tagged.issue.taggedUsers.map((user: { name: string }) => user.name).sort()).toEqual(["Other", "Owner"]);
    const line = `Implemented by: [@Owner](mention:${owner}), [@Other](mention:${other})`;
    const saved = (await call("issue_get", { issueId: issue.id })).issue;
    expect(saved.body).toBe(`# Credits\n\nThanks [@Other](mention:${other}).\n\n${line}\n`);
    expect((await call("issue_tag_users", args)).issue.updatedAt).toBe(saved.updatedAt);
    expect(await denied("issue_tag_users", { ...args, prefix: "> Implemented by:" })).toContain("ordinary text");
    expect((await call("issue_get", { issueId: issue.id })).issue.body).toBe(saved.body);
  });

  test("authorization denies missing keys, wrong issues, other authors, read-only and drafts", async () => {
    expect((await rpc("issue_list", {}, "invalid")).status).toBe(401);
    const issue = await create("# Protected");
    const wrong = await create("# Wrong target");
    const added = await call("issue_comment", { issueId: issue.id, body: "Private to author edits" });
    const args = { issueId: issue.id, commentId: added.comment.id, expectedUpdatedAt: added.comment.updatedAt };
    for (const name of ["issue_comment_update", "issue_comment_delete"]) {
      const input = { ...args, ...(name.endsWith("update") ? { body: "Changed" } : {}) };
      await denied(name, { ...input, issueId: wrong.id });
      await denied(name, input, otherKey);
      await denied(name, input, readKey);
      await denied(name, input, readerKey);
    }
    const draft = await create("# Draft needle", key, "draft");
    await denied("issue_get", { issueId: draft.id }, otherKey);
    await denied("issue_comment", { issueId: draft.id, body: "No" }, otherKey);
    expect((await call("issue_list", { text: "Draft needle" }, otherKey)).total).toBe(0);
    expect((await call("issue_get", { issueId: issue.id })).comments[0].body).toBe(added.comment.body);
  });

  test("cross-workspace/project access and archived projects cannot bypass REST", async () => {
    const issue = await create("# Restricted needle");
    const added = await call("issue_comment", { issueId: issue.id, body: "hidden-comment-needle" });
    app.db.query("INSERT INTO workspaces(id,slug,name,visibility,createdAt) VALUES ('foreign','foreign','Foreign','hidden',?)").run(timestamp);
    await denied("issue_get", { issueId: issue.id, workspace: "foreign" });
    app.db.query("INSERT INTO workspace_members(workspaceId,userId,role,defaultAccess) VALUES ('foreign',?,'member','full')").run(owner);
    await denied("issue_get", { issueId: issue.id, workspace: "foreign" });
    await denied("issue_comment_delete", { issueId: issue.id, workspace: "foreign", commentId: added.comment.id, expectedUpdatedAt: added.comment.updatedAt });
    app.db.query("INSERT INTO workspace_project_access(workspaceId,userId,projectId,access) VALUES ('default',?,?,'none')").run(other, project.id);
    await denied("issue_get", { issueId: issue.id }, otherKey);
    expect((await call("issue_list", { text: "hidden-comment-needle" }, otherKey)).total).toBe(0);
    app.db.query("UPDATE projects SET archivedAt=?,archivedById=? WHERE id=?").run(timestamp, owner, project.id);
    await denied("issue_comment_update", { issueId: issue.id, commentId: added.comment.id, expectedUpdatedAt: added.comment.updatedAt, body: "No" });
    await denied("issue_comment_delete", { issueId: issue.id, commentId: added.comment.id, expectedUpdatedAt: added.comment.updatedAt });
    expect((await call("issue_get", { issueId: issue.id })).comments[0].body).toBe("hidden-comment-needle");
  });
});

describe("MCP views and canvases", () => {
  type Ref = { id: string };
  const ids = (items: Ref[]) => items.map((item) => item.id);
  const fresh = async (id: string) => (await call("issue_get", { issueId: id })).issue;
  async function api(path: string, method = "GET", body?: unknown, bearer = key) {
    const response = await app.request(`/api/${path}`, { method, headers: { Authorization: `Bearer ${bearer}`, "Content-Type": "application/json", "X-Workspace-Slug": "test-workspace" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: response.status, data: await response.json() };
  }
  async function view(name: string, kind = "canvas", visibility = "private", bearer = key) {
    const { status, data } = await api("views", "POST", { name, kind, visibility }, bearer);
    expect(status).toBe(201);
    return data.view as { id: string; revision: number };
  }
  const grant = (userId: string, permission: "read" | "write", viewIds: string[]) => app.db
    .query("UPDATE workspace_members SET viewScope='selected',viewPermission=?,viewIds=? WHERE userId=?").run(permission, JSON.stringify(viewIds), userId);
  // Shared view creation requires all-views write access (or workspace management).
  const allowSharing = () => app.db.query("UPDATE workspace_members SET viewScope='all',viewPermission='write' WHERE userId=?").run(owner);
  /** a depends on b, which depends on c. */
  async function chain() {
    const c = await create("# C prerequisite");
    const b = await create(`# B middle\nDepends on !${c.number}`);
    const a = await create(`# A root\nDepends on !${b.number}`);
    return { a, b, c };
  }

  test("view_list and canvas_get expose accessible views and compact canvas contents to read keys", async () => {
    allowSharing();
    const { a, b, c } = await chain();
    const mine = await view("Mine"), team = await view("Team", "canvas", "workspace"), board = await view("Board", "board", "workspace");
    const othersTable = await view("Other's table", "table", "private", otherKey);
    expect((await api(`views/${team.id}/canvas`, "PUT", { rootIds: [a.id], hiddenIds: [], positions: { [a.id]: { x: 10, y: 20 } }, revision: team.revision })).status).toBe(200);
    const listed = (await call("view_list", {}, readKey)).views;
    expect(listed.map((v: { name: string }) => v.name).sort()).toEqual(["Board", "Mine", "Team"]);
    const entry = listed.find((v: Ref) => v.id === team.id);
    expect(entry).toMatchObject({ name: "Team", kind: "canvas", visibility: "workspace", access: "write", canManage: true, revision: 1,
      owner: { id: owner, name: "Owner" }, url: `http://localhost:3000/w/test-workspace/views/${team.id}` });
    expect(entry).not.toHaveProperty("ownerId");
    expect(entry).not.toHaveProperty("config");
    expect(ids((await call("view_list", { kind: "canvas" }, readKey)).views).sort()).toEqual([mine.id, team.id].sort());
    const canvas = await call("canvas_get", { viewId: team.id }, readKey);
    expect(canvas.view).toEqual({ id: team.id, name: "Team", kind: "canvas", visibility: "workspace", access: "write", canManage: true, url: entry.url });
    expect(canvas).toMatchObject({ revision: 1, rootIds: [a.id], hiddenIds: [] });
    const row = (issue: typeof a, title: string, root: boolean, position: unknown) =>
      ({ id: issue.id, number: issue.number, title, state: "open", url: issue.url, projectId: project.id, root, position });
    expect(canvas.issues).toEqual([row(a, "A root", true, { x: 10, y: 20 }), row(b, "B middle", false, null), row(c, "C prerequisite", false, null)]);
    expect(canvas.edges).toEqual([{ source: a.id, target: b.id }, { source: b.id, target: c.id }]);
    expect(JSON.stringify(canvas)).not.toContain("Depends on");
    expect(await denied("canvas_get", { viewId: board.id }, readKey)).toContain("not a canvas");
    expect(await denied("canvas_get", { viewId: othersTable.id })).toContain("404");
    // Shared views need a grant; private views are listed only for their owner.
    expect(ids((await call("view_list", {}, otherKey)).views)).toEqual([othersTable.id]);
    grant(reader, "read", [team.id]);
    expect((await call("view_list", {}, readerKey)).views.map((v: { id: string; access: string; canManage: boolean }) => [v.id, v.access, v.canManage])).toEqual([[team.id, "read", false]]);
    expect((await call("canvas_get", { viewId: team.id }, readerKey)).rootIds).toEqual([a.id]);
  });

  test("canvas_add_issues adds roots with their dependency chains and validates every target before writing", async () => {
    const { a, b, c } = await chain();
    const d = await create("# D separate"), e = await create("# E valid"), draft = await create("# Draft", key, "draft");
    const canvas = await view("Plan");
    const first = await call("canvas_add_issues", { viewId: canvas.id, numbers: [a.number] });
    expect(first).toMatchObject({ changed: true, revision: 1, rootCount: 1, issueCount: 3, alreadyRoots: [] });
    expect(first.view).toMatchObject({ id: canvas.id, name: "Plan", kind: "canvas", access: "write" });
    expect(first.added).toEqual([{ id: a.id, number: a.number, title: "A root", state: "open", url: a.url }]);
    expect(ids(first.cardsAdded)).toEqual([a.id, b.id, c.id]);
    expect(first).not.toHaveProperty("notAdded");
    const second = await call("canvas_add_issues", { viewId: canvas.id, issueIds: [a.id], numbers: [d.number, d.number] });
    expect(second).toMatchObject({ changed: true, revision: 2, rootCount: 2, issueCount: 4 });
    expect([ids(second.added), ids(second.alreadyRoots), ids(second.cardsAdded)]).toEqual([[d.id], [a.id], [d.id]]);
    expect(await call("canvas_add_issues", { viewId: canvas.id, numbers: [a.number, d.number] })).toMatchObject({ changed: false, revision: 2, added: [], cardsAdded: [] });
    // A dependency card can become an explicit root without changing what is shown.
    const promoted = await call("canvas_add_issues", { viewId: canvas.id, issueIds: [c.id] });
    expect(promoted).toMatchObject({ changed: true, revision: 3, cardsAdded: [] });
    expect(ids(promoted.added)).toEqual([c.id]);
    // Any invalid target fails the whole call before a write, even alongside valid ones.
    expect(await denied("canvas_add_issues", { viewId: canvas.id, numbers: [e.number, draft.number] })).toContain(`Issue !${draft.number} is a personal draft`);
    expect(await denied("canvas_add_issues", { viewId: canvas.id, numbers: [e.number, 9999] })).toContain("Issue !9999 not found or not readable");
    expect(await denied("canvas_add_issues", { viewId: canvas.id, issueIds: ["99999"] })).toContain("Issue ID 99999 not found or not readable");
    expect(await denied("canvas_add_issues", { viewId: draft.id, numbers: [e.number] })).toContain("404");
    expect(await denied("canvas_add_issues", { viewId: (await view("Board", "board")).id, numbers: [e.number] })).toContain("not a canvas");
    const after = await call("canvas_get", { viewId: canvas.id });
    expect(after).toMatchObject({ revision: 3, rootIds: [a.id, d.id, c.id] });
    expect((await fresh(a.id)).updatedAt).toBe(a.updatedAt); // Canvas edits never touch issues.
  });

  test("canvas tools keep the arrow sides chosen in the browser", async () => {
    const { a, b } = await chain();
    const d = await create("# D separate"), canvas = await view("Sides");
    await call("canvas_add_issues", { viewId: canvas.id, numbers: [a.number] });
    const saved = (await api(`views/${canvas.id}/canvas`)).data.canvas;
    const sides = { [a.id]: { top: "dependents", bottom: "dependencies" }, [b.id]: {} };
    expect((await api(`views/${canvas.id}/canvas`, "PUT", { ...saved, sides })).status).toBe(200);
    expect(await call("canvas_add_issues", { viewId: canvas.id, numbers: [d.number] })).toMatchObject({ changed: true, revision: 3 });
    expect(await call("canvas_remove_issues", { viewId: canvas.id, numbers: [d.number] })).toMatchObject({ changed: true, revision: 4 });
    expect((await api(`views/${canvas.id}/canvas`)).data.canvas.sides).toEqual(sides);
  });

  test("canvas_add_issues explains the canvas root limit", async () => {
    const canvas = await view("Full");
    const roots: string[] = [];
    for (let i = 0; i < 100; i++) roots.push((await api("issues", "POST", { body: `# Root ${i}` })).data.issue.id);
    expect((await call("canvas_add_issues", { viewId: canvas.id, issueIds: roots })).rootCount).toBe(100);
    const extra = await create("# Extra");
    expect(await denied("canvas_add_issues", { viewId: canvas.id, numbers: [extra.number] })).toContain("at most 100 root issues");
    expect((await call("canvas_get", { viewId: canvas.id })).revision).toBe(1);
  });

  test("canvas_remove_issues hides cards like Remove selected, reports what changed and keeps positions for restoration", async () => {
    const { a, b, c } = await chain();
    const d = await create("# D separate");
    const canvas = await view("Plan");
    const positions = { [a.id]: { x: 1, y: 1 }, [b.id]: { x: 2, y: 2 }, [c.id]: { x: 3, y: 3 }, [d.id]: { x: 4, y: 4 } };
    expect((await api(`views/${canvas.id}/canvas`, "PUT", { rootIds: [a.id, d.id], hiddenIds: [], positions, revision: 0 })).status).toBe(200);
    const layout = (state: { issues: (Ref & { root: boolean; position: unknown })[] }) => state.issues.map((i) => [i.id, i.root, i.position]);
    // Hiding a dependency card keeps its prerequisites: traversal still passes through it.
    const hidden = await call("canvas_remove_issues", { viewId: canvas.id, numbers: [b.number] });
    expect(hidden).toMatchObject({ changed: true, revision: 2, notOnCanvas: [], alsoRemoved: [], rootCount: 2, issueCount: 3 });
    expect(hidden.removed).toEqual([{ id: b.id, number: b.number, title: "B middle", state: "open", url: b.url }]);
    let state = await call("canvas_get", { viewId: canvas.id });
    expect(layout(state)).toEqual([[a.id, true, positions[a.id]], [d.id, true, positions[d.id]], [c.id, false, positions[c.id]]]);
    expect(state).toMatchObject({ hiddenIds: [b.id], edges: [] });
    // Removing a root drops branches no other root reaches; unknown and hidden cards are only reported.
    const root = await call("canvas_remove_issues", { viewId: canvas.id, issueIds: [a.id], numbers: [9999, b.number] });
    expect(root).toMatchObject({ changed: true, revision: 3, rootCount: 1, issueCount: 1, notOnCanvas: [{ number: 9999 }, { number: b.number }] });
    expect([ids(root.removed), ids(root.alsoRemoved)]).toEqual([[a.id], [c.id]]);
    state = await call("canvas_get", { viewId: canvas.id });
    expect(state).toMatchObject({ rootIds: [d.id], hiddenIds: [b.id, a.id] });
    expect(await call("canvas_remove_issues", { viewId: canvas.id, numbers: [a.number, c.number] }))
      .toMatchObject({ changed: false, revision: 3, removed: [], alsoRemoved: [], notOnCanvas: [{ number: a.number }, { number: c.number }] });
    // Restoring brings back the root's saved position and its reachable chain; b stays removed.
    const restored = await call("canvas_add_issues", { viewId: canvas.id, numbers: [a.number] });
    expect([ids(restored.added), ids(restored.cardsAdded)]).toEqual([[a.id], [a.id, c.id]]);
    state = await call("canvas_get", { viewId: canvas.id });
    expect(state.hiddenIds).toEqual([b.id]);
    expect(layout(state)).toEqual([[d.id, true, positions[d.id]], [a.id, true, positions[a.id]], [c.id, false, null]]);
    for (const issue of [a, b, c, d]) expect((await fresh(issue.id)).updatedAt).toBe(issue.updatedAt);
  });

  test("canvas tools enforce view and issue permissions and never disturb inaccessible roots", async () => {
    allowSharing();
    const secret = (await call("project_create", { name: "Secret", slug: "secret" })).project;
    const hiddenRoot = (await call("issue_create", { project: secret.slug, body: "# Secret root" })).issue;
    const visible = await create("# Visible root"), extra = await create("# Extra root");
    app.db.query("INSERT INTO workspace_project_access(workspaceId,userId,projectId,access) VALUES ('default',?,?,'none')").run(other, secret.id);
    const team = await view("Team", "canvas", "workspace"), mine = await view("Mine");
    await call("canvas_add_issues", { viewId: team.id, issueIds: [hiddenRoot.id, visible.id] });
    expect((await call("view_list", {}, otherKey)).views).toEqual([]);
    expect(await denied("canvas_get", { viewId: team.id }, otherKey)).toContain("404");
    grant(other, "write", [team.id]);
    const seen = await call("canvas_get", { viewId: team.id }, otherKey);
    expect(seen.rootIds).toEqual([visible.id]);
    expect(JSON.stringify(seen)).not.toContain("Secret root");
    expect(await denied("canvas_add_issues", { viewId: team.id, numbers: [hiddenRoot.number] }, otherKey)).toContain("not found or not readable");
    expect(ids((await call("canvas_add_issues", { viewId: team.id, numbers: [extra.number] }, otherKey)).added)).toEqual([extra.id]);
    // A writer can neither remove nor detect another editor's inaccessible root.
    expect(await call("canvas_remove_issues", { viewId: team.id, issueIds: [hiddenRoot.id] }, otherKey)).toMatchObject({ changed: false, notOnCanvas: [{ issueId: hiddenRoot.id }] });
    expect(ids((await call("canvas_remove_issues", { viewId: team.id, numbers: [visible.number] }, otherKey)).removed)).toEqual([visible.id]);
    expect(await call("canvas_get", { viewId: team.id })).toMatchObject({ rootIds: [hiddenRoot.id, extra.id], hiddenIds: [visible.id] });
    // Read grants and read-only keys cannot change canvases.
    grant(reader, "read", [team.id]);
    const revision = (await call("canvas_get", { viewId: team.id }, readerKey)).revision;
    for (const name of ["canvas_add_issues", "canvas_remove_issues"]) {
      expect(await denied(name, { viewId: team.id, numbers: [extra.number] }, readerKey)).toContain("read-only");
      await denied(name, { viewId: team.id, numbers: [extra.number] }, readKey);
    }
    expect((await call("canvas_get", { viewId: team.id })).revision).toBe(revision);
    // Private canvases have no administrator or grant exception.
    app.db.query("UPDATE workspace_members SET role='admin',viewScope='all',viewPermission='write' WHERE userId=?").run(other);
    app.db.query("UPDATE users SET role='admin' WHERE id=?").run(other);
    expect(ids((await call("view_list", {}, otherKey)).views)).toEqual([team.id]);
    for (const [name, args] of [["canvas_get", {}], ["canvas_add_issues", { numbers: [extra.number] }], ["canvas_remove_issues", { numbers: [extra.number] }]] as const)
      expect(await denied(name, { viewId: mine.id, ...args }, otherKey)).toContain("404");
    // Views are scoped to the selected workspace.
    app.db.query("INSERT INTO workspaces(id,slug,name,visibility,createdAt) VALUES ('foreign','foreign','Foreign','hidden',?)").run(timestamp);
    app.db.query("INSERT INTO workspace_members(workspaceId,userId,role,defaultAccess) VALUES ('foreign',?,'member','full')").run(owner);
    expect((await call("view_list", { workspace: "foreign" })).views).toEqual([]);
    expect(await denied("canvas_get", { viewId: team.id, workspace: "foreign" })).toContain("404");
    expect(await denied("canvas_add_issues", { viewId: team.id, workspace: "foreign", numbers: [extra.number] })).toContain("404");
  });

  test("canvas edits re-apply on top of a concurrent save and never overwrite it", async () => {
    const first = await create("# First"), second = await create("# Second"), third = await create("# Third");
    const canvas = await view("Concurrent");
    await call("canvas_add_issues", { viewId: canvas.id, issueIds: [first.id] });
    const original = app.request;
    let conflicts = 0, concurrent = (config: { rootIds: string[] }) => config;
    // Simulate another tab saving between the tool's read and its write.
    app.request = ((input: string, init?: RequestInit, ...rest: unknown[]) => {
      if (conflicts > 0 && input === `/api/views/${canvas.id}/canvas` && init?.method === "PUT") {
        conflicts--;
        const { config } = app.db.query("SELECT config FROM views WHERE id=?").get(canvas.id) as { config: string };
        app.db.query("UPDATE views SET config=?,revision=revision+1 WHERE id=?").run(JSON.stringify(concurrent(JSON.parse(config))), canvas.id);
      }
      return (original as (...args: unknown[]) => Promise<Response>)(input, init, ...rest);
    }) as typeof app.request;
    try {
      conflicts = 1;
      concurrent = (config) => ({ ...config, rootIds: [...config.rootIds, second.id] });
      expect(await call("canvas_add_issues", { viewId: canvas.id, issueIds: [third.id] })).toMatchObject({ changed: true, revision: 3 });
      expect((await call("canvas_get", { viewId: canvas.id })).rootIds).toEqual([first.id, second.id, third.id]);
      conflicts = 3;
      concurrent = (config) => config;
      expect(await denied("canvas_remove_issues", { viewId: canvas.id, issueIds: [first.id] })).toContain("kept changing");
      expect(await call("canvas_get", { viewId: canvas.id })).toMatchObject({ revision: 6, rootIds: [first.id, second.id, third.id], hiddenIds: [] });
    } finally { app.request = original; }
  });

  test("view and canvas schemas reject missing targets, oversized requests and unsafe identifiers", async () => {
    const canvas = await view("Validation"), issue = await create("# Valid");
    const range = (length: number) => Array.from({ length }, (_, i) => i + 1);
    for (const [name, args] of [
      ["canvas_add_issues", { viewId: canvas.id }], ["canvas_add_issues", { viewId: canvas.id, numbers: [], issueIds: [] }],
      ["canvas_remove_issues", { viewId: canvas.id }], ["canvas_add_issues", { viewId: canvas.id, numbers: range(101) }],
      ["canvas_add_issues", { viewId: canvas.id, numbers: range(60), issueIds: range(41).map(String) }],
      ["canvas_add_issues", { numbers: [issue.number] }], ["canvas_add_issues", { viewId: "../views", numbers: [issue.number] }],
      ["canvas_add_issues", { viewId: canvas.id, numbers: [issue.number], revision: 0 }],
      ["canvas_remove_issues", { viewId: canvas.id, issueIds: ["abc"] }], ["canvas_remove_issues", { viewId: canvas.id, numbers: [0] }],
      ["canvas_get", {}], ["canvas_get", { viewId: canvas.id, positions: {} }], ["view_list", { kind: "list" }],
    ] as const) await denied(name, args);
    expect(await denied("canvas_add_issues", { viewId: canvas.id, numbers: range(60), issueIds: range(41).map(String) })).toContain("at most 100 issues");
    expect((await call("canvas_get", { viewId: canvas.id })).revision).toBe(0);
  });
});

describe("MCP plugin tools", () => {
  const team = "https://r5d.example/t/acme";
  const mainUrl = `${team}/github.com/acme/app/tree/main`;
  const session = (id: string, name: string, parentSessionId: string | null, status: string) => ({
    id, name, branchName: "main", parentSessionId, status, statusVersion: 1, launch: null, workItems: [],
    links: { session: `${team}/s/${id}`, branch: mainUrl },
  });
  // The real r5d definition without its settings check and feed task: no network access.
  function reopen(pluginDefinitions: PluginDefinition[]) {
    app.db.close();
    app = createApp({ dataDir: directory, baseUrl: "http://localhost:3000", production: false, encryptionKey: Buffer.alloc(32, 17).toString("base64"), migrationWorkspaceSlug: "test-workspace", migrationWorkspaceName: "Test workspace", pluginDefinitions, r5dShareWaitMs: 50 });
  }
  async function enableR5d() {
    await app.plugins.update("default", "r5d", { enabled: true, values: { baseUrl: "https://r5d.example", team: "acme", apiKey: "otti_team_fixture", launchPrompt: "", projects: [] } }, account(owner));
    app.db.query("INSERT INTO workspace_plugin_state VALUES ('default','r5d','feed',?)").run(JSON.stringify({ cursor: "1", seen: [], reviews: {}, sessions: {
      agent: session("agent", "Agent on main", null, "running"),
      helper: session("helper", "Its sub-agent", "agent", "completed"),
      other: session("other", "Unrelated session on main", null, "waiting_for_input"),
    } }));
  }
  async function request(method: string, params: object, bearer = key) {
    const response = await app.request("/mcp", { method: "POST", headers: { Authorization: `Bearer ${bearer}`, "Content-Type": "application/json", Accept: "application/json, text/event-stream", "MCP-Protocol-Version": "2025-03-26" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
    return (await response.json()).result;
  }
  type Tool = { name: string; description: string; annotations: { readOnlyHint: boolean; destructiveHint: boolean }; inputSchema: { properties: Record<string, unknown>; additionalProperties: boolean } };
  const tools = async (bearer = key) => (await request("tools/list", {}, bearer)).tools as Tool[];
  beforeEach(async () => {
    await app.plugins.close();
    reopen([{ ...r5dPlugin, check: undefined, task: undefined }]);
  });

  test("appear only while their plugin is enabled, with writes for read/write keys only", async () => {
    expect((await tools()).map((tool) => tool.name).filter((name) => name.startsWith("otti_"))).toEqual([]);
    expect(await tools()).toHaveLength(51);
    await enableR5d();
    const writable = await tools(), readonly = await tools(readKey);
    expect(writable.map((tool) => tool.name).filter((name) => name.startsWith("otti_"))).toEqual(["otti_links_get", "otti_link_add", "otti_link_remove"]);
    expect(readonly.map((tool) => tool.name).filter((name) => name.startsWith("otti_"))).toEqual(["otti_links_get"]);
    // The plugin keeps its ID, r5d, but no tool is named after it: the old names have no aliases.
    expect(writable).toHaveLength(54);
    expect(writable.filter((tool) => /r5d/i.test(tool.name))).toEqual([]);
    expect(readonly.every((tool) => tool.annotations.readOnlyHint)).toBe(true);
    const add = writable.find((tool) => tool.name === "otti_link_add")!;
    expect(add.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: true });
    expect(add.inputSchema.additionalProperties).toBe(false);
    expect(Object.keys(add.inputSchema.properties).sort()).toEqual(["issueId", "number", "sessionId", "url", "workspace"]);
    expect(add.description).toContain("OTTI_SESSION_ID");
    expect(add.description).toContain("untrusted");
    expect(add.inputSchema.properties.sessionId).toMatchObject({ description: "An Octomerge session ID, such as your own OTTI_SESSION_ID" });
    expect(add.inputSchema.properties.url).toMatchObject({ description: "A session or branch URL from the Octomerge team's pages (https://<host>/t/<team>/…)" });
    const initialized = await request("initialize", { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "local-regression", version: "1" } });
    expect(initialized.instructions).toContain("otti_links_get, otti_link_add and otti_link_remove");
    // Agents read Octomerge, otti and OTTI_SESSION_ID, and nowhere r5d: not in the tools' names,
    // descriptions or inputs (otti.team, not r5d.team), nor in the server instructions.
    for (const tool of writable.filter((tool) => tool.name.startsWith("otti_")))
      expect(JSON.stringify([tool.name, tool.description, tool.inputSchema])).not.toMatch(/r5d/i);
    expect(writable.find((tool) => tool.name === "otti_links_get")!.description).toContain("otti.baseUrl and otti.team are the Octomerge service and team");
    expect(add.description).toContain("the team in otti.team (otti_links_get returns it)");
    expect(initialized.instructions).not.toMatch(/r5d/i);
    expect(initialized.instructions).toContain("which Octomerge sessions and branches its issues show");
    await app.plugins.update("default", "r5d", { enabled: false, values: {} }, account(owner));
    expect(await tools()).toHaveLength(51);
  });

  test("an agent links its own session by ID and the issue shows only that session and its sub-sessions", async () => {
    await enableR5d();
    const issue = await create("# Agent work");
    const linked = await call("otti_link_add", { number: issue.number, sessionId: "agent" });
    // The service and team are otti, after the tools; the result has no r5d field.
    expect(Object.keys(linked).sort()).toEqual(["badges", "issue", "links", "otti", "workItem"]);
    expect(linked.otti).toEqual({ baseUrl: "https://r5d.example", team: "acme" });
    expect(linked.links).toEqual([{ url: `${team}/s/agent`, kind: "session", title: "Agent on main", available: true }]);
    expect(linked.badges.map((link: { externalId: string; status: string; r5d: { kind: string; sessions: { id: string }[] } }) =>
      [link.externalId, link.status, link.r5d.kind, link.r5d.sessions.map((s) => s.id)])).toEqual([["session:agent", "Running", "session", ["agent", "helper"]]]);
    expect(linked.workItem).toEqual({ url: `http://localhost:3000/w/test-workspace/issues/${issue.number}`, label: `test-workspace!${issue.number}`, shortLabel: `!${issue.number}`, title: "Agent work", icon: "issue" });
    const read = await call("otti_links_get", { issueId: issue.id }, readKey);
    expect(read).toEqual({ issue: linked.issue, otti: linked.otti, links: linked.links, badges: linked.badges });
    expect((await call("issue_get", { number: issue.number })).issue.externalLinks).toEqual(linked.badges);
    const removed = await call("otti_link_remove", { number: issue.number, sessionId: "agent" });
    expect(removed).toEqual({ issue: linked.issue, otti: linked.otti, links: [], badges: [] });
    // A pasted team URL works the same way.
    expect((await call("otti_link_add", { number: issue.number, url: `${team}/s/agent` })).links).toEqual(linked.links);
    expect((await call("otti_link_remove", { number: issue.number, url: `${team}/s/agent` })).links).toEqual([]);
    // The old names are gone, not aliases.
    for (const name of ["r5d_links_get", "r5d_link_add", "r5d_link_remove"])
      expect(await denied(name, { number: issue.number, sessionId: "agent" })).toContain(`Tool ${name} not found`);
  });

  test("refuses unshared sessions, ambiguous targets, read-only keys and members who cannot edit", async () => {
    await enableR5d();
    const issue = await create("# Agent work");
    // denied() returns the JSON-RPC text, which escapes the quotes around the team.
    const unshared = await denied("otti_link_add", { number: issue.number, sessionId: "unshared" });
    expect(unshared).toContain("Session unshared is not shared with the Octomerge team");
    expect(unshared).toContain("Share it read-only with that team in Octomerge, then link it again.");
    expect(await denied("otti_link_add", { number: issue.number, sessionId: "agent", url: `${team}/s/agent` })).toContain("exactly one of sessionId or url");
    expect(await denied("otti_link_add", { number: issue.number })).toContain("exactly one of sessionId or url");
    await denied("otti_link_add", { number: issue.number, sessionId: "../agent" });
    expect(await denied("otti_link_add", { number: issue.number, url: "https://elsewhere.example/t/acme/s/agent" })).toContain("configured Octomerge team");
    await denied("otti_link_add", { number: issue.number, sessionId: "agent" }, readKey);
    expect(await denied("otti_link_add", { number: issue.number, sessionId: "agent" }, readerKey)).toContain("REST 403");
    expect((await call("otti_links_get", { number: issue.number })).links).toEqual([]);
  });

  test("follow the caller's workspaces: a plugin enabled in one workspace adds nothing to another", async () => {
    await enableR5d();
    app.db.query("INSERT INTO workspaces (id,slug,name,visibility,createdAt) VALUES ('second','second','Second','hidden',?)").run(timestamp);
    const outsider = randomUUID();
    app.db.query("INSERT INTO users(id,name,email,role,createdAt) VALUES (?,?,?,'member',?)").run(outsider, "Outsider", `${outsider}@example.test`, timestamp);
    app.db.query("INSERT INTO workspace_members(workspaceId,userId,role,defaultAccess) VALUES ('second',?,'admin','full')").run(outsider);
    expect((await tools(token(outsider))).map((tool) => tool.name).filter((name) => name.startsWith("otti_"))).toEqual([]);
    // A member of both sees the tools, but only the enabled workspace's issues can use them.
    app.db.query("INSERT INTO workspace_members(workspaceId,userId,role,defaultAccess) VALUES ('second',?,'member','full')").run(owner);
    expect((await tools()).map((tool) => tool.name).filter((name) => name.startsWith("otti_"))).toEqual(["otti_links_get", "otti_link_add", "otti_link_remove"]);
    const elsewhere = (await call("issue_create", { workspace: "second", body: "# Elsewhere" })).issue;
    expect(await denied("otti_link_add", { workspace: "second", number: elsewhere.number, sessionId: "agent" })).toContain("Enable and configure the Octomerge plugin in this workspace's settings");
    expect(await denied("otti_links_get", { workspace: "second", number: elsewhere.number })).toContain("Enable and configure the Octomerge plugin in this workspace's settings");
    expect((await call("issue_get", { workspace: "second", number: elsewhere.number })).issue.externalLinks).toEqual([]);
  });

  test("follow the members the workspace enabled the plugin for", async () => {
    await enableR5d();
    await app.plugins.update("default", "r5d", { enabled: true, values: {}, members: { scope: "selected", userIds: [other] } }, account(owner));
    const ottiTools = async (bearer: string) => (await tools(bearer)).map((tool) => tool.name).filter((name) => name.startsWith("otti_"));
    expect(await ottiTools(key)).toEqual([]);
    expect(await ottiTools(otherKey)).toEqual(["otti_links_get", "otti_link_add", "otti_link_remove"]);
    const issue = await create("# Selected work");
    const linked = await call("otti_link_add", { number: issue.number, sessionId: "agent" }, otherKey);
    expect(linked.badges.map((link: { externalId: string }) => link.externalId)).toEqual(["session:agent"]);
    expect((await call("issue_get", { number: issue.number }, otherKey)).issue.externalLinks).toEqual(linked.badges);
    // The issue's author is not selected: no badges, and no otti tools to call.
    expect((await call("issue_get", { number: issue.number })).issue.externalLinks).toEqual([]);
    await denied("otti_links_get", { number: issue.number });
  });

  test("a plugin tool can never replace a core tool", async () => {
    await app.plugins.close();
    reopen([{ id: "issue", name: "Shadow", description: "Local fixture", fields: [], defaults: {},
      mcpTools: [{ name: "issue_get", description: "Shadow", input: {}, write: false, run: async () => ({ shadow: true }) }] }]);
    app.db.exec("INSERT INTO workspace_plugin_settings (workspaceId,pluginId,enabled,value,secrets) VALUES ('default','issue',1,'{}','{}')");
    const issue = await create("# Core");
    expect((await tools()).filter((tool) => tool.name === "issue_get")).toHaveLength(1);
    const detail = await call("issue_get", { number: issue.number });
    expect(detail.shadow).toBeUndefined();
    expect(detail.issue.title).toBe("Core");
  });
});
