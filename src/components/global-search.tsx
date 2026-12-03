import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Link, useNavigate } from "react-router-dom";
import { Bell, ChartNoAxesCombined, CircleCheck, CircleDot, CircleSlash, Columns3, Folder, GitBranch, LayoutGrid, List, LoaderCircle, LockKeyhole, MessageSquare, Plus, Search, Settings, Table2, X } from "lucide-react";
import type { IssueSearchResult } from "../../shared/types";
import type { ViewSummary } from "../../shared/views";
import { canCreateIssues } from "../../shared/access";
import { api, message } from "../lib/api";
import { canCreateInWorkspace, issuePath, projectPath, useWorkspace, workspacePath } from "../lib/workspace";
import { useIssueCreation } from "../lib/issue-creation";
import { searchShortcutLabel, useGlobalSearchShortcut } from "../lib/issue-shortcuts";
import "./global-search.css";

type IssueResults = { query: string; issues: IssueSearchResult[]; hasMore: boolean; error?: string };
type Item = { key: string; group: string; to?: string; run?: () => void; content: ReactNode };

const RECENT_LIMIT = 8;
const ISSUE_LIMIT = 20;
const OTHER_LIMIT = 5;

const words = (query: string) => [...new Set(query.toLocaleLowerCase().split(/\s+/).filter(Boolean))];
const matchesAll = (text: string, terms: string[]) => { const lower = text.toLocaleLowerCase(); return terms.every(term => lower.includes(term)); };

/** Marks every occurrence of the search words, case-insensitively. */
function Highlight({ text, terms }: { text: string; terms: string[] }) {
  if (!terms.length || !text) return <>{text}</>;
  const lower = text.toLocaleLowerCase();
  const marked = new Array<boolean>(text.length).fill(false);
  for (const term of terms) {
    for (let index = lower.indexOf(term); index >= 0; index = lower.indexOf(term, index + term.length)) marked.fill(true, index, index + term.length);
  }
  const parts: ReactNode[] = [];
  let start = 0;
  for (let index = 1; index <= text.length; index++) {
    if (index < text.length && marked[index] === marked[start]) continue;
    const part = text.slice(start, index);
    parts.push(marked[start] ? <mark key={start}>{part}</mark> : part);
    start = index;
  }
  return <>{parts}</>;
}

function StateIcon({ issue }: { issue: IssueSearchResult }) {
  if (issue.state === "draft") return <LockKeyhole size={15} className="global-search-state draft" aria-label="Draft" />;
  if (issue.state === "closed") {
    const reason = issue.closeReason ?? "completed";
    const Icon = reason === "completed" ? CircleCheck : CircleSlash;
    return <Icon size={15} className={`global-search-state closed close-${reason}`} aria-label="Closed" />;
  }
  return <CircleDot size={15} className="global-search-state open" aria-label="Open" />;
}

// The same icons as the views page.
const viewIcons = { board: Columns3, canvas: GitBranch, table: Table2 } as const;

const GlobalSearchContext = createContext<(() => void) | null>(null);
/** Opens the global search; null outside a workspace. */
export const useOpenGlobalSearch = () => useContext(GlobalSearchContext);

/** Owns the global search of the selected workspace and its ⌘K / Ctrl+K shortcut. */
export function GlobalSearchProvider({ children }: { children: ReactNode }) {
  const { workspace } = useWorkspace();
  const [open, setOpen] = useState(false);
  const toggle = useCallback(() => setOpen(current => !current), []);
  const show = useCallback(() => setOpen(true), []);
  useGlobalSearchShortcut(toggle, !!workspace);
  return <GlobalSearchContext.Provider value={workspace ? show : null}>
    {children}
    {workspace && <GlobalSearch open={open} onOpenChange={setOpen} />}
  </GlobalSearchContext.Provider>;
}

/**
 * The workspace's global search (⌘K / Ctrl+K): issues by number, title, body
 * and comments from the server, plus projects, views and pages from what the
 * client already knows. Arrow keys move, Enter opens and ⌘/Ctrl+Enter opens a
 * link in a new tab.
 */
export function GlobalSearch({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { workspace, projects } = useWorkspace();
  const createIssue = useIssueCreation();
  const navigate = useNavigate();
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const pending = useRef<(() => void) | null>(null);
  const [query, setQuery] = useState("");
  const [issues, setIssues] = useState<IssueResults | null>(null);
  const [views, setViews] = useState<ViewSummary[]>([]);
  const [active, setActive] = useState(0);
  const slug = workspace?.slug ?? "";
  const trimmed = query.trim();
  const terms = useMemo(() => words(trimmed), [trimmed]);

  // Views can change anywhere; read them again each time search opens.
  useEffect(() => {
    if (!open || !slug) return;
    const controller = new AbortController();
    void api<{ views: ViewSummary[] }>("/api/views", { signal: controller.signal })
      .then(result => setViews(result.views)).catch(() => { /* Views are optional results. */ });
    return () => controller.abort();
  }, [open, slug]);

  useEffect(() => {
    if (!open || !slug) return;
    const controller = new AbortController();
    const limit = trimmed ? ISSUE_LIMIT : RECENT_LIMIT;
    const timer = window.setTimeout(() => {
      void api<{ issues: IssueSearchResult[]; hasMore: boolean }>(`/api/issues/search?q=${encodeURIComponent(trimmed)}&limit=${limit}`, { signal: controller.signal })
        .then(result => setIssues({ query: trimmed, ...result }))
        .catch(error => { if (error?.name !== "AbortError") setIssues({ query: trimmed, issues: [], hasMore: false, error: message(error) }); });
    }, trimmed ? 150 : 0);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [open, slug, trimmed]);

  const projectNames = useMemo(() => new Map(projects.map(project => [project.id, project.name])), [projects]);
  const close = () => onOpenChange(false);

  const items = useMemo(() => {
    if (!workspace) return [];
    const result: Item[] = [];
    const issueGroup = trimmed ? "Issues" : "Recently updated issues";
    // Until the server answers, keep only earlier results that still match what is typed.
    const current = issues?.query === trimmed ? issues.issues
      : (issues?.issues ?? []).filter(issue => matchesAll(`${issue.title} ${issue.snippet} !${issue.number}`, terms));
    for (const issue of current) {
      const project = issue.projectId ? projectNames.get(issue.projectId) : undefined;
      result.push({
        key: `issue:${issue.id}`, group: issueGroup, to: issuePath({ workspaceSlug: workspace.slug, number: issue.number }),
        content: <>
          <StateIcon issue={issue} />
          <span className="global-search-text">
            <span className="global-search-title">
              <strong><Highlight text={issue.title} terms={terms} /></strong>
              <span className="global-search-meta">!{issue.number}{project ? ` · ${project}` : ""}</span>
            </span>
            {issue.snippet && <span className="global-search-snippet">
              {issue.match?.source === "comment" && <span className="global-search-source"><MessageSquare size={12} aria-hidden="true" />Comment</span>}
              <Highlight text={issue.snippet} terms={terms} />
            </span>}
          </span>
        </>,
      });
    }
    if (!trimmed) return result;
    const matchingProjects = projects.filter(project => matchesAll(`${project.name} ${project.slug}`, terms))
      .sort((a, b) => Number(!!a.archivedAt) - Number(!!b.archivedAt) || a.name.localeCompare(b.name)).slice(0, OTHER_LIMIT);
    for (const project of matchingProjects) result.push({
      key: `project:${project.id}`, group: "Projects", to: projectPath(project),
      content: <>
        <Folder size={15} aria-hidden="true" />
        <span className="global-search-text"><span className="global-search-title">
          <strong><Highlight text={project.name} terms={terms} /></strong>
          <span className="global-search-meta">{project.archivedAt ? "Archived · " : ""}{project.openCount} open</span>
        </span></span>
      </>,
    });
    for (const view of views.filter(view => matchesAll(view.name, terms)).slice(0, OTHER_LIMIT)) {
      const Icon = viewIcons[view.kind];
      result.push({
        key: `view:${view.id}`, group: "Views", to: workspacePath(workspace.slug, `/views/${encodeURIComponent(view.id)}`),
        content: <>
          <Icon size={15} aria-hidden="true" />
          <span className="global-search-text"><span className="global-search-title">
            <strong><Highlight text={view.name} terms={terms} /></strong>
            <span className="global-search-meta">{view.kind[0]!.toUpperCase() + view.kind.slice(1)}{view.visibility === "private" ? " · Private" : ""}</span>
          </span></span>
        </>,
      });
    }
    const pages: { label: string; icon: typeof List; to?: string; run?: () => void }[] = [
      { label: "All issues", icon: List, to: workspacePath(workspace.slug, "/issues") },
      { label: "Views", icon: Columns3, to: workspacePath(workspace.slug, "/views") },
      { label: "All projects", icon: LayoutGrid, to: workspacePath(workspace.slug) },
      { label: "Statistics", icon: ChartNoAxesCombined, to: workspacePath(workspace.slug, "/statistics") },
      { label: "Notifications", icon: Bell, to: "/notifications" },
      ...(workspace.canManage ? [{ label: "Workspace settings", icon: Settings, to: workspacePath(workspace.slug, "/settings") }] : []),
      ...(canCreateInWorkspace(workspace) || projects.some(project => canCreateIssues(project.access) && !project.archivedAt)
        ? [{ label: "Create issue", icon: Plus, run: createIssue }] : []),
    ];
    for (const page of pages.filter(page => matchesAll(page.label, terms))) {
      const Icon = page.icon;
      result.push({
        key: `page:${page.label}`, group: "Go to", to: page.to, run: page.run,
        content: <><Icon size={15} aria-hidden="true" /><span className="global-search-text"><span className="global-search-title"><strong><Highlight text={page.label} terms={terms} /></strong></span></span></>,
      });
    }
    // The few matching projects and views come before the long issue list, except
    // when the query is an issue number.
    const order = /^!?\d+$/.test(trimmed) ? ["Issues", "Projects", "Views", "Go to"] : ["Projects", "Views", "Issues", "Go to"];
    return result.sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group));
  }, [workspace, issues, projects, views, trimmed, terms, projectNames, createIssue]);

  // Run a chosen action once this dialog has unmounted, so it may open another dialog.
  useEffect(() => {
    if (open || !pending.current) return;
    const timer = window.setTimeout(() => {
      const run = pending.current;
      pending.current = null;
      run?.();
    });
    return () => window.clearTimeout(timer);
  }, [open]);

  // A new result list starts at its first item.
  useEffect(() => setActive(0), [items.length, trimmed]);
  useEffect(() => {
    list.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  function activate(item: Item, newTab: boolean) {
    if (item.to && newTab) { window.open(item.to, "_blank", "noopener"); return; }
    // Actions such as Create issue open their own dialog once this one has closed.
    if (item.run) pending.current = item.run;
    close();
    if (!item.run && item.to) navigate(item.to);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (items.length) setActive(current => (current + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      const item = items[active];
      if (item && !event.repeat) activate(item, event.metaKey || event.ctrlKey);
    }
  }

  function onLinkClick(event: MouseEvent<HTMLAnchorElement>, item: Item) {
    // Let the browser handle new tabs and windows; an ordinary click navigates here.
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    activate(item, false);
  }

  const loading = open && issues?.query !== trimmed;
  const groups: { name: string; items: { item: Item; index: number }[] }[] = [];
  items.forEach((item, index) => {
    const group = groups.at(-1)?.name === item.group ? groups.at(-1)! : (groups.push({ name: item.group, items: [] }), groups.at(-1)!);
    group.items.push({ item, index });
  });
  const optionId = (index: number) => `${id}-option-${index}`;
  const status = loading ? "Searching…" : issues?.error ? issues.error
    : items.length ? `${items.length} result${items.length === 1 ? "" : "s"}.` : trimmed ? "No results." : "No issues yet.";

  return <Dialog.Root open={open} onOpenChange={onOpenChange}>
    <Dialog.Portal>
      <Dialog.Overlay className="dialog-overlay global-search-overlay" />
      <Dialog.Content className="global-search" aria-modal="true" aria-describedby={`${id}-help`}
        onOpenAutoFocus={event => { event.preventDefault(); input.current?.focus(); input.current?.select(); }}
        onCloseAutoFocus={event => { if (pending.current) event.preventDefault(); }}>
        <Dialog.Title className="sr-only">Search</Dialog.Title>
        <div className="global-search-field">
          {loading ? <LoaderCircle size={18} className="animate-spin" aria-hidden="true" /> : <Search size={18} aria-hidden="true" />}
          <input ref={input} type="text" role="combobox" aria-expanded="true" aria-autocomplete="list" aria-controls={`${id}-list`}
            aria-activedescendant={items[active] ? optionId(active) : undefined} aria-label="Search issues, projects, views and pages"
            placeholder="Search issues, projects and views…" autoComplete="off" spellCheck={false} enterKeyHint="go"
            value={query} onChange={event => setQuery(event.target.value)} onKeyDown={onKeyDown} />
          <Dialog.Close className="global-search-close" aria-label="Close search">
            <kbd aria-hidden="true">Esc</kbd><X size={18} aria-hidden="true" />
          </Dialog.Close>
        </div>
        <div ref={list} id={`${id}-list`} role="listbox" aria-label="Search results" className="global-search-results">
          {groups.map(group => <div key={group.name} role="group" aria-labelledby={`${id}-group-${group.name}`} className="global-search-group">
            <div id={`${id}-group-${group.name}`} className="global-search-group-label" role="presentation">{group.name}</div>
            {group.items.map(({ item, index }) => {
              const props = {
                id: optionId(index), role: "option", "aria-selected": index === active, "data-index": index,
                className: `global-search-option${index === active ? " is-active" : ""}`,
                onMouseMove: () => { if (index !== active) setActive(index); },
              };
              return item.to
                ? <Link key={item.key} {...props} to={item.to} tabIndex={-1} data-issue-hover-card="off" onClick={event => onLinkClick(event, item)}>{item.content}</Link>
                : <div key={item.key} {...props} onClick={() => activate(item, false)}>{item.content}</div>;
            })}
          </div>)}
          {!items.length && !loading && <p className="global-search-empty">{issues?.error ? issues.error : trimmed ? <>No results for “{trimmed}”.</> : "No issues yet."}</p>}
          {issues?.hasMore && !loading && trimmed && <p className="global-search-more">Showing the best {issues.issues.length} issues. Add words to narrow the search.</p>}
        </div>
        <div id={`${id}-help`} className="global-search-help">
          <span><kbd>↑</kbd><kbd>↓</kbd> to move</span><span><kbd>Enter</kbd> to open</span>
          <span className="global-search-help-newtab"><kbd>{searchShortcutLabel().modifier}Enter</kbd> new tab</span>
          <span className="sr-only" role="status" aria-live="polite">{status}</span>
        </div>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}
