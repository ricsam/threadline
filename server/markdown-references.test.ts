import { expect, test } from "bun:test";
import { extractBacklinkNumbers } from "../shared/issue-backlinks";
import { extractDependencyNumbers } from "../shared/issue-dependencies";
import { closedByReferences } from "./plugins/github-references";
import { markdownReferences, markdownReferenceStats } from "./markdown-references";

const context = { baseUrl: "https://tracker.example", workspaceSlug: "team" };
const bodies = [
  "# Plain issue\n\nNothing to see.",
  "# Parent\n\nDepends on !1, !2 and https://tracker.example/w/team/issues/3",
  "# Mixed\n\nBlocked by !4\n\nSee !5 and [the plan](https://tracker.example/w/team/issues/6).\n\n> Depends on !7 (quoted)\n\n`Depends on !8`",
  "# List\n\nDependencies:\n\n- !9\n- !10\n\nClosed by https://github.com/acme/one/pull/12",
  "Closed by https://github.com/acme/one/pull/13 and closed by https://github.com/acme/two/pull/14\n\n```\nClosed by https://github.com/acme/one/pull/15\n```",
  "# Other workspace\n\nDepends on https://tracker.example/w/elsewhere/issues/11",
];

test("one parse yields what each extractor returns on its own", () => {
  for (const body of bodies) {
    const references = markdownReferences(body, context);
    expect([...references.dependencies]).toEqual(extractDependencyNumbers(body, context));
    expect([...references.backlinks]).toEqual(extractBacklinkNumbers(body, context));
    expect(references.closing.map((reference) => ({ ...reference }))).toEqual(closedByReferences(body));
    // Backlinks include every dependency.
    expect(references.dependencies.every((number) => references.backlinks.includes(number))).toBe(true);
  }
});

test("a body is parsed once and shared, frozen, until its text or workspace changes", () => {
  const body = `# Cached ${crypto.randomUUID()}\n\nDepends on !21`;
  const first = markdownReferences(body, context);
  const before = markdownReferenceStats();
  const again = markdownReferences(body, context);
  expect(again).toBe(first);
  expect(markdownReferenceStats()).toMatchObject({ hits: before.hits + 1, misses: before.misses });
  expect(Object.isFrozen(first) && Object.isFrozen(first.dependencies) && Object.isFrozen(first.backlinks) && Object.isFrozen(first.closing)).toBe(true);
  expect(() => (first.dependencies as number[]).push(1)).toThrow();

  // A canonical URL only counts in its own workspace and instance.
  const linked = `# Linked ${crypto.randomUUID()}\n\nDepends on https://tracker.example/w/team/issues/22`;
  expect(markdownReferences(linked, context).dependencies).toEqual([22]);
  expect(markdownReferences(linked, { ...context, workspaceSlug: "renamed" }).dependencies).toEqual([]);
  expect(markdownReferences(linked, { ...context, baseUrl: "https://other.example" }).dependencies).toEqual([]);
  expect(markdownReferences(`${body}\n`, context)).not.toBe(first);
});
