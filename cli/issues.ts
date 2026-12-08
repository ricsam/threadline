import { readFile } from "node:fs/promises";
import { basename } from "node:path";
import type { BoardSettings, Comment, DeletedIssue, Issue, Project, User } from "../shared/types";
import { isLabel } from "../shared/hashtag-matches";
import { laneDefinitions } from "../shared/saved-board-edits";
import {
  ANNOTATION_KINDS, ANNOTATION_KIND_FIELDS, annotationNameProblem, annotationValueText, parseAnnotationInput,
  type AnnotationKind, type IssueAnnotation,
} from "../shared/annotations";
import { CliError, clean, issueTarget, workspaceSlug } from "./core";
import { type IssueObject, type Model, projectLane } from "./model";
import { age, grid, plural, truncate } from "./output";
import { headline, historyDetails, issueLabel, issueOverview, issueTable, type Format } from "./render";
import type { Spec } from "./views";

/** Issue and comment commands: every issue action of the browser, with its permission
 * checks (the server's) and stale-write guards, and issue objects in every result. */
type Flags = Record<string, string[]>;
const MAX = 100;
const range = (min: number, max: number, usage: string): Pick<Spec, "args" | "usage"> => ({ args: [min, max], usage });
export const issueSpecs: Record<string, Spec> = {
  "issue list": { values: ["project", "state", "label", "search", "search-in", "lane", "creator", "mentions", "updated-since", "sort", "limit", "offset"], args: 0 },
  "issue view": { args: 1 },
  "issue create": { values: ["project", "title", "body", "body-file", "state", "lane", "deadline"], args: 0 },
  "issue edit": { values: ["project", "title", "body", "body-file", "deadline", "expected-updated-at"], booleans: ["no-project"], args: 1 },
  "issue comment": { values: ["body", "body-file"], args: 1 },
  "issue close": { values: ["reason", "duplicate-of", "comment", "comment-file"], ...range(1, MAX, "issue close expects 1-100 issues.") },
  "issue reopen": range(1, MAX, "issue reopen expects 1-100 issues."),
  "issue publish": { values: ["expected-updated-at"], args: 1 },
  "issue delete": { booleans: ["yes"], values: ["expected-updated-at"], ...range(1, MAX, "issue delete expects 1-100 issues.") },
  "issue move": { values: ["lane", "before"], booleans: ["top", "remove"], ...range(1, MAX, "issue move expects 1-100 issues.") },
  "issue tag": range(2, MAX + 30, "issue tag expects issues followed by tags: issue tag ISSUE... TAG..."),
  "issue mention": { values: ["user", "prefix"], repeat: ["user"], ...range(1, MAX, "issue mention expects 1-100 issues.") },
  "issue vote": { values: ["count"], booleans: ["down"], ...range(1, MAX, "issue vote expects 1-100 issues.") },
  "issue depend": { values: ["on"], repeat: ["on"], ...range(1, MAX, "issue depend expects 1-100 issues.") },
  "issue undepend": { values: ["on"], repeat: ["on"], ...range(1, MAX, "issue undepend expects 1-100 issues.") },
  "issue history": { values: ["limit", "before"], args: 1 },
  "issue deps": { args: 1 },
  "issue backlinks": { args: 1 },
  "issue attach": { values: ["body", "body-file"], booleans: ["comment"], ...range(2, 21, "issue attach expects an issue and 1-20 files.") },
  "issue annotations": { values: ["source"], args: 1 },
  "issue annotate": { values: ["kind", "label", "status", "tone", "url", "description", "value", "value-file"],
    ...range(3, 3, "issue annotate expects an issue, a source and a key: issue annotate ISSUE SOURCE KEY --kind KIND ...") },
  "issue unannotate": range(2, 3, "issue unannotate expects an issue, a source and optionally a key: issue unannotate ISSUE SOURCE [KEY]"),
  "comment edit": { values: ["body", "body-file", "expected-updated-at"], args: 1 },
  "comment delete": { values: ["expected-updated-at"], booleans: ["yes"], args: 1 },
};
export const ISSUE_HELP = `  issue list [--project PROJECT] [--state open|closed|draft|all] [--label TAG]...
             [--lane LANE|none] [--creator USER] [--mentions USER] [--updated-since TIME]
             [--search TEXT [--search-in title|body|comments|all]]
             [--sort number|updated|created|rank|deadline] [--limit N] [--offset N]
  issue view ISSUE
  issue create [--project PROJECT [--lane LANE]] [--title TITLE] [--body TEXT | --body-file PATH|-]
               [--state open|draft] [--deadline TIME]
  issue edit ISSUE [--title TITLE] [--body TEXT | --body-file PATH|-]
             [--project PROJECT | --no-project] [--deadline TIME|none] [--expected-updated-at TIME]
  issue comment ISSUE (--body TEXT | --body-file PATH|-)
  issue close ISSUE... [--reason completed|not-planned|duplicate] [--duplicate-of ISSUE]
             [--comment TEXT | --comment-file PATH|-]
  issue reopen ISSUE...
  issue publish ISSUE [--expected-updated-at TIME]
  issue delete ISSUE... --yes [--expected-updated-at TIME]
  issue move ISSUE... (--lane LANE [--before ISSUE | --top] | --remove)
  issue tag ISSUE... TAG...
  issue mention ISSUE... --user USER... [--prefix TEXT]
  issue vote ISSUE... [--down] [--count N]
  issue depend ISSUE... --on ISSUE...
  issue undepend ISSUE... --on ISSUE...
  issue history ISSUE [--limit N] [--before ENTRY]
  issue deps ISSUE
  issue backlinks ISSUE
  issue attach ISSUE FILE... [--comment [--body TEXT | --body-file PATH|-]]
  issue annotations ISSUE [--source SOURCE]
  issue annotate ISSUE SOURCE KEY --kind badge|link|button|metadata [--label TEXT]
                 [--status TEXT] [--tone TONE] [--url URL] [--description TEXT]
                 [--value JSON | --value-file PATH|-]
  issue unannotate ISSUE SOURCE [KEY]
  comment edit COMMENT (--body TEXT | --body-file PATH|-) [--expected-updated-at TIME]
  comment delete COMMENT --yes [--expected-updated-at TIME]`;
export const ISSUE_HELP_NOTES = `ISSUE is an issue's number, as in !12: 12, '!12' or a same-origin issue URL, never the
internal id from --json output. PROJECT is a project's slug, name or short slug (see
threadline project --help). LANE is a project-board lane's stable value or exact name.
USER is a user ID, email, exact name or me. TIME is ISO 8601: with a zone
(2026-12-01T17:00:00+01:00) or in your timezone (2026-12-01T17:00); none clears a
deadline. COMMENT is a comment ID from issue view. Several issues are changed with one
atomic request where the server has one (tag, mention, move per project, depend,
delete); close, reopen and vote write each issue and report any that failed.
--expected-updated-at makes a write fail if the issue (or comment) changed since that
updatedAt; without it the CLI uses the version it just read.
Annotations are the badges, links, buttons and metadata that tools attach to an issue:
SOURCE names the tool (ci, deploy-bot) and KEY the annotation within it, in lowercase
letters and digits with single . _ or - between them; annotating the same SOURCE and KEY
again replaces it. A badge takes --label and optionally --status, --tone, --url and
--description; a link --label and --url (--description); a button --label and --url
(--tone, --description); metadata --value JSON or --value-file (--label, --description).
TONE is neutral, info, success, warning or danger. Annotations do not edit the issue.`;

const COMMENT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2})$/i;
const LOCAL = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})(?::(\d{2}))?$/;
const usage = (message: string): never => { throw new CliError(message, 2); };
const looksLikeTarget = (value: string) => /^!?[1-9]\d*$/.test(value) || /^https?:/i.test(value);

/** A deadline as an instant: ISO 8601 with a zone, or a local date and time. */
export function parseDeadline(raw: string): string | null {
  const value = raw.trim();
  if (value === "none") return null;
  if (ISO.test(value)) {
    const time = Date.parse(value.replace(/^(\S+) /, "$1T"));
    if (Number.isFinite(time)) return new Date(time).toISOString();
  }
  const local = LOCAL.exec(value);
  if (local) {
    const text = `${local[1]}T${local[2]}:${local[3] ?? "00"}`;
    const date = new Date(text);
    const back = Number.isFinite(date.getTime()) ? `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}T${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}:${String(date.getSeconds()).padStart(2, "0")}` : "";
    if (back === text) return date.toISOString();
    return usage(`--deadline ${value} does not exist in your timezone (a daylight saving gap?); choose another time.`);
  }
  return usage("--deadline must be ISO 8601 such as 2026-12-01T17:00 (your timezone) or 2026-12-01T17:00:00+01:00, or none.");
}
const reasons: Record<string, "completed" | "not_planned" | "duplicate"> = { completed: "completed", "not-planned": "not_planned", not_planned: "not_planned", duplicate: "duplicate" };
/** Positional issue targets of a command; tags and files are not targets. */
export function issueArgs(command: string, args: string[]): string[] {
  if (command === "issue tag") return args.filter(looksLikeTarget);
  if (command === "issue attach" || command === "issue annotate" || command === "issue unannotate"
    || command.startsWith("issue ") && Object.hasOwn(issueSpecs, command) && issueSpecs[command]!.args === 1) return args.slice(0, 1);
  if (command.startsWith("comment ")) return [];
  return args;
}
/** Issue URLs name their workspace; all of them must agree with each other and any selection. */
export function issueWorkspace(command: string, args: string[], flags: Flags, host: string, selected?: string): string {
  let workspace = selected === undefined ? undefined : workspaceSlug(selected);
  const values = [...issueArgs(command, args), ...(flags.before ?? []), ...(flags.on ?? []), ...(flags["duplicate-of"] ?? [])];
  for (const raw of values) {
    const target = issueTarget(raw, host, workspace);
    if (/^https?:/i.test(raw)) workspace = target.workspace;
  }
  return workspace ?? "default";
}

/** Usage checks before any request. */
export function validateIssueFlags(command: string, args: string[], flags: Flags) {
  const one = (key: string) => flags[key]?.[0];
  for (const key of ["lane", "before", "user", "on", "duplicate-of", "creator", "mentions", "search-in", "sort", "comment-file", "prefix"])
    if (flags[key]?.some((value) => !value.trim())) usage(`--${key} cannot be empty.`);
  for (const key of ["expected-updated-at", "updated-since"]) if (flags[key] && !ISO.test(one(key)!)) usage(`--${key} must be an ISO 8601 time with a zone, such as an updatedAt from --json.`);
  if (flags.deadline) parseDeadline(one("deadline")!);
  if (flags.offset && !/^(0|[1-9]\d{0,6})$/.test(one("offset")!)) usage("--offset must be an integer from 0 to 9999999.");
  if (command === "issue list") {
    if (flags["search-in"] && !["title", "body", "comments", "all"].includes(one("search-in")!)) usage("--search-in must be title, body, comments or all.");
    if (flags["search-in"] && !flags.search) usage("--search-in requires --search.");
    if (flags.sort && !["number", "updated", "created", "rank", "deadline"].includes(one("sort")!)) usage("--sort must be number, updated, created, rank or deadline.");
  }
  if (command === "issue create") {
    if (flags.lane && !flags.project) usage("--lane needs --project: a lane belongs to a project board.");
    if (flags.lane && one("state") === "draft") usage("Drafts cannot be placed on a board; publish the issue first.");
  }
  if (command === "issue edit") {
    if (flags.project && flags["no-project"]) usage("Use only one of --project and --no-project.");
    if (!["body", "body-file", "title", "project", "no-project", "deadline"].some((key) => flags[key])) usage("No edit fields supplied.");
  }
  if (command === "issue close") {
    const reason = one("reason");
    if (reason && !Object.hasOwn(reasons, reason)) usage("--reason must be completed, not-planned or duplicate.");
    if (reason === "duplicate" && !flags["duplicate-of"]) usage("--reason duplicate requires --duplicate-of ISSUE.");
    if (flags["duplicate-of"] && reason && reason !== "duplicate") usage("--duplicate-of requires --reason duplicate.");
    if (flags.comment && flags["comment-file"]) usage("Use only one of --comment and --comment-file.");
    if (flags.comment && !one("comment")!.trim()) usage("--comment cannot be empty.");
  }
  if (command === "issue delete" && !flags.yes) usage("issue delete permanently deletes issues with their comments and history and cannot be undone. Pass --yes to confirm.");
  if (command === "issue delete" && flags["expected-updated-at"] && args.length > 1) usage("--expected-updated-at applies to one issue.");
  if (command === "issue move") {
    const modes = [flags.lane, flags.remove].filter(Boolean).length;
    if (modes !== 1) usage("issue move requires exactly one of --lane LANE and --remove.");
    if (flags.before && flags.top) usage("Use only one of --before and --top.");
    if ((flags.before || flags.top) && flags.remove) usage("--before and --top need --lane.");
  }
  if (command === "issue tag") {
    const targets = args.filter(looksLikeTarget), tags = args.filter((value) => !looksLikeTarget(value));
    if (!targets.length || !tags.length) usage("issue tag expects issues followed by tags: issue tag ISSUE... TAG...");
    if (targets.length > MAX) usage(`Tag at most ${MAX} issues at once.`);
    if (tags.length > 30) usage("Add at most 30 tags at once.");
    for (const tag of tags) if (tag.replace(/^#/, "").length > 50 || !isLabel(tag.replace(/^#/, ""))) usage(`Invalid tag ${JSON.stringify(tag)}: tags start with a lowercase letter and use lowercase letters, digits and single dashes (at most 50 characters).`);
  }
  if (command === "issue mention" && !flags.user) usage("issue mention requires --user USER.");
  if (command === "issue mention" && flags.prefix && /[\r\n]/.test(one("prefix")!)) usage("--prefix must be one line.");
  if (command === "issue vote" && flags.count && !/^(?:[1-9]\d?|100)$/.test(one("count")!)) usage("--count must be an integer from 1 to 100.");
  if ((command === "issue depend" || command === "issue undepend") && !flags.on) usage(`${command} requires --on ISSUE.`);
  if (command === "issue history" && flags.limit && Number(one("limit")) > 100) usage("--limit must be at most 100 for history.");
  if (command === "issue history" && flags.before && !/^[1-9]\d{0,15}$/.test(one("before")!)) usage("--before takes a history entry ID from --json (nextBefore).");
  if (command === "issue attach" && (flags.body || flags["body-file"]) && !flags.comment) usage("--body and --body-file need --comment: the text goes before the attachments in a new comment.");
  if (command === "issue annotations" && flags.source) annotationName("source", one("source")!);
  if (command === "issue unannotate") { annotationName("source", args[1]!); if (args[2] !== undefined) annotationName("key", args[2]); }
  if (command === "issue annotate") validateAnnotate(args, flags);
  if (command.startsWith("comment ")) {
    if (!COMMENT_ID.test(args[0]!)) usage("Expected a comment ID (a UUID shown by issue view).");
    if (command === "comment edit" && !flags.body && !flags["body-file"]) usage("comment edit requires --body or --body-file.");
    if (command === "comment delete" && !flags.yes) usage("comment delete permanently deletes the comment. Pass --yes to confirm.");
  }
  for (const target of issueArgs(command, args)) if (!looksLikeTarget(target)) usage(`Expected an issue number, !NUMBER or issue URL, not ${JSON.stringify(target)}.`);
}

// Annotations -----------------------------------------------------------------------
const ANNOTATION_OPTIONS = ["label", "status", "tone", "url", "description"] as const;
function annotationName(field: "source" | "key", value: string): string {
  const problem = annotationNameProblem(field, value);
  return problem ? usage(`${problem}.`) : value;
}
/** The request body of issue annotate: the kind and the options given for it. */
function annotationInput(flags: Flags, value?: unknown): Record<string, unknown> {
  const body: Record<string, unknown> = { kind: flags.kind![0] };
  for (const option of ANNOTATION_OPTIONS) if (flags[option]) body[option] = flags[option]![0];
  if (value !== undefined) body.value = value;
  return body;
}
function jsonOption(text: string, option: string): unknown {
  try { return JSON.parse(text); } catch {
    return usage(`${option} must be JSON, such as '"v1.2"' for a string, 42, true, null or '{"os": "linux"}'.`);
  }
}
/** issue annotate's usage checks, before any request: the kind's options only, each valid
 * as the server checks it (shared/annotations.ts). A --value-file is read and checked later. */
function validateAnnotate(args: string[], flags: Flags) {
  annotationName("source", args[1]!);
  const key = annotationName("key", args[2]!);
  const kind = flags.kind?.[0];
  if (!kind) return usage("issue annotate requires --kind badge, link, button or metadata.");
  if (!(ANNOTATION_KINDS as readonly string[]).includes(kind)) return usage("--kind must be badge, link, button or metadata.");
  const fields = ANNOTATION_KIND_FIELDS[kind as AnnotationKind];
  const option = (field: string) => field === "value" ? "--value or --value-file" : `--${field}`;
  const takes = [...fields.required, ...fields.optional].map(option);
  const noun = kind === "metadata" ? "Metadata" : `A ${kind}`;
  for (const given of [...ANNOTATION_OPTIONS, "value", "value-file"]) {
    const field = given === "value-file" ? "value" : given;
    if (flags[given] && !fields.required.includes(field) && !fields.optional.includes(field))
      usage(`${noun} takes ${takes.slice(0, -1).join(", ")} and ${takes.at(-1)}, not --${given}.`);
  }
  for (const field of fields.required)
    if (!flags[field] && !(field === "value" && flags["value-file"])) usage(`${noun} needs ${option(field)}.`);
  if (flags.value && flags["value-file"]) usage("Use only one of --value and --value-file.");
  if ((flags.label?.length ?? 0) > 1) usage("Pass --label once.");
  const value = flags.value ? jsonOption(flags.value[0]!, "--value") : kind === "metadata" ? null : undefined;
  const parsed = parseAnnotationInput(annotationInput(flags, value), key);
  if ("error" in parsed) usage(`${parsed.error}.`);
}
/** One annotation in a sentence: badge ci/build: CI · Passing. */
function annotationSummary(annotation: IssueAnnotation): string {
  const text = annotation.kind === "badge" ? `${annotation.label}${annotation.status ? ` · ${annotation.status}` : ""}`
    : annotation.kind === "metadata" ? `${annotation.label} = ${truncate(annotationValueText(annotation.value), 60)}`
    : `${annotation.label} (${annotation.url})`;
  return clean(`${annotation.kind} ${annotation.source}/${annotation.key}: ${text}`);
}
function annotationTable(annotations: IssueAnnotation[], format: Format): string {
  const headers = format.wide ? ["SOURCE", "KEY", "KIND", "LABEL", "STATUS/VALUE", "TONE", "UPDATED", "DESCRIPTION", "URL"] : ["SOURCE", "KEY", "KIND", "LABEL", "STATUS/VALUE", "URL"];
  return grid(headers, annotations.map((annotation) => {
    const detail = annotation.kind === "metadata" ? truncate(annotationValueText(annotation.value), 60) : annotation.status ?? "-";
    const cells = [annotation.source, annotation.key, annotation.kind, annotation.label, detail];
    return format.wide
      ? [...cells, annotation.tone, age(annotation.updatedAt), annotation.description ? truncate(annotation.description.replace(/\s+/g, " "), 60) : "-", annotation.url ?? "-"]
      : [...cells, annotation.url ?? "-"];
  }), { noHeaders: format.noHeaders });
}

export type IssueContext = {
  model: Model; args: string[]; flags: Flags; format: Format; json: boolean;
  out: (data: unknown, human: string) => void; readInput: (path: string) => Promise<string>;
};
const enc = encodeURIComponent;
const statusOf = (error: unknown) => (error as { status?: unknown } | null)?.status;
const failure = (error: unknown) => error instanceof CliError ? error : new CliError("Request failed.");
const issueList = (issues: { number: number }[]) => issues.map(issueLabel).join(", ");

/** Several writes that are not atomic report the successes, then fail with the rest. */
function partial(done: number, total: number, verb: string, failures: string[]): never {
  throw new CliError(`${verb} ${done} of ${total} issues. Failed: ${failures.join("; ")}`, 1);
}

export async function runIssueCommand(command: string, context: IssueContext) {
  const { model, args, flags, out } = context;
  const { api } = model;
  const one = (key: string) => flags[key]?.[0];
  const text = async (inline: string, file: string) => flags[inline] ? flags[inline]![0]! : flags[file] ? context.readInput(flags[file]![0]!) : undefined;
  /** The complete object of a written issue. The write already succeeded, so a failed
   * read of its details prints the plain issue instead of failing the command. */
  async function receipt(issue: Issue): Promise<IssueObject> {
    try { return await model.object(issue); }
    catch {
      console.error("threadline: warning: the change was saved, but its details could not be read.");
      return { ...issue, url: model.issueUrl(issue), author: { id: issue.authorId, name: null }, closedBy: null, taggedUsers: [], project: null, boardLane: null,
        duplicateOf: null, dependencies: [], dependents: [], commentCount: issue.commentCount ?? null, canEdit: issue.access === "full" };
    }
  }
  async function receipts(issues: Issue[]): Promise<IssueObject[]> {
    try { return await model.objects(issues); }
    catch { return Promise.all(issues.map(receipt)); }
  }
  const rows = (issues: IssueObject[]) => issueTable(issues, context.format);

  switch (command) {
    case "issue list": return list(context);
    case "issue view": {
      const view = await model.view(await model.issue(args[0]!));
      out(view, issueOverview(view));
      return;
    }
    case "issue create": {
      const deadline = flags.deadline ? parseDeadline(one("deadline")!) : undefined;
      const body = await text("body", "body-file");
      checkBody(body, flags.title?.[0]);
      let lane: string | undefined;
      // A name or short slug names the project; the request needs its slug.
      const project = flags.project ? await model.project(one("project")!) : undefined;
      if (flags.lane) lane = projectLane(await model.board(project!), one("lane")!, project!).value;
      const path = project ? `/api/projects/${enc(project.slug)}/issues` : "/api/issues";
      // The compatibility title is optional, but the API always requires body.
      const created = await api.request<{ issue: Issue; board?: BoardSettings }>(path, "POST", {
        body: body ?? "", ...(flags.title ? { title: one("title") } : {}), ...(flags.state ? { state: one("state") } : {}), ...(lane ? { lane } : {}),
      });
      let issue = created.issue, failed: CliError | undefined;
      if (deadline !== undefined) {
        try { issue = await api.request<Issue>(`/api/issues/${enc(issue.id)}/deadline`, "PATCH", { deadlineAt: deadline, expectedUpdatedAt: issue.updatedAt }); }
        catch (error) { failed = failure(error); }
      }
      const object = await receipt(issue);
      out({ ...created, issue: object }, `Created ${headline(object)}\n${object.url}`);
      // Never invite a retry that would create a duplicate.
      if (failed) throw new CliError(`Created ${issueLabel(object)}, but setting its deadline failed: ${failed.message} Set it with threadline issue edit ${object.number} --deadline ${one("deadline")}; do not create the issue again.`, failed.code);
      return;
    }
    case "issue edit": {
      const detail = await model.issue(args[0]!);
      const deadline = flags.deadline ? parseDeadline(one("deadline")!) : undefined;
      const payload: Record<string, unknown> = {};
      if (flags.title) payload.title = one("title");
      const body = await text("body", "body-file");
      if (body !== undefined) { checkBody(body, flags.title?.[0]); payload.body = body; }
      if (flags.project) payload.projectId = (await model.project(one("project")!)).id;
      if (flags["no-project"]) payload.projectId = null;
      const expected = one("expected-updated-at");
      let issue = detail.issue, failed: CliError | undefined, wrote = false;
      if (Object.keys(payload).length) {
        issue = (await api.request<{ issue: Issue }>(`/api/issues/${enc(issue.id)}`, "PATCH", { ...payload, ...(expected ? { expectedUpdatedAt: expected } : {}) })).issue;
        wrote = true;
      }
      if (deadline !== undefined) {
        try {
          issue = await api.request<Issue>(`/api/issues/${enc(issue.id)}/deadline`, "PATCH", { deadlineAt: deadline, expectedUpdatedAt: wrote ? issue.updatedAt : expected ?? issue.updatedAt });
        } catch (error) {
          if (!wrote) throw deadlineError(error);
          failed = deadlineError(error);
        }
      }
      const object = await receipt(issue);
      out({ issue: object }, `Updated ${headline(object)}\n${object.url}`);
      if (failed) throw new CliError(`Saved the other changes to ${issueLabel(object)}, but setting its deadline failed: ${failed.message}`, failed.code);
      return;
    }
    case "issue comment": {
      const detail = await model.issue(args[0]!);
      const body = (await text("body", "body-file"))!;
      if (!body.trim() || body.length > 100000) usage("Body is empty or too long.");
      const data = await api.request<{ comment: Comment; issue: Issue }>(`/api/issues/${enc(detail.issue.id)}/comments`, "POST", { body });
      const [issue, person] = await Promise.all([receipt(data.issue), model.people().catch(() => (id: string) => ({ id, name: null }))]);
      out({ comment: model.comment(data.comment, person), issue }, `Comment added to ${issueLabel(detail.issue)}.\n${model.issueUrl(detail.issue)}`);
      return;
    }
    case "issue close": return close(context, receipt);
    case "issue reopen": {
      const targets = await model.issues(args);
      const done: Issue[] = [], failures: string[] = [];
      for (const target of targets) {
        try { done.push((await api.request<{ issue: Issue }>(`/api/issues/${enc(target.id)}`, "PATCH", { state: "open" })).issue); }
        catch (error) { failures.push(`${issueLabel(target)}: ${failure(error).message}`); }
      }
      const objects = await receipts(done);
      const lines = objects.map((issue, index) => `${targets.find((target) => target.id === issue.id)?.state === "draft" ? "Published" : "Reopened"} ${headline(issue)}`);
      out(targets.length === 1 && objects.length === 1 ? { issue: objects[0] } : { issues: objects }, lines.join("\n") || "Nothing was reopened.");
      if (failures.length) partial(done.length, targets.length, "Reopened", failures);
      return;
    }
    case "issue publish": {
      const detail = await model.issue(args[0]!);
      if (detail.issue.state !== "draft") throw new CliError(`${issueLabel(detail.issue)} is already published.`, 1);
      const { issue } = await api.request<{ issue: Issue }>(`/api/issues/${enc(detail.issue.id)}/publish`, "POST", { expectedUpdatedAt: one("expected-updated-at") ?? detail.issue.updatedAt });
      const object = await receipt(issue);
      out({ issue: object }, `Published ${headline(object)}\n${object.url}`);
      return;
    }
    case "issue delete": {
      if (args.length === 1) {
        const detail = await model.issue(args[0]!);
        // Delete exactly the version just read (or named): a concurrent change fails instead.
        const data = await api.request<{ ok: true; deleted: DeletedIssue[] }>(`/api/issues/${enc(detail.issue.id)}?expectedUpdatedAt=${enc(one("expected-updated-at") ?? detail.issue.updatedAt)}`, "DELETE");
        out(data, data.deleted.map((issue) => `Permanently deleted !${issue.number} ${clean(issue.title)}.`).join("\n"));
        return;
      }
      const targets = await model.issues(args);
      // All of them or none, like Delete selected issues.
      const data = await api.request<{ ok: true; deleted: DeletedIssue[] }>("/api/issues/delete", "POST", { issueIds: targets.map((issue) => issue.id) });
      out(data, data.deleted.map((issue) => `Permanently deleted !${issue.number} ${clean(issue.title)}.`).join("\n"));
      return;
    }
    case "issue move": return move(context, receipts);
    case "issue tag": {
      const targets = await model.issues(args.filter(looksLikeTarget));
      const tags = [...new Set(args.filter((value) => !looksLikeTarget(value)).map((tag) => tag.replace(/^#/, "")))];
      const { issues } = await api.request<{ issues: Issue[] }>("/api/issues/labels", "POST", { issueIds: targets.map((issue) => issue.id), labels: tags });
      const objects = await receipts(issues);
      out({ issues: objects }, [`Tagged ${issueList(targets)} with ${tags.map((tag) => `#${tag}`).join(" ")}.`, rows(objects)].join("\n"));
      return;
    }
    case "issue mention": {
      const targets = await model.issues(args);
      const users: User[] = [];
      for (const reference of flags.user!) { const user = await model.user(reference); if (!users.some((item) => item.id === user.id)) users.push(user); }
      const prefix = one("prefix")?.trim();
      const { issues } = await api.request<{ issues: Issue[] }>("/api/issues/tagged-users", "POST", { issueIds: targets.map((issue) => issue.id), userIds: users.map((user) => user.id), ...(prefix ? { prefix } : {}) });
      const objects = await receipts(issues);
      out({ issues: objects }, [`Mentioned ${users.map((user) => `@${clean(user.name)}`).join(", ")} in ${issueList(targets)}.`, rows(objects)].join("\n"));
      return;
    }
    case "issue vote": {
      const targets = await model.issues(args);
      const count = Number(one("count") ?? 1), delta = flags.down ? -count : count;
      const done: Issue[] = [], failures: string[] = [];
      for (const target of targets) {
        try { done.push((await api.request<{ issue: Issue }>(`/api/issues/${enc(target.id)}/vote`, "POST", { delta })).issue); }
        catch (error) { failures.push(`${issueLabel(target)}: ${failure(error).message}`); }
      }
      const objects = await receipts(done);
      const votes = plural(count, flags.down ? "downvote" : "upvote");
      out(targets.length === 1 && objects.length === 1 ? { issue: objects[0] } : { issues: objects },
        objects.map((issue) => `Added ${votes} to ${issueLabel(issue)} ${clean(issue.title)}: rank ${issue.rank}.`).join("\n") || "No votes were added.");
      if (failures.length) partial(done.length, targets.length, "Voted on", failures);
      return;
    }
    case "issue depend": case "issue undepend": {
      const [targets, prerequisites] = await Promise.all([model.issues(args), model.issues(flags.on!)]);
      const before = await model.objects(targets);
      const add = command === "issue depend";
      const { issues } = add
        ? await api.request<{ issues: Issue[] }>("/api/issues/dependencies", "POST", { issueIds: targets.map((issue) => issue.id), dependencyIds: prerequisites.map((issue) => issue.id) })
        : await api.request<{ issues: Issue[] }>("/api/issues/dependencies/remove", "POST", { edges: targets.flatMap((target) => prerequisites.map((prerequisite) => ({ issueId: target.id, dependencyId: prerequisite.id }))) });
      const objects = await receipts(issues);
      const lines = objects.map((issue) => {
        const had = new Set(before.find((item) => item.id === issue.id)?.dependencies.map((item) => item.id));
        const changed = prerequisites.filter((item) => add ? !had.has(item.id) : had.has(item.id));
        const unchanged = prerequisites.filter((item) => !changed.includes(item));
        return `${issueLabel(issue)} ${add ? "now depends on" : "no longer depends on"} ${changed.length ? issueList(changed) : "nothing new"}${unchanged.length ? ` (${add ? "already depended on" : "did not depend on"} ${issueList(unchanged)})` : ""}; depends on ${issue.dependencies.length ? issueList(issue.dependencies) : "nothing"}.`;
      });
      out({ issues: objects }, lines.join("\n"));
      return;
    }
    case "issue history": {
      const detail = await model.issue(args[0]!);
      const page = await model.history(detail.issue.id, Number(one("limit") ?? 50), flags.before ? Number(one("before")) : undefined);
      const nextBefore = page.hasMore ? page.entries.at(-1)!.id : null;
      out({ issue: model.ref(detail.issue), history: page.entries, hasMore: page.hasMore, nextBefore },
        [`History of ${issueLabel(detail.issue)} ${clean(detail.issue.title)}, newest first`, ...page.entries.map(historyDetails),
          nextBefore === null ? undefined : `More: --before ${nextBefore}`].filter((line) => line !== undefined).join("\n"));
      return;
    }
    case "issue deps": {
      const detail = await model.issue(args[0]!);
      const self = await model.object(detail.issue, detail.comments.length);
      const index = await model.index();
      const lookup = (refs: { id: string }[]) => refs.flatMap((ref) => index.byId.get(ref.id) ?? []);
      const [dependencies, dependents] = await Promise.all([model.objects(lookup(self.dependencies)), model.objects(lookup(self.dependents))]);
      const closed = dependencies.filter((issue) => issue.state === "closed").length;
      out({ issue: model.ref(detail.issue), dependencies, dependents }, [
        `${issueLabel(detail.issue)} ${clean(detail.issue.title)}`,
        "", `Depends on (${dependencies.length ? `${closed} of ${dependencies.length} closed` : "none"})`, dependencies.length ? rows(dependencies) : undefined,
        "", `Blocks (${dependents.length || "none"})`, dependents.length ? rows(dependents) : undefined,
      ].filter((line) => line !== undefined).join("\n"));
      return;
    }
    case "issue backlinks": {
      const detail = await model.issue(args[0]!);
      const { references } = await api.request<{ references: { id: string; duplicate: boolean }[] }>(`/api/issues/${enc(detail.issue.id)}/backlinks`);
      const index = await model.index();
      const objects = await model.objects(references.flatMap((ref) => index.byId.get(ref.id) ?? []));
      const duplicates = new Set(references.filter((ref) => ref.duplicate).map((ref) => ref.id));
      const rows = objects.map((issue) => ({ ...issue, duplicate: duplicates.has(issue.id) }));
      out({ issue: model.ref(detail.issue), references: rows }, [`Issues that reference ${issueLabel(detail.issue)} ${clean(detail.issue.title)}`,
        rows.length ? issueTable(rows, context.format, { header: "DUPLICATE", cell: (issue) => duplicates.has(issue.id) ? "yes" : "" }) : "None."].join("\n"));
      return;
    }
    case "issue attach": return attach(context, receipt);
    case "issue annotations": {
      const detail = await model.issue(args[0]!);
      const source = one("source");
      const { annotations } = await api.request<{ annotations: IssueAnnotation[] }>(`/api/issues/${enc(detail.issue.id)}/annotations${source ? `?source=${enc(source)}` : ""}`);
      out({ issue: model.ref(detail.issue), annotations }, annotations.length ? annotationTable(annotations, context.format)
        : `${issueLabel(detail.issue)} has no annotations${source ? ` from ${source}` : ""}.`);
      return;
    }
    case "issue annotate": {
      const [target, source, key] = args as [string, string, string];
      const value = flags.value ? jsonOption(one("value")!, "--value")
        : flags["value-file"] ? jsonOption(await context.readInput(one("value-file")!), "--value-file") : undefined;
      const body = annotationInput(flags, value);
      const parsed = parseAnnotationInput(body, key);
      if ("error" in parsed) usage(`${parsed.error}.`);
      const detail = await model.issue(target);
      const result = await api.request<{ annotation: IssueAnnotation; created: boolean }>(
        `/api/issues/${enc(detail.issue.id)}/annotations/${enc(source)}/${enc(key)}`, "PUT", body);
      out({ issue: model.ref(detail.issue), annotation: result.annotation, created: result.created },
        `${result.created ? "Added" : "Updated"} ${annotationSummary(result.annotation)} on ${issueLabel(detail.issue)}.\n${model.issueUrl(detail.issue)}`);
      return;
    }
    case "issue unannotate": {
      const [target, source, key] = args as [string, string, string | undefined];
      const detail = await model.issue(target);
      const path = `/api/issues/${enc(detail.issue.id)}/annotations/${enc(source)}`;
      const label = issueLabel(detail.issue);
      if (key === undefined) {
        const { removed } = await api.request<{ removed: number }>(path, "DELETE");
        out({ issue: model.ref(detail.issue), source, removed },
          removed ? `Removed ${plural(removed, "annotation")} of ${source} from ${label}.` : `${label} has no annotations from ${source}.`);
        return;
      }
      try { await api.request(`${path}/${enc(key)}`, "DELETE"); }
      catch (error) {
        // Servers without annotations answer every annotation route with Not found.
        if ((error as { apiError?: unknown }).apiError === "Annotation not found")
          throw new CliError(`${label} has no annotation ${source}/${key}; threadline issue annotations ${detail.issue.number} lists its annotations.`, 1);
        throw error;
      }
      out({ issue: model.ref(detail.issue), source, key, removed: 1 }, `Removed ${source}/${key} from ${label}.`);
      return;
    }
    case "comment edit": {
      const body = (await text("body", "body-file"))!;
      if (!body.trim() || body.length > 100000) usage("Body is empty or too long.");
      const expected = one("expected-updated-at");
      const data = await api.request<{ comment: Comment; issue: Issue }>(`/api/comments/${enc(args[0]!)}`, "PATCH", { body, ...(expected ? { expectedUpdatedAt: expected } : {}) });
      const [issue, person] = await Promise.all([receipt(data.issue), model.people().catch(() => (id: string) => ({ id, name: null }))]);
      out({ comment: model.comment(data.comment, person), issue }, `Updated comment ${data.comment.id} on ${issueLabel(issue)}.\n${issue.url}`);
      return;
    }
    case "comment delete": {
      const expected = one("expected-updated-at");
      const data = await api.request<{ ok: true; issue: Issue }>(`/api/comments/${enc(args[0]!)}${expected ? `?expectedUpdatedAt=${enc(expected)}` : ""}`, "DELETE");
      const issue = await receipt(data.issue);
      out({ ok: true, deleted: { id: args[0] }, issue }, `Deleted comment ${args[0]} from ${issueLabel(issue)}.\n${issue.url}`);
      return;
    }
  }
}

function checkBody(body: string | undefined, title: string | undefined) {
  if (typeof body === "string" && (!body.trim() && !title || body.length > 101000)) usage("Body is empty or too long.");
}
/** A deadline conflict names the window the dependencies allow. */
function deadlineError(error: unknown): CliError {
  const cause = failure(error);
  return statusOf(error) === 409 && /dependency schedule/.test(cause.message)
    ? new CliError(`${cause.message}. Run threadline issue view to see its deadline window.`, 1) : cause;
}

async function list(context: IssueContext) {
  const { model, flags, out } = context;
  const one = (key: string) => flags[key]?.[0];
  const searchIn = one("search-in") ?? "body";
  const index = await model.index(flags.search && (searchIn === "comments" || searchIn === "all"));
  let issues = index.issues;
  let project: Project | undefined;
  if (flags.project) {
    project = await model.project(one("project")!);
    issues = issues.filter((issue) => issue.projectId === project!.id);
  }
  const state = one("state") ?? "open";
  if (state !== "all") issues = issues.filter((issue) => issue.state === state);
  if (flags.label) issues = issues.filter((issue) => flags.label!.every((label) => issue.labels.includes(label.replace(/^#/, ""))));
  if (flags.search) {
    const search = one("search")!.toLowerCase();
    const comments = new Map<string, string[]>();
    for (const comment of index.searchComments ?? []) comments.set(String(comment.issueId), [...(comments.get(String(comment.issueId)) ?? []), comment.body.toLowerCase()]);
    const inComments = (issue: Issue) => (comments.get(issue.id) ?? []).some((body) => body.includes(search));
    issues = issues.filter((issue) => searchIn === "title" ? issue.title.toLowerCase().includes(search)
      : searchIn === "comments" ? inComments(issue)
      : `${issue.title}\n${issue.body}`.toLowerCase().includes(search) || searchIn === "all" && inComments(issue));
  }
  if (flags.lane) {
    const reference = one("lane")!;
    if (reference === "none") issues = issues.filter((issue) => !issue.projectId || !index.boards[issue.projectId]?.cards.some((card) => card.issueId === issue.id));
    else {
      const boards = project ? { [project.id]: index.boards[project.id] ?? await model.board(project) } : index.boards;
      if (project) projectLane(boards[project.id]!, reference, project, false);
      else if (!Object.values(boards).some((board) => laneDefinitions(board).some((lane) => lane.value === reference || lane.label === reference)))
        usage(`No project board has a lane ${JSON.stringify(reference)}; use a stable lane value or exact name, or --lane none.`);
      issues = issues.filter((issue) => {
        const lane = issue.projectId ? model.laneOf(boards[issue.projectId], issue.id) : null;
        return !!lane && (lane.value === reference || lane.label === reference);
      });
    }
  }
  if (flags.creator) { const user = await model.user(one("creator")!); issues = issues.filter((issue) => issue.authorId === user.id); }
  if (flags.mentions) { const user = await model.user(one("mentions")!); issues = issues.filter((issue) => issue.taggedUserIds.includes(user.id)); }
  if (flags["updated-since"]) { const since = Date.parse(one("updated-since")!); issues = issues.filter((issue) => Date.parse(issue.updatedAt) >= since); }
  const sort = one("sort") ?? "number";
  const deadline = (issue: Issue) => Date.parse(issue.deadline?.at ?? issue.deadlineAt ?? "") || Infinity;
  const sorted = [...issues].sort((a, b) => sort === "updated" ? Date.parse(b.updatedAt) - Date.parse(a.updatedAt) || b.number - a.number
    : sort === "created" ? Date.parse(b.createdAt) - Date.parse(a.createdAt) || b.number - a.number
    : sort === "rank" ? (b.rank ?? 0) - (a.rank ?? 0) || b.number - a.number
    : sort === "deadline" ? deadline(a) - deadline(b) || b.number - a.number
    : b.number - a.number);
  const offset = Number(one("offset") ?? 0), limit = Number(one("limit") ?? 30);
  const page = await model.objects(sorted.slice(offset, offset + limit));
  const nextOffset = offset + limit < sorted.length ? offset + limit : null;
  out({ issues: page, total: sorted.length, offset, limit, nextOffset }, [
    page.length ? issueTable(page, context.format) : "No matching issues.",
    nextOffset !== null ? `Showing ${offset + 1}-${offset + page.length} of ${sorted.length}. More: --offset ${nextOffset}` : undefined,
  ].filter((line) => line !== undefined).join("\n"));
}

async function close(context: IssueContext, receipt: (issue: Issue) => Promise<IssueObject>) {
  const { model, args, flags, out } = context;
  const { api } = model;
  const one = (key: string) => flags[key]?.[0];
  const comment = flags.comment ? one("comment")! : flags["comment-file"] ? await context.readInput(one("comment-file")!) : undefined;
  if (comment !== undefined && (!comment.trim() || comment.length > 100000)) usage("The closing comment is empty or too long.");
  const targets = await model.issues(args);
  const duplicate = flags["duplicate-of"] ? (await model.issues(flags["duplicate-of"]))[0]! : undefined;
  const reason = reasons[one("reason") ?? (duplicate ? "duplicate" : "completed")]!;
  const detailed = !!flags.reason || !!duplicate || comment !== undefined;
  const done: { issue: Issue; comment?: Comment }[] = [], failures: string[] = [];
  for (const target of targets) {
    try {
      // Without a reason or comment, closing stays the idempotent legacy update.
      done.push(detailed ? await api.request<{ issue: Issue; comment?: Comment }>(`/api/issues/${enc(target.id)}/close`, "POST", { reason, ...(duplicate ? { duplicateOfId: duplicate.id } : {}), ...(comment !== undefined ? { comment } : {}) })
        : await api.request<{ issue: Issue }>(`/api/issues/${enc(target.id)}`, "PATCH", { state: "closed" }));
    } catch (error) { failures.push(`${issueLabel(target)}: ${failure(error).message}`); }
  }
  const person = await model.people().catch(() => (id: string) => ({ id, name: null }));
  const objects = await Promise.all(done.map((item) => receipt(item.issue)));
  const comments = done.flatMap((item) => item.comment ? [model.comment(item.comment, person)] : []);
  const how = reason === "duplicate" ? ` as a duplicate of ${issueLabel(duplicate!)}` : reason === "not_planned" ? " as not planned" : "";
  const data = targets.length === 1 && objects.length === 1 ? { issue: objects[0], ...(comments[0] ? { comment: comments[0] } : {}) } : { issues: objects, ...(comments.length ? { comments } : {}) };
  out(data, objects.map((issue) => `Closed ${issueLabel(issue)} ${clean(issue.title)}${how}${comment !== undefined ? ", with a comment" : ""}.`).join("\n") + (objects.length === 1 ? `\n${objects[0]!.url}` : "") || "Nothing was closed.");
  if (failures.length) partial(done.length, targets.length, "Closed", failures);
}

async function move(context: IssueContext, receipts: (issues: Issue[]) => Promise<IssueObject[]>) {
  const { model, args, flags, out } = context;
  const { api } = model;
  const targets = await model.issues(args);
  const before = await model.objects(targets);
  const projects = await model.projects();
  const groups = new Map<string, Issue[]>();
  for (const issue of targets) {
    if (!issue.projectId) usage(`${issueLabel(issue)} has no project, so it has no project board; move it to a project with issue edit --project.`);
    if (issue.state === "draft") usage(`${issueLabel(issue)} is a draft; publish it before placing it on a board.`);
    groups.set(issue.projectId!, [...(groups.get(issue.projectId!) ?? []), issue]);
  }
  const anchor = flags.before ? (await model.issues(flags.before))[0]! : undefined;
  if ((anchor || flags.top) && groups.size > 1) usage("--before and --top order cards within one project board; move issues of one project at a time.");
  if (anchor && !groups.has(anchor.projectId ?? "")) usage(`${issueLabel(anchor)} is not on the same project board.`);
  const lines: string[] = [], failures: string[] = [];
  const moved: Issue[] = [];
  // Read every board and resolve every lane before the first write, so that a usage
  // problem with one project never leaves another project half moved.
  const plans = [];
  for (const [projectId, issues] of groups) {
    const project = projects.find((item) => item.id === projectId);
    if (!project) throw new CliError(`${issueList(issues)}: project not readable.`, 1);
    const board = await model.board(project);
    const placed = new Map(board.cards.map((card) => [card.issueId, card.lane]));
    const lane = flags.remove ? undefined : projectLane(board, flags.lane![0]!, project);
    const ids = issues.map((issue) => issue.id);
    let beforeIssueId: string | null | undefined;
    if (lane && anchor) {
      if (placed.get(anchor.id) !== lane.value) usage(`${issueLabel(anchor)} is not a card in the ${lane.label} lane.`);
      if (ids.includes(anchor.id)) usage("A card cannot be placed before itself.");
      beforeIssueId = anchor.id;
    } else if (lane && flags.top) beforeIssueId = board.cards.find((card) => card.lane === lane.value && !ids.includes(card.issueId))?.issueId ?? null;
    plans.push({ project, board, placed, lane, issues, ids, beforeIssueId });
  }
  for (const { project, board, placed, lane, issues, ids, beforeIssueId } of plans) {
    const path = `/api/projects/${enc(project.slug)}/board/issues`;
    try {
      if (!lane) {
        for (const issue of issues) {
          if (!placed.has(issue.id)) { lines.push(`${issueLabel(issue)} is not on the ${project.name} board.`); continue; }
          await api.request(`${path}/${enc(issue.id)}`, "DELETE");
          moved.push(issue);
          lines.push(`Took ${issueLabel(issue)} off the ${project.name} board (was ${model.laneOf(board, issue.id)!.label}).`);
        }
        continue;
      }
      // Entering the lane appends (and runs its actions); an explicit place reorders after that.
      const entering = ids.filter((id) => placed.get(id) !== lane.value);
      if (entering.length) await api.request(path, "PUT", { issueIds: entering, lane: lane.value });
      if (beforeIssueId !== undefined) await api.request(`${path}/reorder`, "POST", { issueIds: ids, lane: lane.value, beforeIssueId });
      moved.push(...issues);
      for (const issue of issues) {
        const from = model.laneOf(board, issue.id);
        lines.push(from?.value === lane.value
          ? `${issueLabel(issue)} ${beforeIssueId !== undefined ? `moved within ${lane.label}` : `is already in ${lane.label}`} on the ${project.name} board.`
          : `Moved ${issueLabel(issue)} to ${lane.label} on the ${project.name} board${from ? ` (was ${from.label})` : " (added to the board)"}.`);
      }
    } catch (error) {
      failures.push(`${project.slug}: ${failure(error).message}`);
    }
  }
  const fresh = await model.index();
  const after = await receipts(targets.map((issue) => fresh.byId.get(issue.id) ?? issue));
  out({ issues: after, before: before.map((issue) => ({ id: issue.id, number: issue.number, boardLane: issue.boardLane })) }, lines.join("\n"));
  if (failures.length) throw new CliError(`Moved ${moved.length} of ${targets.length} issues. Failed: ${failures.join("; ")}`, 1);
}

async function attach(context: IssueContext, receipt: (issue: Issue) => Promise<IssueObject>) {
  const { model, args, flags, out } = context;
  const { api } = model;
  const files: { name: string; bytes: Uint8Array }[] = [];
  for (const path of args.slice(1)) {
    let bytes: Uint8Array;
    try { bytes = new Uint8Array(await readFile(path)); } catch { return usage(`Cannot read ${path}.`); }
    if (bytes.length > 10 * 1024 * 1024) usage(`${path} is larger than 10 MiB.`);
    files.push({ name: basename(path), bytes });
  }
  const detail = await model.issue(args[0]!);
  if (!detail.issue.access || detail.issue.access !== "full") throw new CliError(`You cannot edit ${issueLabel(detail.issue)}.`, 4);
  const intro = flags.body ? flags.body[0]! : flags["body-file"] ? await context.readInput(flags["body-file"][0]!) : "";
  const attachments = [];
  for (const file of files) {
    const { attachment } = await api.upload(file.name, file.bytes);
    // Exactly what the browser's editor inserts.
    const label = attachment.name.replace(/[\[\]\\\n\r]/g, "");
    const url = attachment.url.replace(/\(/g, "%28").replace(/\)/g, "%29");
    attachments.push({ ...attachment, markdown: `${/^image\/(png|jpeg|gif|webp)$/.test(attachment.mime) ? "!" : ""}[${label}](${url})` });
  }
  const markdown = attachments.map((item) => item.markdown).join("\n");
  if (flags.comment) {
    const body = intro.trim() ? `${intro.trim()}\n\n${markdown}` : markdown;
    const data = await api.request<{ comment: Comment; issue: Issue }>(`/api/issues/${enc(detail.issue.id)}/comments`, "POST", { body });
    const [issue, person] = await Promise.all([receipt(data.issue), model.people().catch(() => (id: string) => ({ id, name: null }))]);
    out({ issue, attachments, comment: model.comment(data.comment, person) }, `Attached ${plural(attachments.length, "file")} to ${issueLabel(issue)} in a new comment.\n${issue.url}`);
    return;
  }
  const body = `${detail.issue.body.trimEnd()}\n\n${markdown}\n`;
  const { issue } = await api.request<{ issue: Issue }>(`/api/issues/${enc(detail.issue.id)}`, "PATCH", { body, expectedUpdatedAt: detail.issue.updatedAt });
  const object = await receipt(issue);
  out({ issue: object, attachments }, `Attached ${plural(attachments.length, "file")} to the description of ${issueLabel(object)}.\n${object.url}`);
}
