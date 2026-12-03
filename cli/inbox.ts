import type { Issue } from "../shared/types";
import type { NotificationPage, NotificationUpdates, UserNotification } from "../shared/notifications";
import { STATISTICS_DAYS, STATISTICS_PERIODS, type WorkspaceStatistics } from "../shared/statistics";
import { CliError, clean } from "./core";
import type { Model } from "./model";
import { age, describe, grid, plural } from "./output";
import { issueGroups, type Format } from "./render";
import type { Spec } from "./views";

/** The personal inbox, the personal overview and workspace statistics. */
type Flags = Record<string, string[]>;
export const inboxSpecs: Record<string, Spec> = {
  "notification list": { values: ["limit", "before"], booleans: ["unread"], args: 0 },
  "notification read": { values: ["issue"], booleans: ["all"], args: [0, 100], usage: "notification read takes at most 100 notification IDs." },
  "notification wait": { values: ["after", "timeout"], args: 0 },
  "status": { args: 0 },
  "stats": { values: ["days", "period", "project"], args: 0 },
};
export const INBOX_HELP = `  notification list [--unread] [--limit N] [--before CURSOR]
  notification read (ID... | --issue ISSUE | --all)
  notification wait [--after SEQUENCE] [--timeout SECONDS]
  status
  stats [--days 7|30|90|365 | --period PERIOD] [--project PROJECT|none]`;
export const INBOX_HELP_NOTES = `Notifications are yours across workspaces; reading an issue never marks them read, so
use notification read (--issue marks one issue's notifications read, like opening it in
the browser). notification wait waits until a notification changes after SEQUENCE
(default: now), up to --timeout seconds (default 60). status shows your unread
notifications, open issues that mention you, your drafts, and open issues that are
overdue or due within 7 days. PERIOD is current- or last- week, month, quarter,
half-year or year, such as last-month. PROJECT is a project's slug, name or short slug
(see threadline project --help); none counts the issues without a project.`;

const usage = (message: string): never => { throw new CliError(message, 2); };
export function validateInboxFlags(command: string, args: string[], flags: Flags) {
  if (flags.limit && !/^(?:[1-9]|[1-4]\d|50)$/.test(flags.limit[0]!) && command === "notification list") usage("--limit must be an integer from 1 to 50.");
  if (flags.before && !flags.before[0]!.trim()) usage("--before cannot be empty.");
  if (command === "notification read") {
    const modes = [args.length > 0, !!flags.issue, !!flags.all].filter(Boolean).length;
    if (modes !== 1) usage("notification read takes notification IDs, --issue ISSUE or --all.");
    for (const id of args) if (!/^[1-9]\d{0,15}$/.test(id)) usage(`Expected a notification ID from notification list, not ${JSON.stringify(id)}.`);
  }
  if (flags.after && !/^(0|[1-9]\d{0,15})$/.test(flags.after[0]!)) usage("--after must be a notification sequence (latestSequence from --json).");
  if (flags.timeout && !/^\d{1,4}$/.test(flags.timeout[0]!) || flags.timeout && (Number(flags.timeout[0]) < 1 || Number(flags.timeout[0]) > 3600)) usage("--timeout must be 1 to 3600 seconds.");
  if (flags.days && flags.period) usage("Use only one of --days and --period.");
  if (flags.days && !(STATISTICS_DAYS as readonly number[]).includes(Number(flags.days[0]))) usage("--days must be 7, 30, 90 or 365.");
  if (flags.period && !STATISTICS_PERIODS.some((period) => period.value === flags.period![0])) usage(`--period must be one of ${STATISTICS_PERIODS.map((period) => period.value).join(", ")}.`);
}

export type InboxContext = { model: Model; args: string[]; flags: Flags; format: Format; out: (data: unknown, human: string) => void };
const DAY = 86_400_000;
const line = (notification: UserNotification) => `${clean(notification.title)}${notification.detail ? `: ${clean(notification.detail)}` : ""}`;
/** An issue as workspace!number, a project (edit access, ownership) as workspace/project. */
const about = (item: UserNotification) => item.issue ? `${item.issue.workspaceSlug}!${item.issue.number}` : `${item.project.workspaceSlug}/${item.project.slug}`;
function notificationTable(items: UserNotification[], format: Format, indent = "") {
  return grid(["ID", "STATUS", "UPDATED", "ABOUT", "NOTIFICATION"], items.map((item) => [item.id, item.readAt ? "read" : "unread", age(item.updatedAt),
    about(item), line(item)]), { noHeaders: format.noHeaders, indent });
}
const statusOf = (error: unknown) => (error as { status?: unknown } | null)?.status;
/** Ask for project notifications too; servers older than 0.51.0 don't know them and refuse the parameter. */
async function notifications<T>(model: Model, path: string, query: Record<string, string> = {}, options?: { fresh: true; timeout: number }) {
  const request = (params: Record<string, string>) => {
    const search = new URLSearchParams(params).toString();
    return model.api.request<T>(`${path}${search ? `?${search}` : ""}`, "GET", undefined, false, options ?? {});
  };
  try { return await request({ ...query, include: "projects" }); }
  catch (error) { if (statusOf(error) === 400) return request(query); throw error; }
}
const deadlineOf = (issue: Issue) => issue.deadline === undefined ? issue.deadlineAt ?? null : issue.deadline?.at ?? null;

export async function runInboxCommand(command: string, context: InboxContext) {
  const { model, args, flags, out, format } = context;
  const { api } = model;
  const one = (key: string) => flags[key]?.[0];
  switch (command) {
    case "notification list": {
      const page = await notifications<NotificationPage>(model, "/api/notifications", { filter: flags.unread ? "unread" : "all", limit: one("limit") ?? "20", ...(flags.before ? { before: one("before")! } : {}) });
      out(page, [`${plural(page.unreadCount, "unread notification")}`, page.notifications.length ? notificationTable(page.notifications, format) : flags.unread ? "No unread notifications." : "No notifications.",
        page.nextBefore ? `More: --before ${page.nextBefore}` : undefined].filter((item) => item !== undefined).join("\n"));
      return;
    }
    case "notification read": {
      const body = flags.all ? { all: true } : flags.issue ? { issueId: (await model.issue(one("issue")!)).issue.id } : { ids: [...new Set(args)] };
      const result = await api.request<{ updated: number; unreadCount: number; latestSequence: number }>("/api/notifications/read?include=projects", "POST", body);
      out(result, `Marked ${plural(result.updated, "notification")} read; ${result.unreadCount} unread.`);
      return;
    }
    case "notification wait": {
      const timeout = Number(one("timeout") ?? 60) * 1000, deadline = Date.now() + timeout;
      let after = flags.after ? Number(one("after")) : (await notifications<NotificationPage>(model, "/api/notifications", { limit: "1" })).latestSequence;
      const changed: UserNotification[] = [];
      let unreadCount = 0, latestSequence = after;
      for (;;) {
        const wait = Math.max(0, Math.min(25, Math.ceil((deadline - Date.now()) / 1000)));
        const update = await notifications<NotificationUpdates>(model, "/api/notifications/updates", { after: String(after), wait: String(wait) }, { fresh: true, timeout: (wait + 15) * 1000 });
        changed.push(...update.notifications);
        ({ unreadCount, latestSequence } = update);
        after = latestSequence;
        if (changed.length && !update.hasMore || Date.now() >= deadline) break;
      }
      out({ changed: changed.length > 0, notifications: changed, unreadCount, latestSequence },
        changed.length ? [`${plural(changed.length, "notification")} changed; ${unreadCount} unread.`, notificationTable(changed, format)].join("\n")
          : `No notification changed within ${plural(Math.round(timeout / 1000), "second")}; ${unreadCount} unread.`);
      return;
    }
    case "status": {
      const [identity, page, index] = await Promise.all([model.me(), notifications<NotificationPage>(model, "/api/notifications", { filter: "unread", limit: "5" }), model.index()]);
      const me = identity.user.id, now = Date.now();
      const open = index.issues.filter((issue) => issue.state === "open");
      const mentioned = open.filter((issue) => issue.taggedUserIds.includes(me)).sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
      const drafts = index.issues.filter((issue) => issue.state === "draft" && issue.authorId === me).sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
      const timed = open.filter((issue) => deadlineOf(issue)).sort((a, b) => Date.parse(deadlineOf(a)!) - Date.parse(deadlineOf(b)!));
      const overdue = timed.filter((issue) => Date.parse(deadlineOf(issue)!) < now);
      const dueSoon = timed.filter((issue) => Date.parse(deadlineOf(issue)!) >= now && Date.parse(deadlineOf(issue)!) <= now + 7 * DAY);
      const LIMIT = 10;
      // Building objects costs no request per issue, so every listed issue gets one.
      const unique = new Map([...mentioned, ...drafts, ...overdue, ...dueSoon].map((issue) => [issue.id, issue]));
      const objects = new Map((await model.objects([...unique.values()])).map((issue) => [issue.id, issue]));
      const all = (list: Issue[]) => list.map((issue) => objects.get(issue.id)!);
      const lists = [mentioned, drafts, overdue, dueSoon];
      // The sections' tables share column widths.
      const blocks = issueGroups(lists.map((list) => all(list.slice(0, LIMIT))), format, { indent: "  " });
      const section = (title: string, list: Issue[], more: string) => ["", `${title} (${list.length})`,
        list.length ? blocks[lists.indexOf(list)] : "  None.",
        list.length > LIMIT ? `  … and ${list.length - LIMIT} more: ${more}` : undefined];
      out({ user: identity.user, workspace: model.workspace,
        notifications: { unreadCount: page.unreadCount, latestSequence: page.latestSequence, unread: page.notifications },
        mentioned: all(mentioned), drafts: all(drafts), overdue: all(overdue), dueSoon: all(dueSoon) }, [
        `${clean(identity.user.name)} (${clean(identity.user.email)}) in workspace ${model.workspace}`,
        "", `Unread notifications (${page.unreadCount})`,
        page.notifications.length ? notificationTable(page.notifications, { ...format, noHeaders: true }, "  ") : "  None.",
        page.unreadCount > page.notifications.length ? `  … and ${page.unreadCount - page.notifications.length} more: threadline notification list --unread` : undefined,
        ...section("Open issues that mention you", mentioned, "threadline issue list --mentions me --sort updated"),
        ...section("Your drafts", drafts, "threadline issue list --state draft --creator me"),
        ...section("Overdue", overdue, "threadline issue list --sort deadline"),
        ...section("Due within 7 days", dueSoon, "threadline issue list --sort deadline"),
      ].filter((item) => item !== undefined).join("\n"));
      return;
    }
    case "stats": {
      const query = new URLSearchParams(flags.period ? { period: one("period")! } : { days: one("days") ?? "30" });
      const project = flags.project && one("project") !== "none" ? await model.project(one("project")!) : undefined;
      if (flags.project) query.set("projectId", project?.id ?? "none");
      const data = await api.request<WorkspaceStatistics>(`/api/statistics?${query}`);
      const ranks = (items: { name: string; count: number }[], prefix = "") => items.length ? items.slice(0, 5).map((item) => `${prefix}${clean(item.name)} ${item.count}`).join(", ") : "none";
      const { summary } = data;
      out(data, [`Statistics for ${model.workspace}${flags.project ? ` (${project?.slug ?? "issues without a project"})` : ""}: ${data.startDate} to ${data.endDate} (${plural(data.days, "day")})`,
        describe([
          ["Created", String(summary.created)], ["Closed", String(summary.closed)], ["Reopened", String(summary.reopened)],
          ["Open now", String(summary.openNow)], ["Closed now", String(summary.closedNow)],
          ["Contributors", String(summary.contributors)], ["Active days", String(summary.activeDays)],
          ["You", `created ${data.personal.created}, closed ${data.personal.closed}, mentioned ${data.personal.tagged}`],
          ["Top creators", ranks(data.leaderboards.creators)], ["Top closers", ranks(data.leaderboards.closers)],
          ["Most mentioned", ranks(data.leaderboards.tagged, "@")], ["Top tags", ranks(data.leaderboards.tags, "#")],
          ["Projects", data.leaderboards.projects.length ? data.leaderboards.projects.slice(0, 5).map((project) => `${clean(project.name)} ${project.count} (${project.openCount} open)`).join(", ") : "none"],
        ]),
        data.historyNotice ? `\n${clean(data.historyNotice)}` : undefined].filter((item) => item !== undefined).join("\n"));
      return;
    }
  }
}
