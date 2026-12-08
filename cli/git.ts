import { CliError, runProgram } from "./core";

/** The host and path that identify a repository, so that the https, ssh and scp-like
 * spellings of one repository compare equal: lowercase, without credentials, port,
 * trailing slashes or .git. */
export type RepositoryKey = { host: string; path: string };
export const repositoryText = (key: RepositoryKey) => `${key.host}/${key.path}`;
export const sameRepository = (a: RepositoryKey, b: RepositoryKey) => a.host === b.host && a.path === b.path;
/** A GitHub repository name as the GitHub plugin maps it: OWNER/REPO. */
const GITHUB_REPOSITORY = /^[a-z0-9][a-z0-9-]{0,38}\/[a-z0-9_.-]{1,100}$/i;
/** Where a bare OWNER/REPO argument is, and what one looks like there: GitHub's, unless a
 * plugin's commands look up another host (the git-mcp plugin's server). */
export type OwnerRepository = { host: string; pattern: RegExp };
export const GITHUB_OWNER_REPOSITORY: OwnerRepository = { host: "github.com", pattern: GITHUB_REPOSITORY };
const SCHEMES = new Set(["http", "https", "ssh", "git", "git+ssh", "ssh+git"]);

function key(host: string, rawPath: string): RepositoryKey | null {
  let path: string;
  try { path = decodeURIComponent(rawPath); } catch { return null; }
  path = path.replace(/^\/+/, "").replace(/\/+$/, "").replace(/\.git$/i, "").replace(/\/+$/, "");
  const normalizedHost = host.toLowerCase().replace(/\.$/, "");
  if (!normalizedHost || !path || /[\s\\]/.test(path) || path.split("/").some((part) => !part || part === "." || part === "..")) return null;
  return { host: normalizedHost, path: path.toLowerCase() };
}

/** A git remote URL: http(s), ssh or git URLs and scp-like [USER@]HOST:PATH. Local paths,
 * file URLs and anything else that names no hosted repository give null. */
export function repositoryKey(remote: string): RepositoryKey | null {
  const value = remote.trim();
  if (!value || /[\s\\]/.test(value)) return null;
  const scheme = /^([a-z][a-z0-9+.-]*):\/\//i.exec(value);
  if (scheme) {
    if (!SCHEMES.has(scheme[1]!.toLowerCase())) return null;
    try {
      const url = new URL(value);
      return url.hostname ? key(url.hostname, url.pathname) : null;
    } catch { return null; }
  }
  // Git reads a colon before the first slash as scp-like syntax.
  const scp = /^(?:[^@/:]+@)?([^@/:]+):(?!\/\/)(.+)$/.exec(value);
  return scp ? key(scp[1]!, scp[2]!) : null;
}

/** A repository as someone types it: a remote URL, HOST/PATH (github.com/acme/api) or an
 * OWNER/REPO on GitHub, or on the host `ownerRepository` names. */
export function repositoryArgument(value: string, ownerRepository: OwnerRepository = GITHUB_OWNER_REPOSITORY): RepositoryKey | null {
  const remote = repositoryKey(value);
  if (remote) return remote;
  const text = value.trim();
  // OWNER/REPO first: a git-mcp namespace may contain dots, as a host name does. GitHub owners never do.
  if (ownerRepository.pattern.test(text)) return key(ownerRepository.host, text);
  if (/^[^/\s:@]+\.[^/\s:@]+\/[^\s]+$/.test(text)) return key(text.slice(0, text.indexOf("/")), text.slice(text.indexOf("/")));
  return null;
}

/** A remote URL fit for a terminal: an http(s) URL loses any user name and password (tokens
 * live there), other URLs their password. Unparsable values are returned as they are. */
export function displayRemote(remote: string): string {
  const value = remote.trim();
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) return value;
  try {
    const url = new URL(value);
    if (/^https?:$/.test(url.protocol)) url.username = "";
    url.password = "";
    return url.href;
  } catch { return value; }
}

export type GitRemote = { name: string; url: string; key: RepositoryKey | null };
/** The fetch remotes of the git checkout in `cwd`, origin first; null outside a checkout. */
export async function gitRemotes(cwd = process.cwd()): Promise<GitRemote[] | null> {
  const result = await runProgram("git", ["remote", "-v"], { cwd, timeoutMs: 10_000 });
  if (!result) throw new CliError("git is not installed: pass the remote as a URL or OWNER/REPO.", 2);
  if (result.code !== 0) {
    if (/not a git repository/i.test(result.stderr)) return null;
    throw new CliError(`git remote -v failed${result.timedOut ? " (timed out)" : ""}: pass the remote as a URL or OWNER/REPO.`, 1);
  }
  const remotes: GitRemote[] = [];
  for (const line of result.stdout.split("\n")) {
    // NAME<TAB>URL (fetch), maybe followed by a partial-clone filter such as [blob:none].
    const match = /^(\S+)\t(.+?) \(fetch\)(?: \[[^\]]*\])?$/.exec(line);
    if (match && !remotes.some((remote) => remote.name === match[1])) remotes.push({ name: match[1]!, url: match[2]!, key: repositoryKey(match[2]!) });
  }
  return remotes.sort((a, b) => Number(b.name === "origin") - Number(a.name === "origin"));
}
