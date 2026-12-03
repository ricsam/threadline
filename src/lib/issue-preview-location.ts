import { isIssueId } from "../../shared/issue-references";

/** The fragment contains a workspace-local display number, never a database ID. */
export function issuePreviewNumber(hash: string): string | null {
  const match = /^#issue-([1-9]\d*)$/.exec(hash);
  return match && isIssueId(match[1]!) ? match[1]! : null;
}
