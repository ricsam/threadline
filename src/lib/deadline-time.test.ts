import { describe, expect, test } from "bun:test";
import { effectiveDeadlineAt, formatDeadlineDateTime, formatDeadlineTime } from "./deadline-time";

const now = Date.parse("2026-10-25T12:00:00Z");
const at = (delta: number) => new Date(now + delta).toISOString();
describe("deadline duration", () => {
  test("sub-minute and exact instant boundaries do not become zero minutes", () => {
    expect(formatDeadlineTime(at(1), now)).toBe("less than a minute left");
    expect(formatDeadlineTime(at(59_999), now)).toBe("less than a minute left");
    expect(formatDeadlineTime(at(0), now)).toBe("Due now");
    expect(formatDeadlineTime(at(-1), now)).toBe("less than a minute overdue");
    expect(formatDeadlineTime(at(60_000), now)).toBe("1 minute left");
    expect(formatDeadlineTime(at(-60_000), now)).toBe("1 minute overdue");
  });
  test("uses completed duration units without prematurely rounding up", () => {
    expect(formatDeadlineTime(at(3_599_999), now)).toBe("59 minutes left");
    expect(formatDeadlineTime(at(3_600_000), now)).toBe("1 hour left");
    expect(formatDeadlineTime(at(86_399_999), now)).toBe("23 hours left");
    expect(formatDeadlineTime(at(86_400_000), now)).toBe("1 day left");
    expect(formatDeadlineTime(at(2 * 86_400_000), now)).toBe("2 days left");
    expect(formatDeadlineTime(at(-2 * 86_400_000), now)).toBe("2 days overdue");
  });
  test("supports relative wording and invalid values", () => {
    expect(formatDeadlineTime(at(5 * 86_400_000), now, "relative")).toBe("in 5 days");
    expect(formatDeadlineTime(at(-3_600_000), now, "relative")).toBe("1 hour ago");
    expect(formatDeadlineTime("bad", now)).toBe("Invalid deadline");
  });
  test("uses elapsed hours across spring and fall DST changes", () => {
    expect(formatDeadlineTime("2026-03-08T12:00:00-04:00", Date.parse("2026-03-07T12:00:00-05:00"))).toBe("23 hours left");
    expect(formatDeadlineTime("2026-11-01T12:00:00-05:00", Date.parse("2026-10-31T12:00:00-04:00"))).toBe("1 day left");
  });
  test("exact tooltips distinguish ambiguous local times and include seconds and zones", () => {
    const early = formatDeadlineDateTime("2026-11-01T05:30:42Z", "en-US", "America/New_York");
    const late = formatDeadlineDateTime("2026-11-01T06:30:42Z", "en-US", "America/New_York");
    expect(early).toContain("1:30:42");
    expect(early).toContain("EDT");
    expect(late).toContain("EST");
    expect(early).not.toBe(late);
    expect(formatDeadlineDateTime("bad")).toBe("Invalid deadline");
  });
  test("effective projection wins; explicit null is not replaced by direct deadline", () => {
    expect(effectiveDeadlineAt({ deadline: { at: at(100) }, deadlineAt: at(200) })).toBe(at(100));
    expect(effectiveDeadlineAt({ deadline: null, deadlineAt: at(200) })).toBeNull();
    expect(effectiveDeadlineAt({ deadlineAt: at(200) })).toBe(at(200));
    expect(effectiveDeadlineAt({ deadline: { at: "bad" } })).toBeNull();
    expect(effectiveDeadlineAt({})).toBeNull();
  });
});
