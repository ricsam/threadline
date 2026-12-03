import { useMemo, useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Archive, ArrowDown, ArrowUp, ArrowUpDown, ArrowUpRight, FolderKanban, LayoutGrid, Plus, Search, SearchX, Table2 } from "lucide-react";
import type { Project } from "../../shared/types";
import { permissionLabel } from "../../shared/access";
import { api, message } from "../lib/api";
import { useWorkspace, workspacePath, projectPath, canCreateProjectsInWorkspace } from "../lib/workspace";
import { usePinnedProjects } from "../lib/pinned-projects";
import { loadProjectsLayout, saveProjectsLayout } from "../lib/project-view-preferences";
import {
  defaultProjectSort, filterAndSortProjects, formatProjectSort, nextProjectSort, parseProjectShow, parseProjectSort,
  projectOwners, projectSortOptions, type ProjectShowFilter, type ProjectSort, type ProjectSortKey, type ProjectsLayout,
} from "../lib/project-list";
import { Button, ErrorNotice, Modal } from "../components/ui/primitives";
import { PinProjectButton } from "../components/pinned-projects";
import { ProjectAccessSummary } from "../components/project-access";
import "./projects.css";

const showOptions: { value: ProjectShowFilter; label: string }[] = [
  { value: "all", label: "All projects" },
  { value: "pinned", label: "Pinned" },
  { value: "mine", label: "I own or edit" },
  { value: "unfinished", label: "With unfinished board issues" },
];

function ProjectDate({ value }: { value: string | null }) {
  if (!value) return <span className="muted">—</span>;
  const date = new Date(value);
  return <time dateTime={value} title={date.toLocaleString()}>{date.toLocaleDateString()}</time>;
}

function ProjectCard({ project, tone }: { project: Project; tone: number }) {
  return <div className="project-card-wrapper">
    <Link to={projectPath(project)} className={`project-card${project.archivedAt ? " is-archived" : ""}`}>
      <div className="card-top">
        <span className={`project-icon tone-${tone}`}>
          {project.archivedAt ? <Archive size={21} /> : <FolderKanban size={21} />}
        </span>
        {project.archivedAt ? <span className="tag">Archived</span> : <ArrowUpRight size={18} className="muted" />}
      </div>
      <h2>{project.name}</h2>
      <p className="project-description">{project.description || "A fresh space for your team’s next idea."}</p>
      <ProjectAccessSummary project={project} compact />
      <footer>
        <span>{project.archivedAt ? `Archived ${new Date(project.archivedAt).toLocaleDateString()}` : `${project.openCount} unfinished on board`}</span>
        <span>{project.issueCount} total</span>
      </footer>
    </Link>
    <PinProjectButton project={project} />
  </div>;
}

function ProjectTable({ projects, tones, sort, archivedView, onSort }: {
  projects: Project[]; tones: Map<string, number>; sort: ProjectSort; archivedView: boolean; onSort: (key: ProjectSortKey) => void;
}) {
  const heading = (key: ProjectSortKey, label: string, className?: string) => <th scope="col" className={className}
    aria-sort={sort.key === key ? (sort.direction === "asc" ? "ascending" : "descending") : "none"}>
    <button type="button" className="column-sort" onClick={() => onSort(key)}>
      {label}{sort.key !== key ? <ArrowUpDown size={13} aria-hidden="true" /> : sort.direction === "asc" ? <ArrowUp size={13} aria-hidden="true" /> : <ArrowDown size={13} aria-hidden="true" />}
    </button>
  </th>;
  return <div className="project-table-scroll" tabIndex={0} role="region" aria-label="Projects table">
    <table className={`project-table${archivedView ? " has-archived-column" : ""}`}>
      <caption className="sr-only">Projects. Use the column headings to sort, and the search field and filters above the table to narrow the list.</caption>
      <colgroup>
        <col className="project-name-column" /><col className="project-owner-column" /><col className="project-access-column" />
        <col className="project-count-column" /><col className="project-count-column" /><col className="project-date-column" />
        <col className="project-date-column" />{archivedView && <col className="project-date-column" />}<col className="project-pin-column" />
      </colgroup>
      <thead><tr>
        {heading("name", "Project")}
        <th scope="col">Owner</th>
        <th scope="col">Your access</th>
        {heading("open", "Unfinished", "is-numeric")}
        {heading("issues", "Issues", "is-numeric")}
        {heading("activity", "Last activity")}
        {heading("created", "Created")}
        {archivedView && <th scope="col">Archived</th>}
        <th scope="col"><span className="sr-only">Pin</span></th>
      </tr></thead>
      <tbody>{projects.map(project => <tr key={project.id} className={`project-row${project.archivedAt ? " is-archived" : ""}`}>
        <td>
          <div className="project-row-name">
            <span className={`project-icon tone-${tones.get(project.id) ?? 0}`} aria-hidden="true">
              {project.archivedAt ? <Archive size={15} /> : <FolderKanban size={15} />}
            </span>
            <div>
              <Link className="project-row-link" to={projectPath(project)}><strong>{project.name}</strong></Link>
              {project.description && <p className="project-row-description muted">{project.description}</p>}
            </div>
          </div>
        </td>
        <td>
          {project.owner ? project.owner.name : <span className="muted">No owner</span>}
          {project.editors.length > 0 && <small className="project-row-sub muted" title={project.editors.map(editor => editor.name).join(", ")}>
            {project.editors.length} {project.editors.length === 1 ? "editor" : "editors"}
          </small>}
        </td>
        <td>
          <span className="tag">{permissionLabel(project.access)}</span>
          {project.projectRole && <small className="project-row-sub muted">{project.projectRole === "owner" ? "Owner" : "Editor"}</small>}
        </td>
        <td className="is-numeric">{project.openCount}</td>
        <td className="is-numeric">{project.issueCount}</td>
        <td><ProjectDate value={project.lastIssueUpdatedAt} /></td>
        <td><ProjectDate value={project.createdAt} /></td>
        {archivedView && <td><ProjectDate value={project.archivedAt} /></td>}
        <td className="project-row-pin"><PinProjectButton project={project} /></td>
      </tr>)}</tbody>
    </table>
  </div>;
}

export function ProjectsPage() {
  const { projects, refresh, workspace, user } = useWorkspace();
  const { projectIds: pinnedIds } = usePinnedProjects();
  const canCreate = canCreateProjectsInWorkspace(workspace);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [layout, setLayout] = useState<ProjectsLayout>(() => loadProjectsLayout(user.id, workspace?.id ?? ""));
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const archivedView = params.get("view") === "archived";
  const search = params.get("q") ?? "";
  const owner = params.get("owner") ?? "";
  const show = parseProjectShow(params.get("show"));
  const sort = parseProjectSort(params.get("sort"));
  const active = projects.filter((p) => !p.archivedAt);
  const archived = projects.filter((p) => p.archivedAt);
  const shown = archivedView ? archived : active;
  const visible = useMemo(() => filterAndSortProjects(shown, { search, owner, show, sort }, pinnedIds), [shown, search, owner, show, sort, pinnedIds]);
  // Icon colours follow a project's place in the workspace, not its place in the filtered list.
  const tones = useMemo(() => new Map(projects.map((p, i) => [p.id, i % 3])), [projects]);
  const owners = projectOwners(projects, user.id);
  if (owner && owner !== "none" && !owners.some(o => o.id === owner)) owners.push({ id: owner, name: "Unknown owner" });
  const filtering = !!search.trim() || !!owner || show !== "all";

  /** Search, filters and sort live in the URL so they survive a refresh and can be shared. */
  function update(changes: Record<string, string | null>) {
    setParams((current) => {
      const next = new URLSearchParams(current);
      for (const [key, value] of Object.entries(changes)) if (value) next.set(key, value); else next.delete(key);
      return next;
    }, { replace: true });
  }
  const changeSort = (next: ProjectSort) => update({ sort: formatProjectSort(next) === formatProjectSort(defaultProjectSort) ? null : formatProjectSort(next) });
  const clearFilters = () => update({ q: null, owner: null, show: null });
  function statusPath(archivedStatus: boolean) {
    const next = new URLSearchParams(params);
    if (archivedStatus) next.set("view", "archived"); else next.delete("view");
    const query = next.toString();
    return workspacePath(workspace!.slug, `/projects${query ? `?${query}` : ""}`);
  }
  function changeLayout(next: ProjectsLayout) {
    setLayout(next);
    saveProjectsLayout(user.id, workspace?.id ?? "", next);
  }
  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!canCreate) return;
    setBusy(true);
    setError("");
    try {
      const { project } = await api<{ project: Project }>("/api/projects", {
        method: "POST",
        body: JSON.stringify(Object.fromEntries(new FormData(e.currentTarget))),
      });
      await refresh();
      setOpen(false);
      navigate(projectPath(project));
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <header className="page-heading">
        <div>
          <h1>
            {archivedView ? "Archived projects" : "Projects"}{" "}
            <span className="count">{shown.length}</span>
          </h1>
          <p className="muted">
            {archivedView
              ? "Read-only projects kept for reference. Restore one to work in it again."
              : "Big ideas, organized into the next small steps."}
          </p>
        </div>
        <Button disabled={!canCreate}
          onClick={() => {
            setError("");
            setOpen(true);
          }}
        >
          <Plus size={16} />
          Create project
        </Button>
      </header>
      {projects.length > 0 && (
        <div className="projects-toolbar">
          {(archived.length > 0 || archivedView) && (
            <nav className="view-toggle" aria-label="Project status">
              <Link className={!archivedView ? "active" : ""} aria-current={!archivedView ? "page" : undefined} to={statusPath(false)}>
                <FolderKanban size={15} />
                Active <span className="toggle-count">{active.length}</span>
              </Link>
              <Link className={archivedView ? "active" : ""} aria-current={archivedView ? "page" : undefined} to={statusPath(true)}>
                <Archive size={15} />
                Archived <span className="toggle-count">{archived.length}</span>
              </Link>
            </nav>
          )}
          <div className="search-field">
            <Search size={16} />
            <input type="search" aria-label="Search projects" placeholder="Search projects…" value={search}
              onChange={(event) => update({ q: event.target.value || null })}
              onKeyDown={(event) => { if (event.key === "Escape" && search) { event.preventDefault(); update({ q: null }); } }} />
          </div>
          <div className="projects-toolbar-controls">
            <select aria-label="Filter by owner" value={owner} onChange={(event) => update({ owner: event.target.value || null })}>
              <option value="">Any owner</option>
              {owners.map(o => <option key={o.id} value={o.id}>{o.id === user.id ? `${o.name} (you)` : o.name}</option>)}
              <option value="none">No owner</option>
            </select>
            <select aria-label="Show projects" value={show} onChange={(event) => update({ show: event.target.value === "all" ? null : event.target.value })}>
              {showOptions.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
            <select aria-label="Sort projects" value={formatProjectSort(sort)} onChange={(event) => changeSort(parseProjectSort(event.target.value))}>
              {projectSortOptions.map(option => <option key={formatProjectSort(option.sort)} value={formatProjectSort(option.sort)}>{option.label}</option>)}
            </select>
            <div className="view-toggle" role="group" aria-label="Layout">
              <button type="button" className={layout === "cards" ? "active" : ""} aria-pressed={layout === "cards"} onClick={() => changeLayout("cards")}>
                <LayoutGrid size={15} aria-hidden="true" />Cards
              </button>
              <button type="button" className={layout === "table" ? "active" : ""} aria-pressed={layout === "table"} onClick={() => changeLayout("table")}>
                <Table2 size={15} aria-hidden="true" />Table
              </button>
            </div>
          </div>
        </div>
      )}
      {filtering && shown.length > 0 && (
        <p className="projects-results muted" aria-live="polite">
          {visible.length} of {shown.length} {shown.length === 1 ? "project" : "projects"}
          <Button type="button" variant="ghost" onClick={clearFilters}>Clear filters</Button>
        </p>
      )}
      {visible.length ? (
        layout === "table"
          ? <ProjectTable projects={visible} tones={tones} sort={sort} archivedView={archivedView} onSort={(key) => changeSort(nextProjectSort(sort, key))} />
          : <div className="project-grid">{visible.map((p) => <ProjectCard key={p.id} project={p} tone={tones.get(p.id) ?? 0} />)}</div>
      ) : shown.length ? (
        <section className="empty-state compact">
          <SearchX size={32} />
          <h2>No matching projects</h2>
          <p>Try another search, or clear the filters to see every {archivedView ? "archived" : "active"} project.</p>
          <Button type="button" variant="secondary" onClick={clearFilters}>Clear filters</Button>
        </section>
      ) : archivedView ? (
        <section className="empty-state compact">
          <Archive size={32} />
          <h2>No archived projects</h2>
          <p>Archive a finished project from its page to tuck it away.</p>
        </section>
      ) : (
        <section className="empty-state">
          <div className="empty-icon">
            <FolderKanban size={30} />
          </div>
          <h2>
            {archived.length
              ? "Every project is archived."
              : "A little structure. A lot of possibility."}
          </h2>
          <p>
            {archived.length ? (
              "Start something new, or restore a project from Archived."
            ) : (
              <>
                Create your first project to give your ideas a home.
                <br />
                Then turn them into issues your team can move forward.
              </>
            )}
          </p>
          <Button disabled={!canCreate} onClick={() => setOpen(true)}>
            <Plus size={16} />
            {archived.length ? "Create project" : "Create your first project"}
          </Button>
        </section>
      )}
      <Modal
        title="Create project"
        description="Give your team’s next chapter a home."
        open={open}
        onOpenChange={(v) => !busy && setOpen(v)}
      >
        <form className="form-stack" onSubmit={create}>
          <label>
            Project name
            <input
              name="name"
              placeholder="e.g. Website redesign"
              required
              maxLength={100}
            />
          </label>
          <label>
            Description
            <textarea
              name="description"
              placeholder="What are we building?"
              rows={3}
              maxLength={10000}
            />
          </label>
          <p className="muted">You own the new project: you manage its board and its editors, and decide who else may edit it. Access follows workspace membership defaults and project permission overrides.</p>
          <ErrorNotice error={error} />
          <div className="form-actions">
            <Button
              type="button"
              variant="secondary"
              disabled={busy}
              onClick={() => setOpen(false)}
            >
              Cancel
            </Button>
            <Button disabled={busy}>
              {busy ? "Creating…" : "Create project"}
            </Button>
          </div>
        </form>
      </Modal>
    </>
  );
}
