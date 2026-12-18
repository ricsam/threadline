import { z } from "zod";
import { issueTarget } from "../mcp-fields";
import { pluginMcpTool, type PluginMcpContext } from "./mcp-tools";
import { r5dIssueWorkItem, type ExternalLink, type R5dManualLink } from "../../shared/plugins";
import type { IssueDetail } from "../../shared/types";

// Agents read these names and texts: the product is Octomerge, the tools and the otti field are
// named after its CLI, otti, and OTTI_SESSION_ID is the variable of its agents' shells. The
// plugin keeps its ID, r5d, in the REST path and field below and in its badges' data.
const sessionId = z.string().trim().min(1).max(200).regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/)
  .describe("An Octomerge session ID, such as your own OTTI_SESSION_ID");
const url = z.string().trim().min(1).max(4096)
  .describe("A session or branch URL from the Octomerge team's pages (https://<host>/t/<team>/…)");
const linkTarget = { sessionId: sessionId.optional(), url: url.optional() };
/** The plugin's REST endpoint: manual links, plus the Octomerge service and team it follows. */
type Links = { links: R5dManualLink[]; r5d: { baseUrl: string; team: string } | null };
const linksPath = (id: string) => `/api/issues/${id}/r5d-links`;

/** The Octomerge badges an issue shows now: branches, sessions and the pull requests Octomerge reported. */
async function badges(context: PluginMcpContext, id: string) {
  const { links } = await context.rest<{ links: ExternalLink[] }>(`/api/issues/${id}/external-links`);
  return links.filter((link) => link.pluginId === "r5d");
}
async function issueOf(context: PluginMcpContext, id: string) {
  const { issue } = await context.rest<IssueDetail>(`/api/issues/${id}`);
  const issueUrl = context.issueUrl(issue);
  return {
    issue: { id: issue.id, number: issue.number, title: issue.title, url: issueUrl },
    workItem: r5dIssueWorkItem({ url: issueUrl, workspaceSlug: issue.workspaceSlug ?? context.workspaceSlug, number: issue.number, title: issue.title }),
  };
}
function linkTargetOf(input: { sessionId?: string; url?: string }) {
  if ((input.sessionId === undefined) === (input.url === undefined)) throw new Error("Supply exactly one of sessionId or url");
  return input.sessionId !== undefined ? { sessionId: input.sessionId } : { url: input.url! };
}

export const r5dMcpTools = [
  pluginMcpTool({
    name: "otti_links_get",
    description: "Read an issue's links to Octomerge work: its manual links (sessions and branches, each available while shared with the Octomerge team) and badges, the Octomerge activity the issue shows now, including work launched from it. otti.baseUrl and otti.team are the Octomerge service and team that the Octomerge plugin of the issue's workspace follows. Requires the Octomerge plugin enabled in that workspace.",
    input: issueTarget,
    write: false,
    async run(input, context) {
      const id = await context.resolveIssue(input);
      const [{ issue }, { links, r5d: otti }, shown] = await Promise.all([issueOf(context, id), context.rest<Links>(linksPath(id)), badges(context, id)]);
      return { issue, otti, links, badges: shown };
    },
  }),
  pluginMcpTool({
    name: "otti_link_add",
    description: "Link an Octomerge session or branch to an issue, so the issue shows its status. Supply sessionId (an Octomerge session ID, such as your own OTTI_SESSION_ID) or url (a session or branch URL from the Octomerge team's pages). Threadline sees only Octomerge work shared read-only with the team in otti.team (otti_links_get returns it), the team of the issue's workspace, so the session, its branch or its project must be shared with that team; a session shared moments ago is awaited for up to 15 seconds. A session link shows that session and its sub-sessions; a branch link shows every shared session on the branch, including later ones. Linking starts nothing and changes no sharing. Requires permission to edit the issue in an active project. Returns the manual links, the issue's Octomerge badges and workItem: the attributes Octomerge uses to show this issue on a session (url, label, shortLabel, title, icon).",
    input: { ...issueTarget, ...linkTarget },
    write: true,
    async run(input, context) {
      const target = linkTargetOf(input);
      const id = await context.resolveIssue(input);
      const { links, r5d: otti } = await context.rest<Links>(linksPath(id), "POST", target);
      const [{ issue, workItem }, shown] = await Promise.all([issueOf(context, id), badges(context, id)]);
      return { issue, otti, links, badges: shown, workItem };
    },
  }),
  pluginMcpTool({
    name: "otti_link_remove",
    description: "Remove a manual Octomerge link from an issue, by the sessionId or url it was linked with. Work launched from the issue stays linked. Requires permission to edit the issue in an active project. Returns the remaining manual links and the issue's Octomerge badges.",
    input: { ...issueTarget, ...linkTarget },
    write: true,
    async run(input, context) {
      const target = linkTargetOf(input);
      const id = await context.resolveIssue(input);
      const { links, r5d: otti } = await context.rest<Links>(linksPath(id), "DELETE", target);
      const [{ issue }, shown] = await Promise.all([issueOf(context, id), badges(context, id)]);
      return { issue, otti, links, badges: shown };
    },
  }),
];
