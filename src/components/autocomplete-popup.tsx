import { useCallback, useLayoutEffect, useRef, type ReactNode } from "react";
import { createDOMRange } from "@lexical/selection";
import type { LexicalEditor, TextNode } from "lexical";
import { placeMenu, tokenBox, type Box, type MenuSide, type TokenBox } from "../lib/autocomplete-placement";

/** Where a token is drawn, and the text control it is typed in. */
export type AutocompleteAnchor = { box: TokenBox; scope: Element };

/** Rich text: `start`–`end` are offsets into the joined text of adjacent
 * TextNodes, as returned by the trigger queries. Call inside an editor read. */
export function $textRunAnchor(editor: LexicalEditor, nodes: TextNode[], start: number, end: number): AutocompleteAnchor | null {
  const locate = (offset: number, isEnd: boolean) => {
    for (const node of nodes) {
      const size = node.getTextContentSize();
      if (offset < size || (isEnd && offset === size)) return { node, offset };
      offset -= size;
    }
    return null;
  };
  const from = locate(start, false);
  const to = locate(end, true);
  const scope = editor.getRootElement();
  const range = from && to && scope ? createDOMRange(editor, from.node, from.offset, to.node, to.offset) : null;
  const box = range && tokenBox(range.getClientRects());
  return box && scope ? { box, scope } : null;
}

// Everything that affects where the textarea wraps its text.
const mirrored = [
  "direction", "font-family", "font-size", "font-style", "font-variant", "font-weight", "font-stretch",
  "font-kerning", "font-feature-settings", "font-variation-settings", "line-height", "letter-spacing",
  "word-spacing", "text-indent", "text-transform", "text-align", "text-rendering", "tab-size",
  "white-space", "word-break", "overflow-wrap", "padding-top", "padding-right", "padding-bottom",
  "padding-left", "border-top-width", "border-right-width", "border-bottom-width", "border-left-width",
];

/** Markdown source: lay the text out in a hidden copy of the textarea, since a
 * textarea exposes no geometry for its characters. */
export function textareaAnchor(textarea: HTMLTextAreaElement, start: number, end: number): AutocompleteAnchor | null {
  const style = getComputedStyle(textarea);
  const mirror = document.createElement("div");
  for (const property of mirrored) mirror.style.setProperty(property, style.getPropertyValue(property));
  Object.assign(mirror.style, {
    // Fixed: never adds scrollable overflow to the page while measuring.
    position: "fixed", top: "0", left: "0", visibility: "hidden", pointerEvents: "none",
    boxSizing: "content-box", height: "auto", overflow: "hidden", borderStyle: "solid",
    // clientWidth excludes a scrollbar, which narrows the textarea's lines.
    width: `${textarea.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)}px`,
  });
  const value = textarea.value;
  const lineEnd = value.indexOf("\n", end);
  const token = document.createElement("span");
  token.textContent = value.slice(start, end);
  // The rest of the line decides where its last word wraps; later lines cannot matter.
  mirror.append(value.slice(0, start), token, value.slice(end, lineEnd < 0 ? undefined : lineEnd));
  document.body.append(mirror);
  try {
    const origin = mirror.getBoundingClientRect();
    const field = textarea.getBoundingClientRect();
    const x = field.left - origin.left - textarea.scrollLeft;
    const y = field.top - origin.top - textarea.scrollTop;
    const box = tokenBox(Array.from(token.getClientRects(), rect => new DOMRect(rect.x + x, rect.y + y, rect.width, rect.height)));
    return box && { box, scope: textarea };
  } finally {
    mirror.remove();
  }
}

/** The visible part of the viewport, which excludes an open on-screen keyboard. */
function viewportBox(margin: number): Box {
  const viewport = window.visualViewport;
  const left = viewport?.offsetLeft ?? 0;
  const top = viewport?.offsetTop ?? 0;
  return {
    left: left + margin,
    top: top + margin,
    right: left + (viewport?.width ?? window.innerWidth) - margin,
    bottom: top + (viewport?.height ?? window.innerHeight) - margin,
  };
}

/** The part of the viewport where content of `element` can be seen: inside
 * every clipping ancestor, such as a scrolled dialog or the textarea itself. */
function clipBox(element: Element): Box {
  const box = viewportBox(0);
  for (let node: Element | null = element; node && node !== document.body; node = node.parentElement) {
    const style = getComputedStyle(node);
    if (style.display === "contents" || style.overflowX === "visible" && style.overflowY === "visible") continue;
    const rect = node.getBoundingClientRect();
    box.left = Math.max(box.left, rect.left);
    box.top = Math.max(box.top, rect.top);
    box.right = Math.min(box.right, rect.right);
    box.bottom = Math.min(box.bottom, rect.bottom);
  }
  return box;
}

/** Scroll the active option into view inside the menu only. Element
 * scrollIntoView would also scroll the page and the editor's containers,
 * moving the text being typed away from the caret. */
function revealActive(menu: HTMLElement, header: HTMLElement | null) {
  const option = menu.querySelector<HTMLElement>('[role="option"][aria-selected="true"]');
  if (!option) return;
  const view = menu.getBoundingClientRect();
  const top = view.top + menu.clientTop + (header?.offsetHeight ?? 0);
  const bottom = view.top + menu.clientTop + menu.clientHeight;
  const rect = option.getBoundingClientRect();
  if (rect.top < top) menu.scrollTop -= top - rect.top;
  else if (rect.bottom > bottom) menu.scrollTop += rect.bottom - bottom;
}

/**
 * A completion menu floating at the token being typed. It is a manual popover
 * in the top layer: never clipped by dialogs or scroll containers, and never
 * resizing the editor. It stays a DOM descendant of the editor, so dialog focus
 * traps, outside-click dismissal and scroll locks treat it as inside the dialog.
 * Options must not take focus: the editor keeps it, using aria-activedescendant.
 */
export function AutocompletePopup({ className, help, anchor, children }: {
  className: string;
  help: ReactNode;
  /** Read whenever the menu is placed: on render, scroll and resize. */
  anchor: () => AutocompleteAnchor | null;
  children: ReactNode;
}) {
  const menu = useRef<HTMLDivElement>(null);
  const header = useRef<HTMLDivElement>(null);
  const read = useRef(anchor);
  read.current = anchor;
  const side = useRef<MenuSide>(undefined);
  const place = useCallback(() => {
    const element = menu.current;
    if (!element) return;
    const target = read.current();
    const clip = target && clipBox(target.scope);
    // Hide rather than detach from a token scrolled out of sight.
    if (!target || !clip || target.box.bottom <= clip.top || target.box.top >= clip.bottom || target.box.left > clip.right) {
      element.style.visibility = "hidden";
      return;
    }
    element.style.visibility = "";
    const placement = placeMenu({
      token: target.box,
      bounds: viewportBox(8),
      width: element.offsetWidth,
      contentHeight: element.scrollHeight + element.offsetHeight - element.clientHeight,
      side: side.current,
    });
    side.current = placement.side;
    element.dataset.side = placement.side;
    element.style.maxHeight = `${placement.maxHeight}px`;
    element.style.top = `${placement.top}px`;
    element.style.left = `${placement.left}px`;
    // Without popover support (Safari before 17), a transformed dialog is the
    // containing block of a fixed element: offset by where it actually landed.
    const actual = element.getBoundingClientRect();
    if (Math.abs(actual.top - placement.top) > 0.5 || Math.abs(actual.left - placement.left) > 0.5) {
      element.style.top = `${2 * placement.top - actual.top}px`;
      element.style.left = `${2 * placement.left - actual.left}px`;
    }
  }, []);
  useLayoutEffect(() => {
    const element = menu.current;
    if (!element) return;
    if (element.showPopover && !element.matches(":popover-open")) element.showPopover();
    const viewport = window.visualViewport;
    // Capture scrolling of any container, such as a dialog or the textarea.
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    viewport?.addEventListener("scroll", place);
    viewport?.addEventListener("resize", place);
    // Reflow of the editor, e.g. a resized textarea, moves the token.
    const observer = new ResizeObserver(place);
    if (element.parentElement) observer.observe(element.parentElement);
    return () => {
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
      viewport?.removeEventListener("scroll", place);
      viewport?.removeEventListener("resize", place);
      observer.disconnect();
      if (element.hidePopover && element.matches(":popover-open")) element.hidePopover();
    };
  }, [place]);
  // Each render can change the token (typing) or the menu's results.
  useLayoutEffect(() => {
    place();
    if (menu.current) revealActive(menu.current, header.current);
  });
  return <div ref={menu} popover="manual" className={`autocomplete-popup ${className}`}
    // Keep focus and the caret in the editor, including on the help text or
    // scrollbar. Not pointerdown: WebKit then drops the click of a touch tap.
    onMouseDown={event => event.preventDefault()}>
    <div ref={header} className="autocomplete-help">{help}</div>
    {children}
  </div>;
}
