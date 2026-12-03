import { describe, expect, test } from "bun:test";
import { defaultIssueColumns, normalizeIssueColumns, type IssueColumnPreference } from "./issue-table-columns";

describe("deadline column preferences", () => {
  test("duration is shown by default and exact deadline is opt-in", () => {
    expect(defaultIssueColumns(true)).toContainEqual({ key: "timeLeft", visible: true });
    expect(defaultIssueColumns(true)).toContainEqual({ key: "deadline", visible: false });
    expect(defaultIssueColumns(false).some(column => column.key === "project")).toBe(false);
  });
  test("old persisted choices keep their order and visibility and append new defaults", () => {
    const old: IssueColumnPreference[] = [{ key: "created", visible: false }, { key: "title", visible: true }, { key: "number", visible: false }];
    const migrated = normalizeIssueColumns(old, true);
    expect(migrated.slice(0, 3)).toEqual(old);
    expect(migrated).toContainEqual({ key: "timeLeft", visible: true });
    expect(migrated).toContainEqual({ key: "deadline", visible: false });
    expect(normalizeIssueColumns(migrated, true)).toEqual(migrated);
  });
  test("saved deadline choices survive and malformed settings are safe", () => {
    const columns = normalizeIssueColumns([{ key: "deadline", visible: true }, { key: "timeLeft", visible: false }, { key: "title", visible: false }, { key: "deadline" }, { key: "bogus" }, null], false);
    expect(columns.slice(0, 3)).toEqual([{ key: "deadline", visible: true }, { key: "timeLeft", visible: false }, { key: "title", visible: true }]);
    expect(columns.filter(column => column.key === "deadline")).toHaveLength(1);
    expect(normalizeIssueColumns({}, true)).toEqual(defaultIssueColumns(true));
  });
});

describe("rank column preferences", () => {
  test("rank is shown by default right after the issue title", () => {
    for (const includeProject of [true, false]) {
      const keys = defaultIssueColumns(includeProject).map(column => column.key);
      expect(keys.indexOf("rank")).toBe(keys.indexOf("title") + 1);
      expect(defaultIssueColumns(includeProject)).toContainEqual({ key: "rank", visible: true });
    }
  });
  test("layouts saved before ranking keep their order and gain a visible rank column at the end", () => {
    const saved: IssueColumnPreference[] = [{ key: "title", visible: true }, { key: "number", visible: true }, { key: "timeLeft", visible: true }, { key: "deadline", visible: false },
      { key: "state", visible: true }, { key: "lane", visible: false }, { key: "labels", visible: true }, { key: "tagged", visible: true }, { key: "creator", visible: true }, { key: "created", visible: true }];
    const migrated = normalizeIssueColumns(saved, false);
    expect(migrated).toEqual([...saved, { key: "rank", visible: true }]);
    expect(normalizeIssueColumns([...saved, { key: "rank", visible: false }], false).at(-1)).toEqual({ key: "rank", visible: false });
  });
});
