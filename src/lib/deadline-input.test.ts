import { describe, expect, test } from "bun:test";
import { deadlineInputValue, parseDeadlineInput } from "./deadline-input";

describe("deadline date-time input", () => {
  test("round trips local date and seconds without imposing UTC", () => {
    const at = "2030-05-08T12:34:56.000Z";
    const local = deadlineInputValue(at);
    expect(parseDeadlineInput(local)).toBe(at);
    expect(local).toMatch(/^2030-05-08T\d{2}:\d{2}:56$/);
  });
  test("preserves precision on an unchanged value", () => {
    const at = "2030-05-08T12:34:56.789Z";
    expect(parseDeadlineInput(deadlineInputValue(at), at)).toBe(at);
    const minute = "2030-05-08T12:34:00.000Z";
    // Browsers normalize zero seconds away; this must not mark an unchanged edit dirty.
    expect(parseDeadlineInput(deadlineInputValue(minute).slice(0, 16), minute)).toBe(minute);
  });
  test("accepts minute precision but rejects missing timezone-local components and invalid dates", () => {
    expect(parseDeadlineInput("2030-05-08T12:34")).toBe(new Date("2030-05-08T12:34:00").toISOString());
    for (const invalid of ["", "2030-05-08", "2030-02-30T12:00", "2030-05-08T25:00", "0000-01-01T00:00", "2030-05-08T12:34Z"]) {
      expect(() => parseDeadlineInput(invalid)).toThrow();
    }
    expect(deadlineInputValue("bad")).toBe("");
  });
  test("rejects DST-skipped local times and preserves the second occurrence of repeated hours", () => {
    // A subprocess isolates TZ from concurrently running tests.
    const source = new URL("./deadline-input.ts", import.meta.url).pathname;
    const child = Bun.spawnSync([process.execPath, "-e", `
      import { deadlineInputValue, parseDeadlineInput } from ${JSON.stringify(source)};
      let rejected = false;
      try { parseDeadlineInput('2030-03-10T02:30'); } catch { rejected = true; }
      const later = '2030-11-03T06:30:00.000Z';
      console.log(JSON.stringify({rejected, repeated: parseDeadlineInput(deadlineInputValue(later), later)}));
    `], { env: { ...process.env, TZ: "America/New_York" } });
    expect(child.exitCode).toBe(0);
    expect(JSON.parse(new TextDecoder().decode(child.stdout))).toEqual({ rejected: true, repeated: "2030-11-03T06:30:00.000Z" });
  });
});
