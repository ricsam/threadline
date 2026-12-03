import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import { HTTPException } from "hono/http-exception";
import { HASHTAG_EXCLUDED_NODES, matchHashtags } from "../shared/hashtag-matches";

const parser = unified().use(remarkParse).use(remarkGfm);
type Node = { type: string; value?: string; children?: Node[]; position?: { start: { offset?: number }; end: { offset?: number } } };
const textContent = (node: Node): string => node.value ?? (node.children ?? []).map(textContent).join("");
/** Remove only prose hashtag source spans. Never reserialize Markdown: directives,
 * links, fences, attachments and unrelated bytes must remain intact. */
export function removeAutomationTags(body: string, tags: string[]) {
  const wanted = new Set(tags), removals: { start: number; end: number }[] = [];
  const walk = (node: Node) => {
    if (HASHTAG_EXCLUDED_NODES.has(node.type)) return;
    if (node.type === "text" && node.value) {
      const matches = matchHashtags(node.value).filter((m) => wanted.has(m.label));
      if (!matches.length) return;
      const start = node.position?.start.offset, end = node.position?.end.offset;
      if (start === undefined || end === undefined) throw new Error("Missing Markdown source position");
      const raw = body.slice(start, end), spans: { start: number; end: number }[] = [];
      let rendered = "";
      // Decode Markdown escapes and character references with the same parser.
      // A prefix prevents standalone #/* tokens from becoming block markup.
      for (let i = 0; i < raw.length;) {
        const token = /^(?:\\[!"#$%&'()*+,\-./:;<=>?@[\]\\^_`{|}~]|&(?:#[xX][0-9a-fA-F]{1,6}|#\d{1,7}|[A-Za-z][A-Za-z0-9]{1,31});|\r\n)/.exec(raw.slice(i))?.[0] ?? raw[i]!;
        const decoded = token === "\r\n" ? "\n" : token.length > 1 ? textContent(parser.parse(`x${token}`)).slice(1) : token;
        rendered += decoded;
        for (let j = 0; j < decoded.length; j++) spans.push({ start: start + i, end: start + i + token.length });
        i += token.length;
      }
      if (rendered !== node.value) throw new HTTPException(400, { message: "Cannot safely remove tags from this Markdown; edit the issue manually" });
      for (const match of matches) removals.push({ start: spans[match.start]!.start, end: spans[match.end - 1]!.end });
    }
    for (const child of node.children ?? []) walk(child);
  };
  walk(parser.parse(body));
  for (const span of removals.sort((a, b) => b.start - a.start)) body = body.slice(0, span.start) + body.slice(span.end);
  return body;
}
