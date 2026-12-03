export type GitHubPullReference = { repository: string; number: number };

/** Accept only canonical GitHub PR URLs, never arbitrary hosts or API paths. */
export function githubPullReference(value: string): GitHubPullReference | null {
  const match = /^https:\/\/github\.com\/([a-z0-9][a-z0-9-]{0,38})\/([a-z0-9_.-]{1,100})\/pull\/([1-9][0-9]*)\/?$/i.exec(value);
  if (!match || [".", ".."].includes(match[2]!)) return null;
  const number = Number(match[3]);
  return Number.isSafeInteger(number) ? { repository: `${match[1]}/${match[2]}`.toLowerCase(), number } : null;
}
