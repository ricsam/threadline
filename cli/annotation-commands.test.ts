import { expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { harness } from "./test-harness";

// Badges, links, buttons and metadata that tools attach to issues, from the CLI.
const { state, cli, json, issue, rest } = harness("annotation-commands");
const offline = { THREADLINE_HOST: "http://127.0.0.1:9" };

test("issue annotate adds and replaces each kind; issue annotations lists them; unannotate removes them", async () => {
  const target = await issue("# Ship the release");
  const added = await cli(["issue", "annotate", String(target.number), "ci", "build", "--kind", "badge", "--label", "CI", "--status", "Passing",
    "--tone", "success", "--url", "https://ci.example.com/runs/42", "--description", "All 112 checks passed"]);
  expect(added).toMatchObject({ code: 0, stdout: `Added badge ci/build: CI · Passing on !${target.number}.\n${state.host}/w/team/issues/${target.number}` });
  const replaced = await json(["issue", "annotate", `!${target.number}`, "ci", "build", "--kind", "badge", "--label", "CI", "--status", "Failing", "--tone", "danger"]);
  expect(replaced).toMatchObject({ issue: { id: target.id, number: target.number, title: "Ship the release", url: `${state.host}/w/team/issues/${target.number}` }, created: false,
    annotation: { source: "ci", key: "build", kind: "badge", label: "CI", status: "Failing", tone: "danger", url: null, description: null, createdById: state.richie } });
  expect((await cli(["issue", "annotate", String(target.number), "sentry", "issue", "--kind", "link", "--label", "Sentry issue", "--url", "https://sentry.example.com/issues/7"])).stdout)
    .toStartWith(`Added link sentry/issue: Sentry issue (https://sentry.example.com/issues/7) on !${target.number}.`);
  await cli(["issue", "annotate", String(target.number), "deploy-bot", "deploy", "--kind", "button", "--label", "Deploy preview", "--url", "https://deploy.example.com/run", "--tone", "info"]);
  const file = join(state.directory, "matrix.json");
  writeFileSync(file, JSON.stringify({ os: ["linux", "mac"], retries: 2 }));
  expect((await cli(["issue", "annotate", String(target.number), "ci", "matrix", "--kind", "metadata", "--value-file", file], { THREADLINE_TOKEN: state.aliceKey })).stdout)
    .toStartWith(`Added metadata ci/matrix: matrix = {"os":["linux","mac"],"retries":2} on !${target.number}.`);
  await cli(["issue", "annotate", String(target.number), "ci", "commit", "--kind", "metadata", "--value", "\"9f2c1e7\"", "--label", "Commit"]);

  const listed = await cli(["issue", "annotations", String(target.number)]);
  expect(listed.code).toBe(0);
  expect(listed.stdout.split("\n")).toEqual([
    expect.stringMatching(/^SOURCE\s+KEY\s+KIND\s+LABEL\s+STATUS\/VALUE\s+URL$/),
    expect.stringMatching(/^ci\s+build\s+badge\s+CI\s+Failing\s+-$/),
    expect.stringMatching(/^ci\s+commit\s+metadata\s+Commit\s+9f2c1e7\s+-$/),
    expect.stringMatching(/^ci\s+matrix\s+metadata\s+matrix\s+\{"os":\["linux","mac"\],"retries":2\}\s+-$/),
    expect.stringMatching(/^deploy-bot\s+deploy\s+button\s+Deploy preview\s+-\s+https:\/\/deploy\.example\.com\/run$/),
    expect.stringMatching(/^sentry\s+issue\s+link\s+Sentry issue\s+-\s+https:\/\/sentry\.example\.com\/issues\/7$/),
  ]);
  expect((await cli(["issue", "annotations", String(target.number), "--source", "ci", "--no-headers"])).stdout.split("\n").map((line) => line.split(/\s+/)[1]))
    .toEqual(["build", "commit", "matrix"]);
  expect((await cli(["issue", "annotations", String(target.number), "-o", "wide"])).stdout.split("\n")[0])
    .toMatch(/^SOURCE\s+KEY\s+KIND\s+LABEL\s+STATUS\/VALUE\s+TONE\s+UPDATED\s+DESCRIPTION\s+URL$/);
  const data = await json(["issue", "annotations", String(target.number)], { THREADLINE_TOKEN: state.readKey });
  expect(data.annotations.find((item: { key: string }) => item.key === "matrix")).toMatchObject({ value: { os: ["linux", "mac"], retries: 2 }, createdById: state.alice });
  // issue view lists the badges; the annotations did not edit the issue.
  const view = await cli(["issue", "view", String(target.number)]);
  expect(view.stdout).toMatch(/^Badges:\s+CI · Failing  ci\/build$/m);
  expect((await json(["issue", "view", String(target.number)])).issue).toMatchObject({ updatedAt: target.updatedAt, badges: [{ source: "ci", key: "build", status: "Failing" }] });

  expect(await cli(["issue", "unannotate", String(target.number), "ci", "build"])).toMatchObject({ code: 0, stdout: `Removed ci/build from !${target.number}.` });
  expect(await cli(["issue", "unannotate", String(target.number), "ci", "build"])).toMatchObject({ code: 1,
    error: `!${target.number} has no annotation ci/build; threadline issue annotations ${target.number} lists its annotations.` });
  expect(await json(["issue", "unannotate", String(target.number), "ci"])).toEqual({ issue: expect.objectContaining({ id: target.id }), source: "ci", removed: 2 });
  expect((await cli(["issue", "unannotate", String(target.number), "ci"])).stdout).toBe(`!${target.number} has no annotations from ci.`);
  expect((await cli(["issue", "annotations", String(target.number), "--source", "ci"])).stdout).toBe(`!${target.number} has no annotations from ci.`);
  expect((await json(["issue", "annotations", String(target.number)])).annotations.map((item: { key: string }) => item.key)).toEqual(["deploy", "issue"]);
  // A read-only key reads but cannot write.
  expect(await cli(["issue", "annotate", String(target.number), "ci", "lint", "--kind", "badge", "--label", "Lint"], { THREADLINE_TOKEN: state.readKey }))
    .toMatchObject({ code: 4, error: "HTTP 403: API key does not allow this operation" });
});

test("usage checks name the kind's options and fail before any request", async () => {
  const target = await issue("# Checked");
  const number = String(target.number);
  for (const [argv, error] of [
    [["ci"], "issue annotate expects an issue, a source and a key: issue annotate ISSUE SOURCE KEY --kind KIND ..."],
    [["ci", "build", "--label", "CI"], "issue annotate requires --kind badge, link, button or metadata."],
    [["ci", "build", "--kind", "pill", "--label", "CI"], "--kind must be badge, link, button or metadata."],
    [["CI", "build", "--kind", "badge", "--label", "CI"], "The source must be 1 to 40 lowercase letters and digits, with single dots, dashes or underscores between them, such as ci or deploy-bot."],
    [["ci", "build!", "--kind", "badge", "--label", "CI"], "The key must be 1 to 100 lowercase letters and digits, with single dots, dashes or underscores between them, such as build or e2e.chrome."],
    [["ci", "build", "--kind", "badge"], "A badge needs --label."],
    [["ci", "build", "--kind", "link", "--label", "Docs"], "A link needs --url."],
    [["ci", "build", "--kind", "link", "--label", "Docs", "--url", "https://docs.example.com", "--status", "New"], "A link takes --label, --url and --description, not --status."],
    [["ci", "build", "--kind", "button", "--label", "Run", "--url", "https://ci.example.com", "--value", "1"], "A button takes --label, --url, --tone and --description, not --value."],
    [["ci", "build", "--kind", "badge", "--label", "CI", "--value-file", "x.json"], "A badge takes --label, --status, --tone, --url and --description, not --value-file."],
    [["ci", "build", "--kind", "metadata"], "Metadata needs --value or --value-file."],
    [["ci", "build", "--kind", "metadata", "--value", "1", "--tone", "info"], "Metadata takes --value or --value-file, --label and --description, not --tone."],
    [["ci", "build", "--kind", "metadata", "--value", "1", "--value-file", "x.json"], "Use only one of --value and --value-file."],
    [["ci", "build", "--kind", "metadata", "--value", "v1.2"], "--value must be JSON, such as '\"v1.2\"' for a string, 42, true, null or '{\"os\": \"linux\"}'."],
    [["ci", "build", "--kind", "metadata", "--value", JSON.stringify("x".repeat(4095))], "The value must be at most 4096 bytes as JSON; this one is 4097."],
    [["ci", "build", "--kind", "badge", "--label", "x".repeat(81)], "The label must be at most 80 characters."],
    [["ci", "build", "--kind", "badge", "--label", "CI", "--label", "Again"], "Pass --label once."],
    [["ci", "build", "--kind", "badge", "--label", "CI", "--tone", "loud"], "The tone must be neutral, info, success, warning or danger."],
    [["ci", "build", "--kind", "link", "--label", "Docs", "--url", "ftp://docs.example.com"], "The url must be an absolute http or https URL."],
    [["ci", "build", "--kind", "link", "--label", "Docs", "--url", "https://user:pw@docs.example.com"], "The url cannot contain credentials."],
  ] as const) expect(await cli(["issue", "annotate", number, ...argv], offline)).toMatchObject({ code: 2, error });
  expect(await cli(["issue", "unannotate", number, "Ci"], offline)).toMatchObject({ code: 2 });
  expect(await cli(["issue", "unannotate", number], offline)).toMatchObject({ code: 2, error: "issue unannotate expects an issue, a source and optionally a key: issue unannotate ISSUE SOURCE [KEY]" });
  expect(await cli(["issue", "annotations", number, "--source", "bad source"], offline)).toMatchObject({ code: 2 });
  expect(await cli(["issue", "annotate", "ci", "build", "x", "--kind", "badge", "--label", "CI"], offline)).toMatchObject({ code: 2, error: "Expected an issue number, !NUMBER or issue URL, not \"ci\"." });
  // A value file is checked after it is read, still before any write.
  const file = join(state.directory, "broken.json");
  writeFileSync(file, "{not json");
  expect(await cli(["issue", "annotate", number, "ci", "build", "--kind", "metadata", "--value-file", file])).toMatchObject({ code: 2, error: expect.stringContaining("--value-file must be JSON") });
  writeFileSync(file, JSON.stringify({ big: "x".repeat(5000) }));
  expect(await cli(["issue", "annotate", number, "ci", "build", "--kind", "metadata", "--value-file", file])).toMatchObject({ code: 2, error: expect.stringContaining("at most 4096 bytes") });
  expect((await rest(`/api/issues/${target.id}/annotations`)).annotations).toEqual([]);
  // Server-side rules come back as request errors.
  await rest(`/api/projects/website`, "PATCH", { archived: true });
  expect(await cli(["issue", "annotate", number, "ci", "build", "--kind", "badge", "--label", "CI"])).toMatchObject({ code: 1, error: "HTTP 409: Project is archived" });
});

test("help lists the annotation commands", async () => {
  const help = (await cli(["issue", "--help"])).stdout;
  for (const line of ["issue annotations ISSUE [--source SOURCE]", "issue annotate ISSUE SOURCE KEY --kind badge|link|button|metadata [--label TEXT]",
    "[--value JSON | --value-file PATH|-]", "issue unannotate ISSUE SOURCE [KEY]", "TONE is neutral, info, success, warning or danger."]) expect(help).toContain(line);
  expect((await cli(["--help"])).stdout).toContain("issue annotate ISSUE SOURCE KEY");
});
