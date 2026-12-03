import type { Comment, Issue, User } from "../../shared/types";
import { r5dDisplayName, r5dIssueWorkItem, type PluginPublicSettings } from "../../shared/plugins";

export function httpUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol) && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}

/** The service the workspace's r5d plugin follows, from its public settings: what the
 * workspace calls it (Octomerge, or its Display name) and where its team's pages are. */
export type R5dService = { name: string; baseUrl: string | null; team: string | null };
export function r5dService(settings: PluginPublicSettings | null | undefined): R5dService {
  const values = settings?.values;
  return { name: r5dDisplayName(values), baseUrl: httpUrl(values?.baseUrl), team: typeof values?.team === "string" && values.team ? values.team : null };
}
/** An example of the URLs the Link work dialog accepts: the configured team's pages. */
export function r5dTeamUrlExample(service: R5dService): string {
  return service.baseUrl
    ? `${service.baseUrl.replace(/\/$/, "")}/t/${service.team ? encodeURIComponent(service.team) : "your-team"}/…`
    : "https://…/t/your-team/…";
}

export interface IssueActionContext {
  issue: Issue;
  comments: Comment[];
  users: User[];
  baseUrl: string;
}

export async function r5dLaunchUrl(settings: PluginPublicSettings, context: IssueActionContext): Promise<string> {
  const { issue, comments, users } = context;
  const base = httpUrl(context.baseUrl);
  const target = httpUrl(settings.values.baseUrl);
  if (!base || !target) throw new Error("The integration requires valid HTTP(S) base URLs.");
  const mappings = Array.isArray(settings.values.projects) ? settings.values.projects : [];
  const mapping = mappings.find((row) => row && row.projectId === issue.projectId);
  const title = issue.title.slice(0, 500);
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const name = `issue/${issue.workspaceSlug}/${issue.number}${slug ? `-${slug}` : ""}`.slice(0, 40).replace(/-$/, "");
  const snapshot = [issue.body, ...comments.map((comment) => `\n\n## Comment by ${users.find((user) => user.id === comment.authorId)?.name || "Unknown author"} (${comment.createdAt})\n\n${comment.body}`)].join("").slice(0, 100000);
  // Propose the connected team; r5d resolves existing shares and asks per launch.
  // An installation's former defaultShare must not determine this choice.
  const team = settings.values.team;
  const issueUrl = `${base.replace(/\/$/, "")}/w/${encodeURIComponent(issue.workspaceSlug)}/issues/${issue.number}`;
  const launchPrompt = settings.values.launchPrompt;
  const payload = {
    v: 1,
    ...(mapping && typeof mapping.remote === "string" && typeof mapping.defaultBranch === "string" ? {
      remote: mapping.remote,
      branch: { mode: "new", name, from: mapping.defaultBranch },
    } : {}),
    // Replace only documented placeholders, once; inserted values are never templates.
    ...(typeof launchPrompt === "string" && launchPrompt.trim() ? {
      prompt: launchPrompt.replace(/\{url\}/g, () => issueUrl),
    } : {}),
    workItems: [{
      // How r5d shows the issue on the session: label, shortLabel, title, icon.
      ...r5dIssueWorkItem({ url: issueUrl, workspaceSlug: issue.workspaceSlug, number: issue.number, title }),
      // Read by r5d releases from before badge-shaped work items; later ones drop them.
      source: "threadline", id: `${new URL(base).host}#${issue.workspaceSlug}#${issue.number}`, kind: "issue",
      snapshot,
    }],
    ...(typeof team === "string" && team ? { share: { team, scope: "branch" } } : {}),
  };
  const stream = new Blob([JSON.stringify(payload)]).stream().pipeThrough(new CompressionStream("deflate"));
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  const encoded = btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return `${target.replace(/\/$/, "")}/launch#${encoded}`;
}
