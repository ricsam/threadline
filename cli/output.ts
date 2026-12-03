import { clean } from "./core";

/** Text output helpers: kubectl-style rows that stay on one line, and describe-style
 * labelled fields. Times are shown in the local timezone (TZ), relative to now. */

/** Columns available for a row: the terminal's width, COLUMNS, or unlimited when piped. */
export function terminalWidth(): number {
  if (process.stdout.isTTY && process.stdout.columns > 0) return process.stdout.columns;
  const columns = Number(process.env.COLUMNS);
  return Number.isSafeInteger(columns) && columns > 0 ? columns : Infinity;
}

const length = (text: string) => [...text].length;
/** Shorten to `max` characters with an ellipsis. */
export function truncate(text: string, max: number): string {
  const chars = [...text];
  return chars.length <= max ? text : max <= 1 ? "…".slice(0, max) : `${chars.slice(0, max - 1).join("")}…`;
}
const pad = (text: string, width: number) => text + " ".repeat(Math.max(0, width - length(text)));

export interface GridOptions {
  noHeaders?: boolean;
  /** Index of the column shortened to the terminal width (default: the last). */
  flex?: number;
  width?: number;
  /** Prefix for every line, such as an indent. */
  indent?: string;
}
/** Aligned rows separated by two spaces. One column (normally the title, last) is cut
 * so that every row fits the terminal; piped output is never cut. */
export function grid(headers: string[], rows: unknown[][], options: GridOptions = {}): string {
  return rows.length ? groups(headers, [rows], options)[0]! : options.noHeaders ? "" : (options.indent ?? "") + headers.join("  ");
}
/** Several tables with shared column widths, such as one per board lane; each keeps its
 * own header row (like kubectl get with several kinds). */
export function groups(headers: string[], sets: unknown[][][], options: GridOptions = {}): string[] {
  const indent = options.indent ?? "";
  const cleaned = sets.map((rows) => rows.map((row) => row.map((cell) => clean(cell))));
  const all = [...(options.noHeaders ? [] : [headers]), ...cleaned.flat()];
  const flex = options.flex ?? headers.length - 1;
  const widths = headers.map((_, column) => Math.max(0, ...all.map((row) => length(String(row[column] ?? "")))));
  const width = (options.width ?? terminalWidth()) - length(indent);
  if (Number.isFinite(width)) {
    const fixed = widths.reduce((sum, value, column) => column === flex ? sum : sum + value, 0) + 2 * (headers.length - 1);
    // Never cut the title below a readable width; such rows wrap instead.
    widths[flex] = Math.min(widths[flex]!, Math.max(12, width - fixed));
  }
  const line = (row: unknown[]) => indent + headers.map((_, column) => {
    const cell = String(row[column] ?? "");
    const text = column === flex ? truncate(cell, widths[column]!) : cell;
    return column === headers.length - 1 ? text : pad(text, widths[column]!);
  }).join("  ").trimEnd();
  return cleaned.map((rows) => rows.length ? [...(options.noHeaders ? [] : [headers]), ...rows].map(line).join("\n") : "");
}

export type Field = [label: string, value: string | string[] | undefined | null | false];
/** `Label:  value` lines like kubectl describe; list values continue under the first. */
export function describe(fields: Field[]): string {
  const shown = fields.filter((field): field is [string, string | string[]] => field[1] !== undefined && field[1] !== null && field[1] !== false);
  const labelWidth = Math.max(0, ...shown.map(([label]) => length(label) + 1)) + 2;
  return shown.flatMap(([label, value]) => {
    const lines = (Array.isArray(value) ? value : [value]).flatMap((line) => line.split("\n")).map(clean);
    return (lines.length ? lines : [""]).map((line, index) => (index ? " ".repeat(labelWidth) : pad(`${label}:`, labelWidth)) + line);
  }).map((line) => line.trimEnd()).join("\n");
}
/** Indent every line of a block. */
export const indent = (text: string, prefix = "  ") => text.split("\n").map((line) => line ? prefix + line : line).join("\n");

// Times ---------------------------------------------------------------------------
const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
const valid = (at: string | null | undefined): at is string => !!at && Number.isFinite(Date.parse(at));
function parts(at: string, zone = false) {
  const values = Object.fromEntries(new Intl.DateTimeFormat(undefined, {
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23", ...(zone ? { timeZoneName: "short" } : {}),
  }).formatToParts(new Date(at)).map((part) => [part.type, part.value]));
  return values as Record<string, string>;
}
/** 2026-12-01 */
export function formatDate(at: string | null | undefined): string {
  if (!valid(at)) return "";
  const p = parts(at);
  return `${p.year}-${p.month}-${p.day}`;
}
/** 2026-12-01 17:00, or with its timezone: 2026-12-01 17:00 CET */
export function formatTime(at: string | null | undefined, zone = false): string {
  if (!valid(at)) return "";
  const p = parts(at, zone);
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}${zone && p.timeZoneName ? ` ${p.timeZoneName}` : ""}`;
}
function span(milliseconds: number): string {
  const unit = milliseconds >= DAY ? "day" : milliseconds >= HOUR ? "hour" : "minute";
  const count = Math.floor(milliseconds / (unit === "day" ? DAY : unit === "hour" ? HOUR : MINUTE));
  return count ? `${count} ${unit}${count === 1 ? "" : "s"}` : "less than a minute";
}
/** in 20 days, 3 hours ago */
export function relative(at: string | null | undefined, now = Date.now()): string {
  if (!valid(at)) return "";
  const delta = Date.parse(at) - now;
  return delta >= 0 ? `in ${span(delta)}` : `${span(-delta)} ago`;
}
/** Compact age for columns: now, 5m, 3h, 2d, 1y. */
export function age(at: string | null | undefined, now = Date.now()): string {
  if (!valid(at)) return "";
  return compact(Math.abs(now - Date.parse(at)));
}
function compact(milliseconds: number): string {
  if (milliseconds < MINUTE) return "now";
  if (milliseconds < HOUR) return `${Math.floor(milliseconds / MINUTE)}m`;
  if (milliseconds < DAY) return `${Math.floor(milliseconds / HOUR)}h`;
  if (milliseconds < 365 * DAY) return `${Math.floor(milliseconds / DAY)}d`;
  return `${Math.floor(milliseconds / (365 * DAY))}y`;
}
/** Deadline column: 20d left, 2h overdue. */
export function timeLeft(at: string | null | undefined, now = Date.now()): string {
  if (!valid(at)) return "";
  const delta = Date.parse(at) - now;
  return delta >= 0 ? `${compact(delta)} left` : `${compact(-delta)} overdue`;
}
/** Deadline in prose: 2026-12-01 17:00 CET (in 20 days) / (2 days overdue). */
export function deadlineText(at: string, now = Date.now()): string {
  const delta = Date.parse(at) - now;
  return `${formatTime(at, true)} (${delta >= 0 ? `in ${span(delta)}` : `${span(-delta)} overdue`})`;
}
export const plural = (count: number, word: string, many = `${word}s`) => `${count} ${count === 1 ? word : many}`;
