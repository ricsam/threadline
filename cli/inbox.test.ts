import { expect, test } from "bun:test";
import { harness } from "./test-harness";

const { state, cli, json, rest, issue, current } = harness("inbox");

test("notification list, read and wait follow your inbox across workspaces", async () => {
  // Alice mentions Richie twice; the actor is never notified of their own activity.
  const first = await issue(`# Renew the certificate\n\n[@Richie](mention:${state.richie}) this expires soon.`, {}, "api", state.aliceKey);
  const second = await issue(`# Review the plan\n\n[@Richie](mention:${state.richie}) please look.`, {}, "website", state.aliceKey);
  const listed = await cli(["notification", "list"]);
  expect(listed.stdout).toMatch(/^2 unread notifications\nID\s+STATUS\s+UPDATED\s+ABOUT\s+NOTIFICATION\n\d+\s+unread\s+now\s+team!2\s+Alice mentioned you in !2: @Richie please look\.\n\d+\s+unread\s+now\s+team!1\s+/);
  const page = await json(["notification", "list", "--unread", "--limit", "1"]);
  // Read before asserting: toMatchObject with asymmetric matchers replaces the matched values.
  const cursor = page.nextBefore, id = page.notifications[0].id;
  expect(page).toMatchObject({ unreadCount: 2, nextBefore: expect.any(String) });
  expect(page.notifications[0]).toMatchObject({ reason: "mention", actor: { name: "Alice" }, issue: { number: second.number, workspaceSlug: "team" } });
  expect((await json(["notification", "list", "--before", cursor])).notifications[0].issue.number).toBe(first.number);
  // Reading an issue leaves its notifications alone; notification read --issue is explicit.
  await cli(["issue", "view", String(second.number)]);
  expect((await json(["notification", "list", "--unread"])).unreadCount).toBe(2);
  expect((await cli(["notification", "read", "--issue", String(second.number)])).stdout).toBe("Marked 1 notification read; 1 unread.");
  expect((await json(["notification", "read", id])).updated).toBe(0);
  const waited = await json(["notification", "wait", "--timeout", "1"]);
  expect(waited).toMatchObject({ changed: false, notifications: [], unreadCount: 1 });
  // A change after the starting sequence ends the wait at once.
  const before = (await json(["notification", "list"])).latestSequence;
  await rest(`/api/issues/${first.id}/comments`, "POST", { body: "Any news?" }, state.aliceKey);
  const changed = await cli(["notification", "wait", "--after", String(before), "--timeout", "20"]);
  expect(changed.stdout).toMatch(/^1 notification changed; 1 unread\.\nID.*\n\d+\s+unread\s+now\s+team!1\s+Alice /);
  expect((await json(["notification", "read", "--all"])).unreadCount).toBe(0);
  for (const argv of [["read"], ["read", "1", "--all"], ["read", "abc"], ["list", "--limit", "51"], ["wait", "--timeout", "0"], ["wait", "--after", "-1"]])
    expect(await cli(["notification", ...argv])).toMatchObject({ code: 2 });
});

test("status shows unread notifications, mentions, drafts and deadlines at a glance", async () => {
  const soon = new Date(Date.now() + 3 * 86_400_000).toISOString(), late = new Date(Date.now() - 2 * 86_400_000).toISOString(), later = new Date(Date.now() + 30 * 86_400_000).toISOString();
  const mentioned = await issue(`# Renew the certificate\n\n[@Richie](mention:${state.richie}) this expires soon.`, {}, "api", state.aliceKey);
  const draft = await issue("# Write the migration guide", { state: "draft" });
  const overdue = await issue("# Fix the login redirect", { lane: "todo" });
  const dueSoon = await issue("# Ship the release");
  const notYet = await issue("# Plan the next release");
  for (const [target, at] of [[overdue, late], [dueSoon, soon], [notYet, later]] as const)
    await rest(`/api/issues/${target.id}/deadline`, "PATCH", { deadlineAt: at, expectedUpdatedAt: (await current(target)).updatedAt });
  const shown = await cli(["status"]);
  expect(shown.code).toBe(0);
  for (const line of [/^Richie \(richie@example\.test\) in workspace team$/m, /^Unread notifications \(1\)\n {2}\d+\s+unread\s+now\s+team!1\s+Alice mentioned you in !1/m,
    new RegExp(`^Open issues that mention you \\(1\\)\\n {2}NUMBER.*\\n {2}!${mentioned.number}\\s+open\\s+-\\s+-\\s+0\\s+0\\s+now\\s+Renew the certificate$`, "m"),
    new RegExp(`^Your drafts \\(1\\)\\n.*\\n {2}!${draft.number}\\s+draft`, "m"),
    new RegExp(`^Overdue \\(1\\)\\n.*\\n {2}!${overdue.number}\\s+open\\s+todo\\s+2d overdue`, "m"),
    new RegExp(`^Due within 7 days \\(1\\)\\n.*\\n {2}!${dueSoon.number}\\s+open\\s+-\\s+(2|3)d left`, "m")])
    expect(shown.stdout).toMatch(line);
  expect(shown.stdout).not.toContain("Plan the next release");
  const data = await json(["status"]);
  expect(data).toMatchObject({ user: { id: state.richie, name: "Richie" }, workspace: "team", notifications: { unreadCount: 1 },
    mentioned: [{ number: mentioned.number, author: { name: "Alice" }, project: { slug: "api" } }], drafts: [{ number: draft.number }],
    overdue: [{ number: overdue.number, boardLane: { label: "todo" } }], dueSoon: [{ number: dueSoon.number }] });
  const empty = await cli(["status"], { THREADLINE_TOKEN: state.aliceKey });
  expect(empty.stdout).toMatch(/^Your drafts \(0\)\n {2}None\.$/m);
});

test("stats summarizes the statistics page for a period and project", async () => {
  const target = await issue("# Counted #metrics");
  await rest(`/api/issues/${target.id}/close`, "POST", { reason: "completed" });
  await issue("# Elsewhere", {}, "api", state.aliceKey);
  const shown = await cli(["stats"]);
  for (const line of [/^Statistics for team: \d{4}-\d\d-\d\d to \d{4}-\d\d-\d\d \(30 days\)$/m, /^Created:\s+2$/m, /^Closed:\s+1$/m,
    /^You:\s+created 1, closed 1, mentioned 0$/m, /^Top creators:\s+(Richie 1, Alice 1|Alice 1, Richie 1)$/m, /^Top tags:\s+#metrics 1$/m])
    expect(shown.stdout).toMatch(line);
  const website = await json(["stats", "--period", "current-week", "--project", "website"]);
  expect(website).toMatchObject({ period: "current-week", summary: { created: 1, closed: 1 } });
  expect((await json(["stats", "--days", "7", "--project", "none"])).summary.created).toBe(0);
  for (const argv of [["--days", "14"], ["--period", "next-week"], ["--days", "7", "--period", "last-week"]])
    expect(await cli(["stats", ...argv])).toMatchObject({ code: 2 });
  expect(await cli(["stats", "--project", "nowhere"])).toMatchObject({ code: 2, error: "No project \"nowhere\" in workspace team. threadline project list shows the projects you can see." });
  expect((await cli(["stats", "--project", "API"])).stdout).toMatch(/^Statistics for team \(api\): /);
});
