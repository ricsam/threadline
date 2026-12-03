import { deriveIssueTitle, titleHeading } from "./issue-content";
import { extractIssueLabels } from "./labels";
import { extractMentionUserIds } from "./mentions";
import {
  appendIssueDependencies, extractDependencyNumbers, scanDependencyDirectives,
  type DependencyContext, type DependencyReference, type DependencyScan,
} from "./issue-dependencies";
import type { DirectiveNode as Node } from "./markdown-directives";

/** The Markdown cannot be edited automatically without changing anything else. */
export class DependencyEditError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DependencyEditError";
  }
}

type Located = { reference: DependencyReference; start: number; end: number };
type Run = { refs: Located[]; separators: string[]; start: number; end: number };
type Edit = { start: number; end: number; text: string; lines?: boolean };
/** tidy also deletes items and label lines left over; bare never touches whitespace. */
type Mode = "tidy" | "minimal" | "bare";

// Separators within one inline list: `!1 !2`, `!1, !2`, `!1 and !2`, `!1, and !2`.
const separatorPattern = /^(?:[ \t]*[,;][ \t]*(?:and[ \t]+)?|[ \t]+(?:(?:and|&)[ \t]+)?)$/i;
const andSeparator = /(?:^|[\s,])(?:and|&)[ \t]*$/i;
// A line that is nothing but a directive label once its references are gone.
const labelPattern = /^[ \t]*([*_~]{0,3})[ \t]*(?:depends[ \t]+on|dependencies|child-issues|blocked[ \t]+by|blockers)[ \t]*:?[ \t]*([*_~]{0,3})[ \t]*:?[ \t]*[.;,]?[ \t\r]*$/i;
const labelOnly = (text: string) => {
  const match = labelPattern.exec(text);
  return !!match && match[1] === [...match[2]!].reverse().join("");
};
// What may remain of a list item that only listed removed references.
const trivialRest = /^[\s,.;:&()*_~\-–—]*(?:and[\s,.;:&()*_~\-–—]*)?$/i;
// Tidy mode may also drop a short description, but never links, images, code, HTML, tags or mentions.
const proseRest = (text: string) => /^[^[\]<>`#@|\\=]*$/.test(text) && !text.includes("://");
const referenceBoundary = /^(?![\p{L}\p{N}\p{M}_-]|\.\d)/u;
// appendIssueDependencies separates a directive inserted above unfinished Markdown with this.
const insertedBarrier = "<!-- -->";

const position = (node: Node) => {
  const start = node.position?.start.offset, end = node.position?.end.offset;
  return start === undefined || end === undefined ? null : { start, end };
};
const singleLine = (node: Node) => !!node.position && node.position.start.line === node.position.end.line;
const lineStart = (text: string, offset: number) => text.lastIndexOf("\n", offset - 1) + 1;
const lineEnd = (text: string, offset: number) => {
  const index = text.indexOf("\n", offset);
  return index === -1 ? text.length : index;
};
const blank = (text: string) => /^[ \t\r]*$/.test(text);

/** Every occurrence of a literal token, skipping numeric prefixes such as `!12` in `!123`. */
function occurrences(text: string, token: string, numeric: boolean): number[] {
  const found: number[] = [];
  for (let index = text.indexOf(token); index !== -1; index = text.indexOf(token, index + token.length)) {
    if (!numeric || referenceBoundary.test(text.slice(index + token.length, index + token.length + 2))) found.push(index);
  }
  return found;
}

/** Map a token inside a text node's value onto its Markdown source. Escapes and
 * entities can make value and source differ; refuse rather than guess. */
function literal(markdown: string, node: Node, local: number, token: string, numeric: boolean): number | null {
  const range = position(node);
  if (!range || node.value === undefined) return null;
  const inValue = occurrences(node.value, token, numeric);
  const inSource = occurrences(markdown.slice(range.start, range.end), token, numeric);
  const index = inValue.indexOf(local);
  return index === -1 || inValue.length !== inSource.length ? null : range.start + inSource[index]!;
}

/** Emphasis around nothing but a reference belongs to it: `**!12**`. */
function widen(markdown: string, located: Located): Located {
  let { start, end } = located;
  while (start > 0 && /[*_~]/.test(markdown[start - 1]!) && markdown[end] === markdown[start - 1]) { start--; end++; }
  return { ...located, start, end };
}

/** Source range of a reference: `!12`, a Markdown/autolink to the issue, or a bare issue URL. */
function locate(markdown: string, reference: DependencyReference): Located | null {
  const { projection, index, length } = reference;
  const { segments, links, value: raw } = projection.raw;
  const url = projection.urls.find((item) => index >= item.start && index < item.end);
  if (url) {
    const segment = segments.find((item) => url.rawStart >= item.start && url.rawEnd <= item.end);
    const start = segment && literal(markdown, segment.node, url.rawStart - segment.start, raw.slice(url.rawStart, url.rawEnd), false);
    return start == null ? null : widen(markdown, { reference, start, end: start + url.url.length });
  }
  let offset = index;
  for (const item of projection.urls) if (item.end <= index) offset += item.rawEnd - item.rawStart - (item.end - item.start);
  const link = links.find((item) => offset >= item.start && offset < item.end);
  if (link) {
    const range = position(link.node);
    return range && widen(markdown, { reference, ...range });
  }
  const segment = segments.find((item) => offset >= item.start && offset + length <= item.end);
  const start = segment && literal(markdown, segment.node, offset - segment.start, raw.slice(offset, offset + length), true);
  if (start == null) return null;
  // `\!12` is the same reference: its escape goes with it.
  return widen(markdown, { reference, start: markdown[start - 1] === "\\" ? start - 1 : start, end: start + length });
}

/** Group one line's references into inline lists joined only by separators. */
function runs(markdown: string, located: Located[]): Run[] {
  const result: Run[] = [];
  for (const ref of [...located].sort((a, b) => a.start - b.start)) {
    const run = result.at(-1);
    if (run && ref.start === run.refs.at(-1)!.start) continue;
    if (run && ref.start >= run.end && separatorPattern.test(markdown.slice(run.end, ref.start))) {
      run.separators.push(markdown.slice(run.end, ref.start));
      run.refs.push(ref);
      run.end = ref.end;
    } else result.push({ refs: [ref], separators: [], start: ref.start, end: ref.end });
  }
  return result;
}

/** Join kept references with their original separators; a final `and` stays final. */
function joinKept(markdown: string, run: Run, kept: number[]): string {
  const final = run.separators.at(-1) ?? ", ";
  return kept.map((index, position) => {
    const text = markdown.slice(run.refs[index]!.start, run.refs[index]!.end);
    if (!position) return text;
    if (position < kept.length - 1) return run.separators[kept[position - 1]!]! + text;
    // Two remaining references read `!1 and !2`, not `!1, and !2`.
    return (kept.length === 2 ? final.replace(/^[ \t]*,[ \t]*(?=and\b)/i, " ") : final) + text;
  }).join("");
}

/** Append references to an inline list in its own style: `!1, !2 and !3` + `!4` → `!1, !2, !3 and !4`. */
function extendRun(markdown: string, run: Run, additions: string[]): string {
  const texts = [...run.refs.map((ref) => markdown.slice(ref.start, ref.end)), ...additions];
  const final = run.separators.at(-1);
  const list = run.separators.find((separator) => !andSeparator.test(separator)) ?? ", ";
  const separators = final !== undefined && andSeparator.test(final)
    ? [...run.separators.slice(0, -1), ...Array<string>(texts.length - 1 - run.separators.length).fill(list), final]
    : [...run.separators, ...Array<string>(additions.length).fill(list)];
  return texts.map((text, index) => (index ? separators[index - 1]! : "") + text).join("");
}

/** Apply non-overlapping edits. Where whole lines went, collapse the blank lines
 * left behind and never leave blank lines at the start or end. */
function apply(markdown: string, edits: Edit[]): string | null {
  const sorted = [...edits].sort((a, b) => b.start - a.start || b.end - a.end);
  for (let i = 1; i < sorted.length; i++) if (sorted[i]!.end > sorted[i - 1]!.start) return null;
  const eol = markdown.includes("\r\n") ? "\r\n" : "\n";
  let text = markdown;
  const junctions: number[] = [];
  for (const edit of sorted) {
    text = text.slice(0, edit.start) + edit.text + text.slice(edit.end);
    const delta = edit.text.length - (edit.end - edit.start);
    for (let i = 0; i < junctions.length; i++) if (junctions[i]! >= edit.end) junctions[i] = junctions[i]! + delta;
    if (edit.lines) junctions.push(edit.start);
  }
  for (const junction of junctions.sort((a, b) => b - a)) {
    let start = junction, end = junction;
    while (start > 0 && /[ \t\r\n]/.test(text[start - 1]!)) start--;
    while (end < text.length && /[ \t\r\n]/.test(text[end]!)) end++;
    if (end === text.length) { text = text.slice(0, start); continue; }
    if (start === 0) { text = text.slice(lineStart(text, end)); continue; }
    // Keep the previous line's text and the next line's indentation.
    const from = text.indexOf("\n", start), to = lineStart(text, end);
    if (from === -1 || from >= to) continue;
    if (text.slice(from, to).split("\n").length > 3) text = text.slice(0, from + 1) + eol + text.slice(to);
  }
  return text;
}

/** Delete the whole source lines of a node that has its lines to itself. */
function deleteLines(markdown: string, start: number, end: number): Edit | null {
  const from = lineStart(markdown, start), to = lineEnd(markdown, end);
  if (!blank(markdown.slice(from, start)) || !blank(markdown.slice(end, to))) return null;
  return { start: from, end: Math.min(to + 1, markdown.length), text: "", lines: true };
}

function sameValues<T>(left: T[], right: T[]) {
  const a = [...new Set(left)].sort(), b = [...new Set(right)].sort();
  return a.length === b.length && a.every((value, index) => value === b[index]);
}
/** An edit may change dependencies only as requested: never tags, mentions or the title. */
function preserves(original: string, edited: string, expected: number[], context: DependencyContext, body: boolean) {
  return sameValues(extractDependencyNumbers(edited, context), expected)
    && sameValues(extractIssueLabels(edited), extractIssueLabels(original))
    && sameValues(extractMentionUserIds(edited), extractMentionUserIds(original))
    && (!body || (!!edited.trim() && deriveIssueTitle(edited) === deriveIssueTitle(original)));
}

function locateAll(markdown: string, references: DependencyReference[]): Located[] | null {
  const located: Located[] = [];
  for (const reference of references) {
    const found = locate(markdown, reference);
    if (!found) return null;
    located.push(found);
  }
  return located;
}

/** Plan one removal attempt; null when this mode cannot edit safely. */
function removal(markdown: string, scan: DependencyScan, remove: Set<number>, mode: Mode): string | null {
  const located: Located[] = [];
  for (const reference of scan.references) {
    const found = locate(markdown, reference);
    if (found) located.push(found);
    else if (remove.has(reference.number)) return null;
  }
  const removed = (ref: Located) => remove.has(ref.reference.number);
  const byLine = new Map<Node, Map<number, Located[]>>();
  for (const ref of located) {
    const lines = byLine.get(ref.reference.block) ?? new Map<number, Located[]>();
    lines.set(ref.reference.line, [...(lines.get(ref.reference.line) ?? []), ref]);
    byLine.set(ref.reference.block, lines);
  }
  const blockRuns = new Map([...byLine].map(([block, lines]) => [block, [...lines.values()].flatMap((refs) => runs(markdown, refs))]));
  // Source text of [start,end) without its removed inline lists.
  const without = (start: number, end: number, groups: Run[]) => {
    let text = "", last = start;
    for (const run of [...groups].sort((a, b) => a.start - b.start)) {
      if (run.start < start || run.end > end || !run.refs.some(removed)) continue;
      text += markdown.slice(last, run.start);
      last = run.end;
    }
    return text + markdown.slice(last, end);
  };
  const edits: Edit[] = [];
  const deletedItems = new Set<Node>();
  // Whole list items that listed only removed references.
  for (const [block, groups] of blockRuns) {
    const refs = groups.flatMap((run) => run.refs);
    const item = refs[0]!.reference.item;
    if (!item || refs[0]!.reference.cell || !refs.some(removed)) continue;
    const range = position(block)!;
    const rest = without(range.start, range.end, groups);
    const allRemoved = refs.every(removed);
    const simple = item.children?.length === 1 && item.children[0] === block && block.type === "paragraph" && singleLine(item);
    if (simple && allRemoved && (trivialRest.test(rest) || mode === "tidy" && (proseRest(rest) || labelOnly(rest)))) {
      const itemRange = position(item);
      const edit = itemRange && deleteLines(markdown, itemRange.start, itemRange.end);
      if (edit) { edits.push(edit); deletedItems.add(item); continue; }
    }
    // Never leave an empty item, which could turn a label above it into a heading.
    if (allRemoved && trivialRest.test(rest)) return null;
  }
  // Ordered lists keep their start number when their first item goes.
  const renumber = (node: Node) => {
    const items = node.type === "list" ? node.children ?? [] : [];
    const first = items.find((item) => !deletedItems.has(item));
    const { start, ordered } = node as Node & { start?: number | null; ordered?: boolean };
    const range = first && first !== items[0] && ordered && start != null ? position(first) : null;
    const marker = range && /^\d{1,9}/.exec(markdown.slice(range.start));
    if (range && marker) edits.push({ start: range.start, end: range.start + marker[0].length, text: String(start) });
    for (const child of node.children ?? []) renumber(child);
  };
  if (deletedItems.size) renumber(scan.tree);
  for (const groups of blockRuns.values()) {
    const item = groups[0]!.refs[0]!.reference.item;
    if (item && deletedItems.has(item)) continue;
    for (const run of groups) {
      const kept = run.refs.flatMap((ref, index) => removed(ref) ? [] : [index]);
      if (kept.length === run.refs.length) continue;
      if (kept.length) { edits.push({ start: run.start, end: run.end, text: joinKept(markdown, run, kept) }); continue; }
      let start = run.start, end = run.end;
      if (mode !== "bare") {
        // Remove one neighbouring space with the list: `on !1 for` → `on for`, `on !1.` → `on.`
        const before = markdown.slice(lineStart(markdown, start), start), after = markdown.slice(end, lineEnd(markdown, end));
        if (!before.trim() || /^[ \t]/.test(after)) end += /^[ \t]*/.exec(after)![0].length;
        else start -= /[ \t]*$/.exec(before)![0].length;
      }
      edits.push({ start, end, text: "" });
    }
  }
  if (mode === "tidy") {
    // A top-level label line left with nothing to label disappears as well.
    for (const keyword of scan.keywords) {
      const block = keyword.block, range = position(block);
      if (block.type !== "paragraph" || keyword.item || keyword.cell || !range) continue;
      const own = located.filter((ref) => ref.reference.block === block && ref.reference.line === keyword.line && ref.reference.kind === "keyword");
      const lists = scan.lists.filter((entry) => entry.header === keyword).map((entry) => entry.list);
      if (!lists.every((list) => (list.children ?? []).every((item) => deletedItems.has(item)))) continue;
      if (!(own.length ? own.every(removed) : lists.length)) continue;
      // A list inherits only from its label paragraph's last line.
      const anchor = own.length ? own[0]!.start : range.end;
      const from = lineStart(markdown, anchor), to = lineEnd(markdown, anchor);
      if (from < lineStart(markdown, range.start) || own.some((ref) => ref.start < from || ref.end > to)) continue;
      if (!labelOnly(without(from, to, blockRuns.get(block) ?? []))) continue;
      const deletion = deleteLines(markdown, from, to);
      if (!deletion) continue;
      for (let i = edits.length - 1; i >= 0; i--) if (edits[i]!.start >= from && edits[i]!.end <= to) edits.splice(i, 1);
      edits.push(deletion);
      // The barrier the fallback append inserted below its directive is no longer needed.
      const siblings = scan.tree.children ?? [], next = siblings[siblings.indexOf(block) + 1];
      const nextRange = next && position(next);
      if (singleLine(block) && next?.type === "html" && next.value?.trim() === insertedBarrier && nextRange) {
        const barrier = deleteLines(markdown, nextRange.start, nextRange.end);
        if (barrier) edits.push(barrier);
      }
    }
  }
  return apply(markdown, edits);
}

/** Remove references to the given workspace issue numbers from every dependency
 * directive in this Markdown, keeping all other text, references, tags and mentions.
 * References in examples (code, quotes, HTML) are not dependencies and stay. Pass
 * the issue title for bodies: they keep their title and never become empty.
 * Throws DependencyEditError when no edit can be verified. */
export function removeIssueDependencies(markdown: string, numbers: Iterable<number>, context: DependencyContext, title?: string): string {
  const remove = new Set(numbers);
  const before = extractDependencyNumbers(markdown, context);
  if (!before.some((number) => remove.has(number))) return markdown;
  const expected = before.filter((number) => !remove.has(number));
  const scan = scanDependencyDirectives(markdown, context);
  for (const mode of ["tidy", "minimal", "bare"] as const) {
    const edited = removal(markdown, scan, remove, mode);
    if (edited === null) continue;
    const candidates = title === undefined ? [edited] : [edited, `${titleHeading(title)}\n\n${edited}`];
    const result = candidates.find((candidate) => preserves(markdown, candidate, expected, context, title !== undefined));
    if (result !== undefined) return result;
  }
  const listed = before.filter((number) => remove.has(number)).map((number) => `!${number}`).join(", ");
  throw new DependencyEditError(`The dependency on ${listed} is written in a form that cannot be removed automatically`);
}

/** The last directive a new reference can join: a top-level label line such as
 * `Depends on: !1, !2`, or a simple list under a label. */
function extendDirective(markdown: string, scan: DependencyScan, additions: string[]): string | null {
  const eol = markdown.includes("\r\n") ? "\r\n" : "\n";
  const candidates: { at: number; edit: Edit }[] = [];
  for (const keyword of scan.keywords) {
    const block = keyword.block;
    if (block.type !== "paragraph" || keyword.item || keyword.cell || !singleLine(block)) continue;
    const located = locateAll(markdown, scan.references.filter((reference) => reference.block === block && reference.kind === "keyword"));
    const groups = located && runs(markdown, located);
    if (groups?.length !== 1) continue;
    const run = groups[0]!, range = position(block)!;
    if (!labelOnly(markdown.slice(range.start, run.start) + markdown.slice(run.end, range.end))) continue;
    candidates.push({ at: run.end, edit: { start: run.start, end: run.end, text: extendRun(markdown, run, additions) } });
  }
  for (const { header, list } of scan.lists) {
    const items = list.children ?? [];
    const last = items.at(-1), paragraph = last?.children?.[0];
    if (header.item || header.cell || !last || !paragraph) continue;
    if (!items.every((item) => item.children?.length === 1 && item.children[0]!.type === "paragraph" && singleLine(item))) continue;
    if (!scan.references.some((reference) => reference.item && items.includes(reference.item))) continue;
    const item = position(last), content = position(paragraph);
    if (!item || !content) continue;
    const prefix = /^([ \t]*)(?:([-+*])|(\d{1,9})([.)]))([ \t]+)(\[[ xX]\][ \t]+)?$/.exec(markdown.slice(lineStart(markdown, item.start), content.start));
    if (!prefix) continue;
    const [, indent, bullet, number, delimiter, space, task] = prefix;
    const lines = additions.map((addition, index) => `${eol}${indent}${bullet ?? `${Number(number) + index + 1}${delimiter}`}${space}${task ? "[ ] " : ""}${addition}`);
    candidates.push({ at: item.end, edit: { start: item.end, end: item.end, text: lines.join("") } });
  }
  const best = candidates.sort((a, b) => b.at - a.at)[0];
  return best ? apply(markdown, [best.edit]) : null;
}

/** Add dependencies on workspace issue numbers. References join the body's last
 * simple directive (an inline `Depends on: !1, !2` line or a list under a label) in
 * its own style; otherwise a `Depends on:` paragraph is appended. Numbers already
 * declared in the body or comments are skipped. Title, tags, mentions and all
 * other text are preserved. */
export function addIssueDependencies(
  body: string,
  title: string,
  numbers: number[],
  context: DependencyContext,
  commentNumbers: Iterable<number> = [],
): string {
  if (numbers.some((number) => !Number.isSafeInteger(number) || number < 1))
    throw new Error("Dependencies require positive workspace-local issue numbers");
  const bodyNumbers = extractDependencyNumbers(body, context);
  const existing = new Set([...bodyNumbers, ...commentNumbers]);
  const missing = [...new Set(numbers)].filter((number) => !existing.has(number));
  if (!missing.length) return body;
  const extended = extendDirective(body, scanDependencyDirectives(body, context), missing.map((number) => `!${number}`));
  if (extended !== null && preserves(body, extended, [...bodyNumbers, ...missing], context, true)) return extended;
  return appendIssueDependencies(body, title, missing, context, commentNumbers);
}
