/** A git-mcp merge or pull request, as its web page names it:
 * `ORIGIN/NAMESPACE/REPOSITORY/merge-requests/12` or `ORIGIN/NAMESPACE/REPOSITORY/pulls/12`. */
export type GitMcpChangeReference = {
  /** The git-mcp server's origin, such as `https://git.example.com`. */
  origin: string;
  /** Lowercase `namespace/repository`: git-mcp ignores case in both. */
  repository: string;
  number: number;
  /** Merge requests come from a branch of the repository, pull requests from a fork; they share one number sequence. */
  kind: "merge_request" | "pull_request";
};

/** The path segment git-mcp's web app uses for each kind. */
export const GIT_MCP_CHANGE_SEGMENTS = { merge_request: "merge-requests", pull_request: "pulls" } as const;
/** How git-mcp writes a change's number: `!12` for merge requests, `#12` for pull requests. */
export const gitMcpChangeMarker = (kind: GitMcpChangeReference["kind"]) => kind === "merge_request" ? "!" : "#";

/**
 * Accept only the canonical web page of a change on an http(s) origin: no credentials, query,
 * fragment or further path (a tab such as /files), at most a trailing slash. Which origin is
 * a git-mcp server is the plugin's decision: syntax alone cannot tell.
 */
export function gitMcpChangeReference(value: string): GitMcpChangeReference | null {
  if (!/^https?:\/\//i.test(value)) return null;
  let url: URL;
  try { url = new URL(value); } catch { return null; }
  if (url.username || url.password || url.search || url.hash || value.includes("?") || value.includes("#")) return null;
  // Namespaces: user handles and group slugs; repositories: letters, digits, dots, dashes and underscores.
  const match = /^\/([a-z0-9](?:[a-z0-9._-]{0,38}))\/([a-z0-9_.-]{1,100})\/(merge-requests|pulls)\/([1-9][0-9]{0,15})\/?$/i.exec(url.pathname);
  if (!match || [".", ".."].includes(match[2]!)) return null;
  const number = Number(match[4]);
  if (!Number.isSafeInteger(number)) return null;
  return {
    origin: url.origin,
    repository: `${match[1]}/${match[2]}`.toLowerCase(),
    number,
    kind: match[3]!.toLowerCase() === "merge-requests" ? "merge_request" : "pull_request",
  };
}

/** The web page of a change on a git-mcp server. */
export function gitMcpChangeUrl(origin: string, repository: string, kind: GitMcpChangeReference["kind"], number: number) {
  return `${origin}/${repository}/${GIT_MCP_CHANGE_SEGMENTS[kind]}/${number}`;
}
