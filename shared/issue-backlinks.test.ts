import { describe, expect, test } from "bun:test";
import { extractBacklinkNumbers } from "./issue-backlinks";

const context = { baseUrl: "https://issues.example.com", workspaceSlug: "team" };
const numbers = (markdown: string) => extractBacklinkNumbers(markdown, context);

describe("incoming issue reference parsing", () => {
  test("deduplicates standalone prose and visible blockquotes", () => {
    expect(numbers("!12 and (!34), !12.\n\n> See !56\n\nfoo!78 !0 !01 !90x !91.2 !9007199254740992")).toEqual([12, 34, 56]);
  });
  test("accepts same-instance canonical links and root-relative links with query/fragment", () => {
    expect(numbers("[link](https://issues.example.com/w/team/issues/1?q=yes#note)\n\n[link](/w/team/issues/2#note)\n\nhttps://issues.example.com/w/team/issues/3\n\n/w/team/issues/4?q=yes\n\n[link][ref]\n\n[ref]: /w/team/issues/5")).toEqual([1, 2, 3, 4, 5]);
  });
  test("ignores code, HTML, images, and labels pointing elsewhere", () => {
    expect(numbers("`!1`\n\n```md\n!2\n```\n\n<div>!3</div>\n\n![!4](/w/team/issues/5)\n\n[!6](https://elsewhere.example/w/team/issues/7)\n\n[!8](/w/other/issues/9)\n\n[!10](/w/team/issues/11)\n\n![!12][img]\n\n[img]: /w/team/issues/13")).toEqual([11]);
  });
  test("rejects noncanonical or credential-bearing links", () => {
    expect(numbers("[x](//issues.example.com/w/team/issues/1) [x](https://u@issues.example.com/w/team/issues/2) [x](/w/team/issues/03) [x](/w/team/issues/4/extra) [x](issues/5)")).toEqual([]);
  });
  test("does not find relative URLs inside other URLs or ordinary words", () => {
    expect(numbers("ftp://evil/w/team/issues/12 prefix/w/team/issues/13 //evil/w/team/issues/14")).toEqual([]);
    expect(numbers("See (/w/team/issues/15), then /w/team/issues/16.")).toEqual([15, 16]);
  });
  test("includes dependency comma lists without widening ordinary prose boundaries", () => {
    expect(numbers("Depends on !1,!2;!3\n\nordinary !4,!5")).toEqual([1, 2, 3, 4]);
    expect(numbers("Child-Issues: !1,!2;!3\n\nordinary !4,!5")).toEqual([1, 2, 3, 4]);
  });
});
