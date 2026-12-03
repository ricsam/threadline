import { expect, test } from "bun:test";
import { initialIssueTableState } from "./issue-table";
import { parseIssueTablePreferences, serializeIssueTablePreferences } from "./issue-table-preferences";

for (const sort of ["deadline", "timeLeft"] as const) {
  test(`${sort} persists independently of filter field support`, () => {
    const state = { ...initialIssueTableState, sort, direction: "descending" as const };
    expect(parseIssueTablePreferences(serializeIssueTablePreferences(state), true)).toEqual(state);
    expect(parseIssueTablePreferences(serializeIssueTablePreferences(state), false)).toEqual(state);
  });
}
test("invalid and unavailable sort columns still fall back safely", () => {
  expect(parseIssueTablePreferences('{"sort":"bogus"}').sort).toBe("number");
  expect(parseIssueTablePreferences('{"sort":"project"}', false).sort).toBe("number");
  expect(parseIssueTablePreferences('{"sort":"project"}', true).sort).toBe("project");
  expect(parseIssueTablePreferences("invalid").sort).toBe("number");
});
