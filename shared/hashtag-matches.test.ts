import { describe, expect, test } from "bun:test";
import { isLabel, matchHashtags } from "./hashtag-matches";
import { extractIssueLabels, labelMarkdown } from "./labels";
import { isLaneName } from "./lane-names";
import { orderedLanes } from "./board";
import { tagQuery } from "../src/components/tag-autocomplete";

describe("letter-first labels and lane names", () => {
  test("shares validation for new names", () => {
    for (const value of ["bug", "p1", "p-123", "needs-review"]) {
      expect(isLabel(value)).toBe(true);
      expect(isLaneName(value)).toBe(true);
    }
    for (const value of ["123", "123abc", "1-2", "", "Bug", "a--b", "a-", "a\n", "café"]) {
      expect(isLabel(value)).toBe(false);
      expect(isLaneName(value)).toBe(false);
      expect(() => labelMarkdown(value)).toThrow();
    }
  });

  test("numeric references remain prose, never shortened tags", () => {
    const text = "😀 #123 #123abc #1-2 #bug #p1 #p-123 #bugFix #bug_bad #café";
    const matches = matchHashtags(text);
    expect(matches.map(match => match.label)).toEqual(["bug", "p1", "p-123"]);
    for (const match of matches) expect(text.slice(match.start, match.end)).toBe(`#${match.label}`);
    expect(extractIssueLabels(text + "\n\n\\#456 `#code` [#linked](https://example.com) https://example.com/#url")).toEqual(["bug", "p1", "p-123"]);
  });

  test("autocomplete does not treat issue numbers as tags", () => {
    expect(tagQuery("See #123")).toBeNull();
    expect(tagQuery("See #123abc")).toBeNull();
    expect(tagQuery("Add #")?.query).toBe("");
    expect(tagQuery("Add #p1-")?.query).toBe("p1-");
  });

  test("legacy numeric lane names remain readable with stable IDs", () => {
    expect(orderedLanes(["custom_legacy"], [{ value: "custom_legacy", label: "123" }])).toEqual([{ value: "custom_legacy", label: "123" }]);
  });
});
