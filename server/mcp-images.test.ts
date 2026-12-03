import { describe, expect, test } from "bun:test";
import type { IssueDetail } from "../shared/types";
import { issueImageReferences } from "./mcp-images";

const id = "12345678-1234-4234-8234-123456789abc";
const other = "abcdef12-abcd-4abc-8abc-abcdef123456";
const base = "https://threadline.example/deployment/path";
const path = (name = "image.png", attachmentId = id) => `/api/uploads/${attachmentId}/${name}`;
function detail(body: string, comments: string[] = []): IssueDetail {
  return {
    issue: { body } as IssueDetail["issue"],
    comments: comments.map((body, index) => ({ id: `comment-${index}`, body }) as IssueDetail["comments"][number]),
  };
}
const images = (body: string, comments: string[] = []) => [...issueImageReferences(detail(body, comments), base, "team")];

describe("issueImageReferences", () => {
  test("discovers inline, full/collapsed/shortcut references in document order", () => {
    const result = images(`![inline](${path()})\n\n![Full][ MIXED label ]\n\n![collapsed][]\n\n![shortcut]\n\n[mixed LABEL]: ${path("two.png", other)}\n[collapsed]: ${path("three.png", "00000000-0000-0000-0000-000000000003")}\n[shortcut]: ${path("four.png", "00000000-0000-0000-0000-000000000004")}`);
    expect(result.map(image => image.alt)).toEqual(["inline", "Full", "collapsed", "shortcut"]);
    expect(result[0]).toEqual({ attachmentId: id, name: "image.png", alt: "inline", source: "body", url: `https://threadline.example${path()}?workspace=team` });
  });

  test("decodes Markdown escapes/entities, Unicode and percent-encoded names once", () => {
    for (const [raw, name] of [
      ["screen\\(1\\).png", "screen(1).png"],
      ["screen&amp;shot.png", "screen&shot.png"],
      ["screen%20shot%23%3F.png", "screen shot#?.png"],
      ["café.png", "café.png"],
      ["screen shot.png", "screen shot.png"],
      ["screen%252Fshot.png", "screen%2Fshot.png"],
    ]) {
      const result = images(`![a &amp; b](<${path(raw)}>)`);
      expect(result).toHaveLength(1);
      expect(result[0]!.name).toBe(name!);
      expect(result[0]!.alt).toBe("a & b");
      expect(result[0]!.url).toBe(`https://threadline.example${path(encodeURIComponent(name!))}?workspace=team`);
    }
  });

  test("accepts same origin absolute/network paths, encoded UUID and matching workspace", () => {
    for (const raw of [path(), `https://threadline.example${path()}`, `//threadline.example${path()}`, `https://THREADLINE.example:443${path()}`, path("image.png", id.toUpperCase()), path("image.png", id.replace("1", "%31")), `${path()}?workspace=team`, `${path()}?%77orkspace=team#discarded`]) {
      expect(images(`![](${raw})`)[0]?.url).toBe(`https://threadline.example${path()}?workspace=team`);
    }
  });

  test("ignores code, raw HTML, plain links, unused definitions and unresolved images", () => {
    expect(images(`\`![inline](${path()})\`\n\n\`\`\`md\n![fenced](${path()})\n\`\`\`\n\n    ![indent](${path()})\n\n<img src="${path()}">\n\n[plain](${path()})\n\n[unused]: ${path()}\n\n![missing][absent]`)).toEqual([]);
  });

  test("walks GFM tables, blockquotes, list items, and linked images", () => {
    expect(images(`| image |\n| --- |\n| ![table](${path()}) |`)[0]?.alt).toBe("table");
    expect(images(`> - [![nested](${path()})](https://elsewhere.example/)`)[0]?.alt).toBe("nested");
  });

  test("first definition wins even when the first URL is not eligible", () => {
    expect(images(`![ref]\n\n[ref]: https://evil.example/image.png\n[REF]: ${path()}`)).toEqual([]);
  });

  test("deduplicates attachment IDs per source while preserving first name and alt", () => {
    const result = images(`![first](${path()}) ![second](${path("other.png")})`, [`![comment](${path()}) ![repeat](${path()})`, `![later](${path()})`]);
    expect(result.map(({ source, commentId, alt, name }) => ({ source, commentId, alt, name }))).toEqual([
      { source: "body", commentId: undefined, alt: "first", name: "image.png" },
      { source: "comment", commentId: "comment-0", alt: "comment", name: "image.png" },
      { source: "comment", commentId: "comment-1", alt: "later", name: "image.png" },
    ]);
  });

  test("reference definitions do not leak between sources", () => {
    expect(images(`[ref]: ${path()}`, ["![ref]", `![ref]\n\n[ref]: ${path("comment.png")}`]).map(image => image.commentId)).toEqual(["comment-1"]);
  });

  test("rejects external, credentialed, ambiguous and malformed URLs", () => {
    const rejected = [
      `https://evil.example${path()}`, `//evil.example${path()}`, `http://threadline.example${path()}`,
      `https://threadline.example.evil.test${path()}`, `https://user:pass@threadline.example${path()}`,
      `https://user@threadline.example${path()}`, `https://@threadline.example${path()}`, `https://:@threadline.example${path()}`, `https://threadline.example:444${path()}`,
      `data:image/png;base64,aaaa`, `javascript:alert(1)`, `ftp://threadline.example${path()}`,
      `${path()}?workspace=foreign`, `${path()}?workspace=team&workspace=team`, `${path()}?other=team`, `${path()}?workspace=team&x=1`,
      `/prefix${path()}`, `/prefix/..${path()}`, `api/uploads/${id}/image.png`, `${path()}/extra`,
      path("%2Fetc"), path("%5Cetc"), path("%00.png"), path("%1f.png"), path("%7f.png"), path("%C2%85.png"),
      path("."), path(".."), path("%2e"), path("%2E%2e"), path(""), path("bad%"), path("%FF"),
      path("image.png", "not-a-uuid"), path("image.png", `${id}%2Fextra`), path("image.png", `%25${id}`),
      path("a&#92;b.png"), path("a&#9;b.png"), `https://threadline.example&#10;${path()}`,
      `${path()}?workspace=team&#92;x`, `${path()}#&#9;fragment`,
    ];
    for (const url of rejected) expect(images(`![](<${url}>)`)).toEqual([]);
  });

  test("canonical URL uses selected workspace and strips original fragments", () => {
    const result = [...issueImageReferences(detail(`![](${path()}#fragment)`), base, "a b&c")];
    expect(result[0]?.url).toBe(`https://threadline.example${path()}?workspace=a%20b%26c`);
  });

  test("parses sources lazily and does not impose a summary limit", () => {
    const input = detail(`![](${path()})`);
    Object.defineProperty(input, "comments", { get() { throw new Error("comments read"); } });
    const iterator = issueImageReferences(input, base, "team");
    expect(iterator.next().value?.attachmentId).toBe(id);
    iterator.return(undefined);
    const bodies = Array.from({ length: 105 }, (_, i) => `![${i}](${path("image.png", `00000000-0000-0000-0000-${String(i).padStart(12, "0")}`)})`);
    expect(images(bodies.join("\n"))).toHaveLength(105);
  });

  test("invalid deployment URL yields no results", () => {
    for (const invalid of ["bad url", "file:///tmp", "data:text/plain,a"]) {
      expect([...issueImageReferences(detail(`![](${path()})`), invalid, "team")]).toEqual([]);
    }
  });
});
