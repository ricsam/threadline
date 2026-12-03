import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import type { User } from "./types";
import { titleHeading } from "./issue-content";

let parser: ReturnType<typeof createParser> | undefined;
function createParser() {
  return unified().use(remarkParse).use(remarkGfm);
}

/** Only the dedicated scheme and a complete UUID identify a user. */
export function mentionUserId(url: string): string | null {
  return /^mention:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.exec(url)?.[1]?.toLowerCase() ?? null;
}

export function mentionMarkdown(user: Pick<User, "id" | "name">): string {
  const name = user.name.replace(/[\r\n]+/g, " ").replace(/([\\`*{}\[\]()#+.!_<>~|&])/g, "\\$1");
  return `[@${name}](mention:${user.id})`;
}

/** The most text that may come before the mentions of a mention line. */
export const MENTION_PREFIX_MAX_LENGTH = 200;

type MentionUser = Pick<User, "id" | "name">;
const uniqueUsers = (users: MentionUser[]) => users.filter((user, index) => users.findIndex((other) => other.id === user.id) === index);

/** The paragraph that mentioning teammates adds to an issue: just the mentions,
 * separated by spaces, or text such as "Implemented by:" followed by the
 * mentions separated by commas. The text is Markdown, kept on one line. */
export function mentionLine(users: MentionUser[], prefix = ""): string {
  const text = prefix.trim();
  const mentions = uniqueUsers(users).map(mentionMarkdown);
  return text ? `${text} ${mentions.join(", ")}` : mentions.join(" ");
}

/** Why `prefix` cannot introduce the mention line for `users`, or "" when it can.
 * The line must stay one paragraph in which every mention remains a mention.
 * Without users yet, the text is checked in front of a stand-in mention. */
export function mentionPrefixProblem(prefix: string, users: MentionUser[]): string {
  const text = prefix.trim();
  if (!text) return "";
  if (/[\r\n]/.test(text)) return "Keep the text before the mentions on one line.";
  if (text.length > MENTION_PREFIX_MAX_LENGTH) return `Use at most ${MENTION_PREFIX_MAX_LENGTH} characters before the mentions.`;
  const mentioning = users.length ? users : [{ id: "00000000-0000-4000-8000-000000000000", name: "teammate" }];
  const line = mentionLine(mentioning, text);
  const blocks = (parser ??= createParser()).parse(line).children;
  if (blocks.length !== 1 || blocks[0]!.type !== "paragraph")
    return "The text before the mentions must be ordinary text: it can't start a heading, list, quote, table, code block or HTML.";
  const mentioned = new Set(extractMentionUserIds(line));
  if (!mentioning.every((user) => mentioned.has(user.id)))
    return "The text before the mentions leaves a code span or link open, which would hide the mentions. Close it or remove it.";
  return "";
}

/** Trimmed source lines of the document's paragraphs, where a mention line counts as present. */
function paragraphLines(markdown: string): Set<string> {
  type Node = { type: string; children?: Node[]; position?: { start: { offset?: number }; end: { offset?: number } } };
  const lines = new Set<string>();
  const walk = (node: Node) => {
    const { start, end } = node.position ?? { start: {}, end: {} };
    if (node.type === "paragraph" && start.offset !== undefined && end.offset !== undefined) {
      for (const line of markdown.slice(start.offset, end.offset).split(/\r?\n/)) lines.add(line.trim());
      return;
    }
    for (const child of node.children ?? []) walk(child);
  };
  walk((parser ??= createParser()).parse(markdown) as Node);
  return lines;
}

/** Add body mentions without rewriting existing Markdown or comment tags.
 *
 * Without `prefix`, only users the body does not mention yet are added. With
 * text such as "Implemented by:", one line names every user in the given order,
 * including users the body already mentions, because the text says something
 * about all of them; a body that already has that exact line is unchanged. */
export function appendIssueMentions(body: string, title: string, users: MentionUser[], prefix = ""): string {
  const problem = mentionPrefixProblem(prefix, users);
  if (problem) throw new Error(problem);
  const existing = new Set(extractMentionUserIds(body));
  const prefixed = !!prefix.trim();
  let paragraph: string;
  if (prefixed) {
    if (!users.length) return body;
    paragraph = mentionLine(users, prefix);
    if (paragraphLines(body).has(paragraph)) return body;
    for (const user of users) existing.add(user.id);
  } else {
    const missing = users.filter((user) => {
      if (existing.has(user.id)) return false;
      existing.add(user.id);
      return true;
    });
    if (!missing.length) return body;
    paragraph = mentionLine(missing);
  }
  const appended = `${body}\n\n${paragraph}\n`;
  const containsAll = (value: string) => {
    const parsed = new Set(extractMentionUserIds(value));
    return [...existing].every((id) => parsed.has(id)) && (!prefixed || paragraphLines(value).has(paragraph));
  };
  if (containsAll(appended)) return appended;
  // Unclosed fences/HTML can swallow a trailing paragraph. Insert after a
  // leading ATX heading when safe; otherwise prefix the stored title and tags.
  // Every original byte survives and the stored title remains unchanged.
  const heading = /^(?:[ \t]*\r?\n)* {0,3}#{1,6}[ \t]+[^\r\n]*(?:\r?\n|$)/.exec(body);
  if (heading) {
    const inserted = `${heading[0]}\n\n${paragraph}\n\n${body.slice(heading[0].length)}`;
    if (containsAll(inserted)) return inserted;
  }
  return `${titleHeading(title)}\n\n${paragraph}\n\n${body}`;
}

/** Parse links, including references, rather than matching examples inside code. */
export function extractMentionUserIds(markdown: string): string[] {
  const tree = (parser ??= createParser()).parse(markdown);
  const definitions = new Map<string, string>();
  type Node = { type: string; url?: string; identifier?: string; children?: Node[] };
  const walk = (node: Node, visit: (node: Node) => void) => {
    visit(node);
    for (const child of node.children ?? []) walk(child, visit);
  };
  walk(tree, (node) => {
    if (node.type === "definition" && !definitions.has(node.identifier!))
      definitions.set(node.identifier!, node.url!);
  });
  const ids = new Set<string>();
  walk(tree, (node) => {
    const url = node.type === "link" ? node.url : node.type === "linkReference" ? definitions.get(node.identifier!) : undefined;
    const id = url === undefined ? null : mentionUserId(url);
    if (id) ids.add(id);
  });
  return [...ids].sort();
}
