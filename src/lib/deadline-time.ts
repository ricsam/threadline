/** Effective deadlines are server-resolved; a null projection must not revive a direct date. */
export function effectiveDeadlineAt(issue: { deadline?: { at: string } | null; deadlineAt?: string | null }): string | null {
  const at = issue.deadline === undefined ? issue.deadlineAt : issue.deadline?.at;
  return at && Number.isFinite(Date.parse(at)) ? at : null;
}

/** Include seconds and a timezone so a relative label never hides the actual instant. */
export function formatDeadlineDateTime(at: string, locales?: Intl.LocalesArgument, timeZone?: string): string {
  const date = new Date(at);
  if (!Number.isFinite(date.getTime())) return "Invalid deadline";
  return new Intl.DateTimeFormat(locales, {
    year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", second: "2-digit",
    timeZoneName: "short", ...(timeZone ? { timeZone } : {}),
  }).format(date);
}

/** Elapsed duration, not calendar-day distance (a day is always 24 hours, including DST). */
export function formatDeadlineTime(at: string, now = Date.now(), mode: "left" | "relative" = "left"): string {
  const delta = Date.parse(at) - now;
  if (!Number.isFinite(delta)) return "Invalid deadline";
  if (delta === 0) return "Due now";
  const duration = Math.abs(delta);
  const unit = duration >= 86_400_000 ? "day" : duration >= 3_600_000 ? "hour" : "minute";
  const divisor = unit === "day" ? 86_400_000 : unit === "hour" ? 3_600_000 : 60_000;
  const count = Math.floor(duration / divisor);
  const label = count ? `${count} ${unit}${count === 1 ? "" : "s"}` : "less than a minute";
  if (delta < 0) return mode === "relative" ? `${label} ago` : `${label} overdue`;
  return mode === "relative" ? `in ${label}` : `${label} left`;
}
