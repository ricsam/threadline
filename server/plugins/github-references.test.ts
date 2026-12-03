import { describe, expect, test } from "bun:test";
import { closedByReferences, githubPullReference } from "./github-references";

const url = "https://github.com/Owner/Repo/pull/123";
const expected = [{ repository: "owner/repo", number: 123 }];

describe("closedByReferences", () => {
  test.each([
    `Closed by ${url}`,
    `Some context: CLOSED by ${url}. More context.`,
    `Closed\nby\n${url}`,
    `Closed by <${url}>.`,
    `Closed by [the fix](${url}).`,
    `Closed by [the fix][pr]\n\n[pr]: ${url}`,
    `**Closed** *by* **${url}**`,
    `~~Closed by ${url}~~`,
    `# Closed by ${url}`,
    `- Closed by ${url}`,
    `Closed by ${url},`,
    `(Closed by ${url})`,
    `Closed by ${url}!`,
    `Closed by ${url};`,
    `| Resolution |\n| --- |\n| Closed by ${url} |`,
  ])("recognizes prose: %s", (body) => {
    expect(closedByReferences(body)).toEqual(expected);
  });

  test.each([
    `\`Closed by ${url}\``,
    `\`\`Closed by ${url}\`\``,
    `\`\`\`md\nClosed by ${url}\n\`\`\``,
    `~~~\nClosed by ${url}\n~~~`,
    `    Closed by ${url}`,
    `> Closed by ${url}`,
    `> Example\n>\n> - Closed by ${url}`,
    `<div>Closed by ${url}</div>`,
    `<div>\n\nClosed by ${url}\n\n</div>`,
    `Example <span>\n\nClosed by ${url}\n\n</span>`,
    `<!-- Closed by ${url} -->`,
    `Example <span>Closed by ${url}</span>`,
    `Example <span>**Closed** by [fix](${url})</span>`,
    `Example <span><i>Closed by ${url}</i></span>`,
    `Closed by \`${url}\``,
    `Closed \`example\` by ${url}`,
    `Closed by \`example\` ${url}`,
    `Closed <!-- example --> by ${url}`,
    `Closed <span>example</span> by ${url}`,
    `Closed by ![example](${url})`,
    `Closed by [example](https://example.com) ${url}`,
    `Closed\n\nby ${url}`,
    `Closed by\n\n${url}`,
    `- Closed\n- by ${url}`,
    `# Closed\n\nby ${url}`,
    `Closed\n\n> example\n\nby ${url}`,
    `| Closed | by ${url} |\n| --- | --- |`,
    `[Closed by ${url}](https://example.com)`,
    `[example]: ${url} "Closed by ${url}"`,
  ])("ignores examples and split directives: %s", (body) => {
    expect(closedByReferences(body)).toEqual([]);
  });

  test("excluded examples do not hide unrelated prose directives", () => {
    expect(closedByReferences(`> Closed by https://github.com/owner/repo/pull/999\n\nClosed by ${url}`)).toEqual(expected);
    expect(closedByReferences(`Example <span>Closed by https://github.com/owner/repo/pull/999</span>. Closed by ${url}`)).toEqual(expected);
    expect(closedByReferences(`Example <br> Closed by ${url}`)).toEqual(expected);
    expect(closedByReferences(`Example <!-- note --> Closed by ${url}`)).toEqual(expected);
    expect(closedByReferences(`Example <!-- <span> --> Closed by ${url}`)).toEqual(expected);
    expect(closedByReferences(`<div>\n\nClosed by https://github.com/owner/repo/pull/999\n\n</div>\n\nClosed by ${url}`)).toEqual(expected);
  });

  test("deduplicates canonical references and retains distinct PRs", () => {
    expect(closedByReferences(`Closed by ${url}\n\nClosed by ${url.toLowerCase()}/\n\nClosed by https://github.com/owner/repo/pull/124`)).toEqual([
      ...expected, { repository: "owner/repo", number: 124 },
    ]);
  });

  test.each([
    "https://github.com.evil.test/owner/repo/pull/123",
    "https://github.com/owner/repo/issues/123",
    "https://github.com/owner/repo/pull/123/files",
    "https://github.com/owner/repo/pull/0",
    "https://github.com/owner/repo/pull/9007199254740992",
    "https://github.com/owner/repo/pull/123?query=value",
    "https://github.com/owner/repo/pull/123#fragment",
    "https://github.com/owner/../pull/123",
  ])("rejects noncanonical PR URLs: %s", (value) => {
    expect(githubPullReference(value)).toBeNull();
    expect(closedByReferences(`Closed by ${value}`)).toEqual([]);
    expect(closedByReferences(`Closed by [fix](${value})`)).toEqual([]);
  });
});
