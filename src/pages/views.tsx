import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link, Navigate, useLocation, useNavigate, useParams } from "react-router-dom";
import { Columns3, GitBranch, Table2, Plus } from "lucide-react";
import type { ViewSummary } from "../../shared/views";
import { api, message } from "../lib/api";
import { defaultIssueFilters, normalizeIssueFilters } from "../lib/issue-filters";
import { useWorkspace, workspacePath } from "../lib/workspace";
import { Button, ErrorNotice, Loading, Modal } from "../components/ui/primitives";
import { ViewActionsMenu, ViewVisibility } from "../components/view-actions";
import "./views.css";

const SavedBoardPage = lazy(() => import("./personal-boards").then(module => ({ default: module.SavedBoardPage })));
const TableViewPage = lazy(() => import("./issues").then(module => ({ default: module.IssuesPage })));
const DependencyCanvasPage = lazy(() => import("./dependency-canvas").then(module => ({ default: module.DependencyCanvasPage })));
type CreateSeed = { create?: boolean; kind?: ViewSummary["kind"]; filters?: unknown; search?: string };

export function ViewsPage() {
  const { workspace } = useWorkspace();
  return workspace ? <ViewsList key={workspace.id} slug={workspace.slug} /> : <p>Select a workspace to view saved views.</p>;
}
function ViewsList({ slug }: { slug: string }) {
  const location = useLocation();
  const navigate = useNavigate();
  const [seed, setSeed] = useState<CreateSeed | null>(location.state as CreateSeed | null);
  const [views, setViews] = useState<ViewSummary[]>([]);
  const [canCreateShared, setCanCreateShared] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [creating, setCreating] = useState(!!seed?.create);
  const [name, setName] = useState("");
  const [kind, setKind] = useState<ViewSummary["kind"]>(seed?.kind ?? "board");
  const [visibility, setVisibility] = useState<ViewSummary["visibility"]>("private");
  const [filter, setFilter] = useState<"all" | "private" | "workspace">("all");
  const [busy, setBusy] = useState(false);
  const alive = useRef(true);
  const grid = useRef<HTMLDivElement>(null);
  const createTrigger = useRef<HTMLButtonElement>(null);
  // A tile that leaves the list takes its menu with it: focus a neighbouring tile's menu instead.
  const focusAfterRemoval = useRef<string | null>(null);
  useLayoutEffect(() => {
    const next = focusAfterRemoval.current;
    if (next === null) return;
    focusAfterRemoval.current = null;
    const target = next ? grid.current?.querySelector<HTMLElement>(`[data-view-id="${CSS.escape(next)}"] .action-menu-trigger`) : null;
    (target ?? createTrigger.current)?.focus({ preventScroll: true });
  }, [views]);
  const load = useCallback(async () => {
    setError("");
    try {
      const data = await api<{ views: ViewSummary[]; canCreateShared: boolean }>("/api/views", { headers: { "X-Workspace-Slug": slug } });
      if (!alive.current) return;
      setViews(data.views); setCanCreateShared(data.canCreateShared); setLoaded(true);
    } catch (cause) { if (alive.current) { setError(message(cause)); setLoaded(true); } }
  }, [slug]);
  useEffect(() => { alive.current = true; void load(); return () => { alive.current = false; }; }, [load]);
  async function create() {
    if (busy || !loaded || !name.trim() || (visibility === "workspace" && !canCreateShared)) return;
    setBusy(true); setError("");
    try {
      const { view } = await api<{ view: ViewSummary }>("/api/views", {
        headers: { "X-Workspace-Slug": slug }, method: "POST", body: JSON.stringify({
          name: name.trim(), kind, visibility,
          ...(kind !== "canvas" ? { filters: seed?.create ? normalizeIssueFilters(seed.filters) : defaultIssueFilters, search: seed?.search ?? "" } : {}),
        }),
      });
      if (alive.current) navigate(workspacePath(slug, `/views/${encodeURIComponent(view.id)}`));
    } catch (cause) { if (alive.current) setError(message(cause)); }
    finally { if (alive.current) setBusy(false); }
  }
  const visible = views.filter(view => filter === "all" || view.visibility === filter);
  function leaving(id: string) {
    const index = visible.findIndex(item => item.id === id);
    focusAfterRemoval.current = (visible[index + 1] ?? visible[index - 1])?.id ?? "";
  }
  function changed(next: ViewSummary) {
    // Making a view private (or shared) can move it out of the filtered list.
    if (filter !== "all" && next.visibility !== filter) leaving(next.id);
    setViews(current => current.map(item => item.id === next.id ? next : item));
  }
  function deleted(view: ViewSummary) {
    leaving(view.id);
    setViews(current => current.filter(item => item.id !== view.id));
  }
  return <section className="views-page">
    <header className="views-heading">
      <div><h1>Views</h1><p className="muted">Organize issues in tables, boards, and dependency canvases. Keep a view private or share it with your workspace.</p></div>
      <Button ref={createTrigger} disabled={!loaded} onClick={() => { setSeed(null); setName(""); setKind("board"); setVisibility("private"); setError(""); setCreating(true); }}><Plus size={16} />Create view</Button>
    </header>
    <div className="views-toolbar"><label>Show<select aria-label="Show views" value={filter} onChange={event => setFilter(event.target.value as typeof filter)}>
      <option value="all">All views</option><option value="private">Private views</option><option value="workspace">Shared views</option>
    </select></label><Button variant="secondary" onClick={() => void load()}>Refresh views</Button></div>
    <ErrorNotice error={error} />
    {!loaded ? <Loading /> : <div className="views-grid" ref={grid}>
      {visible.map(view => <article className="view-tile" key={view.id} data-view-id={view.id}>
        <span className="view-kind">{view.kind === "table" ? <Table2 size={22} /> : view.kind === "board" ? <Columns3 size={22} /> : <GitBranch size={22} />}{view.kind === "table" ? "Table" : view.kind === "board" ? "Board" : "Canvas"}</span>
        {/* The title link covers the whole tile; the menu sits above it, after it in tab order. */}
        <h2><Link className="view-tile-link" to={workspacePath(slug, `/views/${encodeURIComponent(view.id)}`)}>{view.name}</Link></h2>
        <ViewVisibility view={view} /><span className="view-open" aria-hidden="true">Open view →</span>
        <ViewActionsMenu view={view} slug={slug} label={`Actions for ${view.name}`} triggerClassName="view-tile-menu"
          onChanged={changed} onDeleted={deleted} />
      </article>)}
      {!visible.length && !error && <div className="views-empty"><h2>No {filter === "all" ? "" : filter === "private" ? "private " : "shared "}views yet</h2><p>Create a table, board, or canvas to organize work. Shared views only show issues each member can access.</p></div>}
    </div>}
    <Modal title="Create view" open={creating} onOpenChange={open => { if (!busy) setCreating(open); }}>
      <form className="form-stack" onSubmit={event => { event.preventDefault(); void create(); }}>
        <label>View name<input autoFocus maxLength={100} value={name} disabled={busy} onChange={event => setName(event.target.value)} /></label>
        <label>View type<select aria-label="View type" value={kind} disabled={busy} onChange={event => setKind(event.target.value as ViewSummary["kind"])}><option value="table">Table</option><option value="board">Board</option><option value="canvas">Dependency canvas</option></select></label>
        <label>Visibility<select aria-label="Visibility" value={visibility} disabled={busy} onChange={event => setVisibility(event.target.value as ViewSummary["visibility"])}><option value="private">Private — only you</option><option value="workspace" disabled={!canCreateShared}>Shared — workspace</option></select></label>
        <p className="muted">{visibility === "private" ? "Only you can access this view. You can share it later if your workspace permissions allow."
          : "Workspace view permissions control who can read or edit this view. Sharing does not grant access to its issues."} {kind === "table" ? "Dynamically shows accessible workspace issues matching its saved filters and search. Sort and column preferences stay personal to this view." : kind === "board" ? "Starts empty; add issues after creating the view." : "Add root issues to include their accessible dependency chains."}</p>
        <ErrorNotice error={error} />
        <div className="form-actions"><Button type="button" variant="secondary" disabled={busy} onClick={() => setCreating(false)}>Cancel</Button><Button disabled={busy || !loaded || !name.trim()}>{busy ? "Creating…" : "Create view"}</Button></div>
      </form>
    </Modal>
  </section>;
}

export function ViewPage() {
  const { workspace } = useWorkspace();
  const { viewId } = useParams();
  return workspace && viewId ? <ResolvedView key={`${workspace.id}:${viewId}`} slug={workspace.slug} id={viewId} /> : <p>Select a view.</p>;
}
function ResolvedView({ slug, id }: { slug: string; id: string }) {
  const [view, setView] = useState<ViewSummary | null>(null);
  const [version, setVersion] = useState(0);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    setError("");
    void api<{ view: ViewSummary }>(`/api/views/${encodeURIComponent(id)}`, { headers: { "X-Workspace-Slug": slug } })
      .then(data => { if (active) setView(data.view); }).catch(cause => { if (active) setError(message(cause)); });
    return () => { active = false; };
  }, [slug, id, attempt]);
  if (!view) return error ? <section><h1>View unavailable</h1><ErrorNotice error={error} /><Button onClick={() => setAttempt(value => value + 1)}>Retry</Button> <Link className="link" to={workspacePath(slug, "/views")}>Back to views</Link></section> : <Loading />;
  // A metadata write changes the content revision; remount a clean adapter so a
  // stale autosave queue cannot rename the view or overwrite its new revision.
  const changed = (next: ViewSummary) => { setView(next); setVersion(value => value + 1); };
  return <Suspense fallback={<Loading />}>{view.kind === "table"
    ? <TableViewPage key={version} savedView={view} onViewChanged={changed} />
    : view.kind === "board"
      ? <SavedBoardPage key={version} view={view} onViewChanged={changed} />
      : <DependencyCanvasPage key={version} view={view} onViewChanged={changed} />}</Suspense>;
}

/** Board IDs survive migration. The legacy singleton canvas has no URL ID. */
export function LegacyViewRedirect() {
  const { workspace } = useWorkspace();
  const { boardId } = useParams();
  const location = useLocation();
  return workspace ? <Navigate replace to={workspacePath(workspace.slug, boardId ? `/views/${encodeURIComponent(boardId)}` : "/views")} state={location.state} /> : <Navigate replace to="/workspaces" />;
}
