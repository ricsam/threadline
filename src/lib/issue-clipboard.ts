import type { ExternalLink } from "../../shared/plugins";
import type { Issue, Project, User } from "../../shared/types";
import { effectiveDeadlineAt } from "./deadline-time";
import { closeReasonLabels } from "./issue-close-reasons";
import { issuePath } from "./workspace";

export interface IssueClipboardContext {
  origin: string;
  projects: readonly Pick<Project, "id" | "name">[];
  users: readonly Pick<User, "id" | "name">[];
  lanes?: ReadonlyMap<string, { label: string }>;
  externalLinks?: ReadonlyMap<string, readonly ExternalLink[]>;
}

/** Keep untrusted titles/labels on one line and literal in Markdown. */
function text(value: string): string {
  return value.replace(/\s+/g, " ").trim().replace(/[\\`*_{}\[\]<>#|~]/g, "\\$&");
}

/** Metadata must stay passive if pasted back into an issue/comment: names can
 * contain dependency/PR-closing directives, which Markdown escapes alone allow. */
function metadataText(value: string): string {
  const normalized = value.replace(/\s+/g, " ").trim();
  const fence = "`".repeat(Math.max(0, ...(normalized.match(/`+/g) ?? []).map(run => run.length)) + 1);
  const padding = normalized.startsWith("`") || normalized.endsWith("`") ? " " : "";
  return `${fence}${padding}${normalized}${padding}${fence}`;
}

function linkUrl(value: string): string | null {
  try {
    const url = new URL(value);
    if (!["https:", "http:"].includes(url.protocol) || url.username || url.password) return null;
    // Parentheses and angle brackets can terminate Markdown link destinations.
    return url.href.replace(/[()<>]/g, character => `%${character.charCodeAt(0).toString(16).toUpperCase()}`);
  } catch { return null; }
}

/** Card-sized context, not issue bodies/comments or private user details. */
export function issuesToMarkdown(issues: readonly Issue[], context: IssueClipboardContext): string {
  const projects = new Map(context.projects.map(project => [project.id, project.name]));
  const users = new Map(context.users.map(user => [user.id, user.name]));
  const seen = new Set<string>();
  return issues.filter(issue => {
    const key = `${issue.workspaceSlug}:${issue.id}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).map(issue => {
    const url = linkUrl(new URL(issuePath(issue), context.origin).href)!;
    const state = issue.state === "closed" ? `Closed (${closeReasonLabels[issue.closeReason ?? "completed"].toLowerCase()})` : issue.state === "draft" ? "Draft (private)" : "Open";
    const metadata = [state];
    const project = issue.projectId ? projects.get(issue.projectId) : "No project";
    if (project) metadata.push(`Project: ${metadataText(project)}`);
    const lane = context.lanes?.get(issue.id);
    if (lane) metadata.push(`Lane: ${metadataText(lane.label)}`);
    const deadline = effectiveDeadlineAt(issue);
    if (deadline) metadata.push(`Due: ${new Date(deadline).toISOString()}`);
    if (issue.labels.length) metadata.push(`Tags: ${issue.labels.slice(0, 3).map(metadataText).join(", ")}${issue.labels.length > 3 ? ` (+${issue.labels.length - 3} more)` : ""}`);
    const mentions = issue.taggedUserIds.flatMap(id => users.get(id) ? [users.get(id)!] : []);
    if (mentions.length) metadata.push(`Mentioned: ${mentions.slice(0, 3).map(metadataText).join(", ")}${mentions.length > 3 ? ` (+${mentions.length - 3} more)` : ""}`);
    const links = context.externalLinks?.get(issue.id) ?? issue.externalLinks ?? [];
    const seenUrls = new Set<string>();
    const references = links.flatMap(link => {
      const url = linkUrl(link.url);
      if (!url || seenUrls.has(url)) return [];
      seenUrls.add(url);
      return [`[${text(link.title || link.pluginId)}](${url})${link.status ? ` (${metadataText(link.status)})` : ""}`];
    });
    return `- [!${issue.number} ${text(issue.title)}](${url})\n  - ${metadata.join(" · ")}${references.length ? `\n  - Links: ${references.join("; ")}` : ""}`;
  }).join("\n");
}
