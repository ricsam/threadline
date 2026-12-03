import { describe, expect, test } from "bun:test";
import { addIssueDependencies, DependencyEditError, removeIssueDependencies } from "./dependency-edits";
import { extractDependencyNumbers } from "./issue-dependencies";
import { extractIssueLabels } from "./labels";

const context = { baseUrl: "https://issues.example.com", workspaceSlug: "team" };
const url = (number: number) => `${context.baseUrl}/w/team/issues/${number}`;
const parse = (body: string) => extractDependencyNumbers(body, context);
const remove = (body: string, numbers: number[], title?: string) => removeIssueDependencies(body, numbers, context, title);
const add = (body: string, numbers: number[], title = "Title") => addIssueDependencies(body, title, numbers, context);
const mention = "[@Ann](mention:11111111-1111-4111-8111-111111111111)";

describe("removing dependencies", () => {
  test.each([
    ["Depends on: !1 !2", "Depends on: !2"],
    ["Depends on !1, !2 and !3", "Depends on !2 and !3"],
    ["**Depends on:** !1, !2", "**Depends on:** !2"],
    ["Blocked by !1 and !2.", "Blocked by !2."],
    ["Depends on !1,!1, !2", "Depends on !2"],
    ["Depends on **!1**, !2", "Depends on !2"],
    ["Dependencies: !1 and !123", "Dependencies: !123"],
    ["Thanks! Depends on !1, !2", "Thanks! Depends on !2"],
    ["| Depends on !1 | x |\n| --- | --- |", "| Depends on | x |\n| --- | --- |"],
    [`Depends on [review](${url(5)}), ${url(1)} and <${url(7)}>`, `Depends on [review](${url(5)}) and <${url(7)}>`],
    ["*Depends on:*\n - !1\n - !2\n\nMore text", "*Depends on:*\n - !2\n\nMore text"],
    ["Depends on:\n1. !1\n2. !2", "Depends on:\n1. !2"],
    ["Depends on\n\n- !1\n\n- !2", "Depends on\n\n- !2"],
    ["Depends on: !1\n- !2", "Depends on:\n- !2"],
  ])("removes one reference in its own style: %j", (body, expected) => {
    expect(remove(body, [1])).toBe(expected);
    expect(parse(remove(body, [1]))).toEqual(parse(body).filter((number) => number !== 1));
  });

  test("keeps the remaining list readable", () => {
    expect(remove("Depends on !1, !2 and !3", [2])).toBe("Depends on !1 and !3");
    expect(remove("Depends on !1, !2 and !3", [3])).toBe("Depends on !1 and !2");
    expect(remove("Depends on !1, !2, and !3", [2])).toBe("Depends on !1 and !3");
    expect(remove("Depends on !1, !2, !3, !4", [2, 3])).toBe("Depends on !1, !4");
    expect(remove("Dependencies: !12 and !123", [12])).toBe("Dependencies: !123");
  });

  test("drops directive paragraphs, list items and labels that only held removed references", () => {
    expect(remove("# Title\n\nBody\n\nDepends on: !1\n", [1], "Title")).toBe("# Title\n\nBody");
    expect(remove("# Title\n\nDepends on: !1\n\nMore", [1], "Title")).toBe("# Title\n\nMore");
    expect(remove("# Title\n\n**Depends on:** !1, !2", [1, 2], "Title")).toBe("# Title");
    expect(remove("# Title\n\n*Depends on:*\n - !1\n - !2\n\nMore text", [1, 2], "Title")).toBe("# Title\n\nMore text");
    expect(remove("# Title\n\nDepends on: !1\n- !2", [1, 2], "Title")).toBe("# Title");
    expect(remove("# Title\n\nA\nDepends on: !1\nB", [1], "Title")).toBe("# Title\n\nA\nB");
    expect(remove("# Title\n\nDepends on:\n- !1 Fix login\n- !2", [1], "Title")).toBe("# Title\n\nDepends on:\n- !2");
    expect(remove("# Title\n\n- Depends on !1\n- Other", [1], "Title")).toBe("# Title\n\n- Other");
    expect(remove("# Title\r\n\r\nDepends on: !1\r\n\r\nAfter\r\n", [1], "Title")).toBe("# Title\r\n\r\nAfter\r\n");
    expect(remove("# Title\r\n\r\nDepends on:\r\n- !1\r\n- !2\r\n", [1], "Title")).toBe("# Title\r\n\r\nDepends on:\r\n- !2\r\n");
  });

  test("restores bodies exactly after an added dependency is removed again", () => {
    for (const body of ["# Title\n\nBody", "# Title\n\nBody\n", "Plain title\n\nBody text", "# Title\n\n```js\nconst a = 1;", "# Title\n\n<div>\n\nstuff"]) {
      const added = add(body, [9]);
      expect(parse(added)).toEqual([9]);
      expect(remove(added, [9], "Title")).toBe(body.trimEnd());
    }
  });

  test("never removes tags, mentions, images, links or examples", () => {
    expect(remove("Depends on:\n- !1 #urgent\n- !2", [1])).toBe("Depends on:\n- #urgent\n- !2");
    expect(remove(`Depends on:\n- !1 ${mention}`, [1])).toBe(`Depends on:\n- ${mention}`);
    expect(remove("Depends on:\n- !1 ![shot](/api/uploads/x/y.png)", [1])).toBe("Depends on:\n- ![shot](/api/uploads/x/y.png)");
    expect(remove("Depends on:\n- !1 see https://example.com/doc", [1])).toBe("Depends on:\n- see https://example.com/doc");
    expect(remove(`Depends on !1 ${mention}`, [1])).toBe(`Depends on ${mention}`);
    expect(remove("Depends on !1\n\n```\nDepends on !1\n```\n\n> Depends on !1\n\n`Depends on !1`", [1]))
      .toBe("```\nDepends on !1\n```\n\n> Depends on !1\n\n`Depends on !1`");
    expect(extractIssueLabels(remove("Depends on !1 #urgent", [1]))).toEqual(["urgent"]);
  });

  test("keeps prose and other references valid", () => {
    expect(remove("This change depends on !123.", [123])).toBe("This change depends on.");
    expect(remove("This change depends on !123 for the API.", [123])).toBe("This change depends on for the API.");
    // The keyword must stay separated from the text after it, or !4 would stop counting.
    expect(remove("Blocked by !3; also see !4", [3])).toBe("Blocked by ; also see !4");
    expect(parse(remove("Blocked by !3; also see !4", [3]))).toEqual([4]);
    expect(remove("Text \\!12 depends on \\!12", [12])).toBe("Text \\!12 depends on");
    expect(remove("Depends on !7", [8])).toBe("Depends on !7");
  });

  test("bodies keep their title and comments may become empty", () => {
    expect(remove("Depends on !1", [1])).toBe("");
    expect(() => remove("Depends on !5 and !6\n\nDetails", [5], "Depends on !5 and !6")).toThrow(DependencyEditError);
    expect(() => remove("Depends on !5", [5], "Depends on !5")).toThrow(DependencyEditError);
  });

  test("refuses forms it cannot edit without other changes", () => {
    expect(() => remove("Depends on &#33;12, !13", [12])).toThrow(DependencyEditError);
    // Removing the item would also drop its nested prerequisites.
    expect(() => remove("Depends on:\n- !1\n  - !2", [1])).toThrow(DependencyEditError);
    expect(remove("Depends on:\n- !1\n  - !2", [2])).toBe("Depends on:\n- !1");
  });
});

describe("adding dependencies", () => {
  test.each([
    ["# T\n\nBody", [5], "# T\n\nBody\n\nDepends on: !5\n"],
    ["# T\n\nBody\n\nDepends on: !1\n", [5], "# T\n\nBody\n\nDepends on: !1, !5\n"],
    ["# T\n\nBody\n\nDepends on: !1 !2\n", [5, 6], "# T\n\nBody\n\nDepends on: !1 !2 !5 !6\n"],
    ["# T\n\nDepends on !1, !2 and !3", [4], "# T\n\nDepends on !1, !2, !3 and !4"],
    ["# T\n\nDepends on !1 and !2.", [4], "# T\n\nDepends on !1, !2 and !4."],
    ["# T\n\n**Depends on:** !1, !2\n\nMore", [3], "# T\n\n**Depends on:** !1, !2, !3\n\nMore"],
    ["# T\n\n*Depends on:*\n - !1\n - !2\n\nMore text", [3], "# T\n\n*Depends on:*\n - !1\n - !2\n - !3\n\nMore text"],
    ["# T\n\nDepends on:\n1. !1\n2. !2", [3, 4], "# T\n\nDepends on:\n1. !1\n2. !2\n3. !3\n4. !4"],
    ["# T\n\nDepends on:\n- [ ] !1\n- [x] !2", [3], "# T\n\nDepends on:\n- [ ] !1\n- [x] !2\n- [ ] !3"],
    ["# T\n\n## Dependencies\n- !1\n\n## Notes\n\nDepends on: !2", [3], "# T\n\n## Dependencies\n- !1\n\n## Notes\n\nDepends on: !2, !3"],
  ] as const)("joins the last simple directive in its own style: %j + %j", (body, numbers, expected) => {
    expect(add(body, [...numbers])).toBe(expected);
  });

  test("appends a new directive when no simple directive exists", () => {
    expect(add("# T\n\nThis change depends on !1 for the API.", [3])).toBe("# T\n\nThis change depends on !1 for the API.\n\nDepends on: !3\n");
    // Extending the first line would change the derived title.
    expect(add("Depends on: !1", [3], "Depends on: !1")).toBe("Depends on: !1\n\nDepends on: !3\n");
    expect(add("# T\n\n```js\nx", [4])).toBe("# T\n\n\nDepends on: !4\n\n<!-- -->\n\n\n```js\nx");
  });

  test("skips declared numbers, including those from comments", () => {
    expect(add("# T\n\nDepends on: !1", [1])).toBe("# T\n\nDepends on: !1");
    expect(addIssueDependencies("# T", "T", [1, 2], context, [1])).toBe("# T\n\nDepends on: !2\n");
    expect(() => add("# T", [0])).toThrow();
  });

  test("round trips keep every other dependency", () => {
    const bodies = ["# T\n\nDepends on !1, !2 and !3", "# T\n\n*Depends on:*\n - !1\n - !2", "# T\n\nBlocked by !1\n\nDependencies: !2", `# T\n\nDepends on ${url(1)}, [x](${url(2)})`];
    for (const body of bodies) for (const number of [1, 2, 9]) {
      const added = add(body, [number]);
      expect(parse(added)).toEqual([...new Set([...parse(body), number])].sort((a, b) => a - b));
      const removed = remove(added, [number], "T");
      expect(parse(removed)).toEqual(parse(body).filter((value) => value !== number));
    }
  });
});
