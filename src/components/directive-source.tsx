import { useLayoutEffect, useMemo, useRef, type RefObject } from "react";
import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import { findIgnoredDirectives, ignoredDirectiveReason, type DirectiveNode } from "../../shared/markdown-directives";
import { directiveMarks } from "./directive-markdown";

const parser = unified().use(remarkParse).use(remarkGfm);

/** Keep a native textarea for selection, IME, undo, and autocomplete. The inert
 * backdrop colors keywords without inserting any markup into the source. */
export function DirectiveSource({ value, onChange, placeholder, source, autoGrow = false }: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  source: RefObject<HTMLTextAreaElement | null>;
  autoGrow?: boolean;
}) {
  useLayoutEffect(() => {
    const textarea = source.current;
    if (!autoGrow || !textarea) return;
    const resize = () => {
      textarea.style.height = "auto";
      textarea.style.height = `${textarea.scrollHeight}px`;
    };
    resize();
    // Reflow wrapped lines after rotation or a change in available width.
    let width = textarea.clientWidth;
    const observer = new ResizeObserver(() => {
      if (textarea.clientWidth === width) return;
      width = textarea.clientWidth;
      resize();
    });
    observer.observe(textarea);
    return () => {
      observer.disconnect();
      textarea.style.removeProperty("height");
    };
  }, [autoGrow, source, value]);
  const backdrop = useRef<HTMLDivElement>(null);
  const parts = useMemo(() => {
    const tree = parser.parse(value) as DirectiveNode;
    const spans = directiveMarks(tree).flatMap(match => {
      const start = match.node.position?.start.offset, end = match.node.position?.end.offset;
      // Entity/escape decoding can change offsets. Don't guess and color the
      // wrong source characters; preview/write still highlight decoded prose.
      if (start === undefined || end === undefined || value.slice(start, end) !== match.node.value) return [];
      return [{ start: start + match.start, end: start + match.end, className: match.className }];
    }).sort((a, b) => a.start - b.start);
    const result = [];
    let offset = 0;
    for (const span of spans) {
      result.push(value.slice(offset, span.start));
      result.push(<mark className={span.className} key={span.start}>{value.slice(span.start, span.end)}</mark>);
      offset = span.end;
    }
    result.push(value.slice(offset), "\n");
    return result;
  }, [value]);
  return <div className="editor-source-container">
    <div className="editor-source-backdrop" aria-hidden="true" ref={backdrop}>{parts}</div>
    <textarea
      ref={source}
      aria-label="Markdown source"
      className="editor-source"
      value={value}
      onChange={event => onChange(event.target.value)}
      onScroll={event => {
        if (backdrop.current) {
          backdrop.current.scrollTop = event.currentTarget.scrollTop;
          backdrop.current.scrollLeft = event.currentTarget.scrollLeft;
        }
      }}
      placeholder={placeholder}
    />
  </div>;
}

/** Names the directive-like lines an open HTML element hides, in every editor
 * mode: the rich-text surface shows raw HTML as literal blocks and cannot tell. */
export function IgnoredDirectivesNotice({ value }: { value: string }) {
  const ignored = useMemo(() => value.includes("<") ? findIgnoredDirectives(parser.parse(value) as DirectiveNode) : [], [value]);
  if (!ignored.length) return null;
  return <div className="editor-warning" role="status">
    {ignored.length === 1 ? "This directive has no effect:" : `These ${ignored.length} directives have no effect:`}
    <ul>
      {ignored.map((item, index) => <li key={index}>
        <code>{item.text}</code>{item.line === undefined ? "" : ` (line ${item.line})`}. {ignoredDirectiveReason(item).replace(/^Ignored: /, "It is ")}
      </li>)}
    </ul>
  </div>;
}
