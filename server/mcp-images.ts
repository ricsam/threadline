import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import type { IssueDetail } from "../shared/types";

export type McpIssueImage = {
  attachmentId: string;
  name: string;
  url: string;
  alt: string;
  source: "body" | "comment";
  commentId?: string;
};

const parser = unified().use(remarkParse).use(remarkGfm);
const unsafeCharacters = /[\\\u0000-\u001f\u007f-\u009f]/;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Node = {
  type: string;
  url?: string;
  alt?: string | null;
  identifier?: string;
  children?: Node[];
};

function* walk(node: Node): Generator<Node> {
  yield node;
  for (const child of node.children ?? []) yield* walk(child);
}

function identifier(value: string): string {
  return value.replace(/[\t\n\r ]+/g, " ").trim().toUpperCase();
}

function attachment(value: string, origin: string, workspaceSlug: string) {
  // Check before URL parsing: WHATWG URLs otherwise silently strip controls and
  // normalize backslashes/dot segments. Markdown escapes/entities are already
  // decoded by remark; filename percent escapes are decoded exactly once below.
  if (unsafeCharacters.test(value)) return;
  const authority = /^(?:https?:)?\/\/([^/?#]*)/i.exec(value)?.[1];
  if (authority?.includes("@")) return;
  const rawPath = /^(?:https?:\/\/[^/?#]+|\/\/[^/?#]+)?(\/[^?#]*)(?:[?#]|$)/i.exec(value)?.[1];
  const parts = rawPath?.match(/^\/api\/uploads\/([^/]+)\/([^/]+)$/);
  if (!parts) return;
  try {
    const parsed = new URL(value, origin);
    if (!["http:", "https:"].includes(parsed.protocol) || parsed.origin !== origin || parsed.username || parsed.password) return;
    const query = [...parsed.searchParams];
    if (query.length && (query.length !== 1 || query[0]![0] !== "workspace" || query[0]![1] !== workspaceSlug)) return;
    const attachmentId = decodeURIComponent(parts[1]!).toLowerCase();
    const name = decodeURIComponent(parts[2]!);
    if (!uuid.test(attachmentId) || !name || name === "." || name === ".." || name.includes("/") || unsafeCharacters.test(name)) return;
    return {
      attachmentId,
      name,
      url: `${origin}/api/uploads/${attachmentId}/${encodeURIComponent(name)}?workspace=${encodeURIComponent(workspaceSlug)}`,
    };
  } catch {
    // Malformed URLs and percent-encoded UTF-8 are not attachment references.
    return;
  }
}

/** Discover references only; callers authorize the issue and attachment reads. */
export function* issueImageReferences(
  detail: Pick<IssueDetail, "issue" | "comments">,
  baseUrl: string,
  workspaceSlug: string,
): Generator<McpIssueImage> {
  let origin: string;
  try {
    const base = new URL(baseUrl);
    if (!["http:", "https:"].includes(base.protocol)) return;
    origin = base.origin;
  } catch { return; }

  function* sourceImages(body: string, source: "body" | "comment", commentId?: string): Generator<McpIssueImage> {
    const tree = parser.parse(body);
    const definitions = new Map<string, string>();
    for (const node of walk(tree)) {
      if (node.type !== "definition" || node.identifier === undefined || node.url === undefined) continue;
      const key = identifier(node.identifier);
      if (!definitions.has(key)) definitions.set(key, node.url);
    }
    const seen = new Set<string>();
    for (const node of walk(tree)) {
      const value = node.type === "image" ? node.url
        : node.type === "imageReference" && node.identifier !== undefined ? definitions.get(identifier(node.identifier)) : undefined;
      if (value === undefined) continue;
      const image = attachment(value, origin, workspaceSlug);
      if (!image || seen.has(image.attachmentId)) continue;
      seen.add(image.attachmentId);
      yield { ...image, alt: node.alt ?? "", source, ...(commentId === undefined ? {} : { commentId }) };
    }
  }

  yield* sourceImages(detail.issue.body, "body");
  // Deliberately do not preparse comments or impose a metadata-summary limit:
  // callers may stop early or search every current source for one attachment.
  for (const comment of detail.comments) yield* sourceImages(comment.body, "comment", comment.id);
}
