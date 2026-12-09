import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router-dom";
import type { Project } from "../../shared/types";
import { api, message } from "../lib/api";
import { projectPath, useWorkspace, workspacePath } from "../lib/workspace";
import { useSettingsNavigationGuard } from "../lib/use-settings-navigation-guard";
import { Button, ErrorNotice, Loading } from "../components/ui/primitives";
import { useNotification } from "../components/ui/snackbar";
import { ProjectPeople } from "../components/project-people";
import { ProjectRolesSettings } from "../components/project-roles";
import "./project-settings.css";

export function ProjectSettingsPage() {
  const { slug = "" } = useParams();
  return <LoadProjectSettings key={slug} slug={slug} />;
}

function LoadProjectSettings({ slug }: { slug: string }) {
  const { workspace } = useWorkspace();
  const [project, setProject] = useState<Project | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setError("");
    void api<{ project: Project }>(`/api/projects/${encodeURIComponent(slug)}`, { signal: controller.signal })
      .then(result => { if (!controller.signal.aborted) setProject(result.project); })
      .catch(cause => { if (!controller.signal.aborted) setError(message(cause)); });
    return () => controller.abort();
  }, [slug, attempt]);
  if (!project) return error ? <section className="empty-state"><h1>Project settings unavailable</h1><ErrorNotice error={error} />
    <Button variant="secondary" onClick={() => setAttempt(value => value + 1)}>Retry project</Button><Link className="link" to={workspacePath(workspace!.slug)}>Back to projects</Link>
  </section> : <Loading />;
  if (project.access !== "full") return <section className="empty-state"><h1>Project settings unavailable</h1><p>Full project permissions are required to manage this project.{project.canRequestEdit ? " Ask its owner for edit access from the project page." : ""}</p><Link className="link" to={projectPath(project)}>Back to project</Link></section>;
  return <ProjectSettings initial={project} />;
}

function ProjectSettings({ initial }: { initial: Project }) {
  const { workspace, updateProject } = useWorkspace();
  const notify = useNotification();
  const [project, setProject] = useState(initial);
  const [name, setName] = useState(initial.name);
  const [description, setDescription] = useState(initial.description);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const dirty = name.trim() !== project.name || description !== project.description;
  useSettingsNavigationGuard(dirty, busy);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (submitting.current || !dirty || !name.trim() || project.archivedAt) return;
    submitting.current = true; setBusy(true); setError("");
    try {
      const changes: { name?: string; description?: string } = {};
      if (name.trim() !== project.name) changes.name = name.trim();
      if (description !== project.description) changes.description = description;
      const { project: saved } = await api<{ project: Project }>(`/api/projects/${encodeURIComponent(project.slug)}`, { method: "PATCH", body: JSON.stringify(changes) });
      setProject(saved); updateProject(saved); setName(saved.name); setDescription(saved.description);
      notify("Project updated");
    } catch (cause) { setError(message(cause)); }
    finally { submitting.current = false; setBusy(false); }
  }
  return <div className="project-settings">
    <header className="page-heading"><div>
      <nav className="breadcrumbs" aria-label="Breadcrumb">
        <Link to={workspacePath(project.workspaceSlug, "/projects")}>Projects</Link>
        <span className="breadcrumb-separator" aria-hidden="true">/</span>
        <Link to={projectPath(project)}>{project.name}</Link>
      </nav>
      <h1>Project settings</h1>
    </div></header>
    <ErrorNotice error={error} />
    <form className="settings-card form-stack" onSubmit={event => void save(event)} aria-busy={busy}>
      <h2>Project details</h2><p className="muted">Update the name and description. Existing links, issues and boards stay unchanged.</p>
      {project.archivedAt && <p className="read-only-note">This project is archived. Restore it from the project page before editing its details. Workspace administrators can still manage its permissions.</p>}
      <fieldset className="form-stack" disabled={busy || !!project.archivedAt}>
        <label>Project name<input required maxLength={100} value={name} onChange={event => setName(event.target.value)} /></label>
        <label>Description<textarea rows={5} maxLength={10000} value={description} onChange={event => setDescription(event.target.value)} /></label>
        <div className="form-actions"><Button disabled={!dirty || !name.trim()}>{busy ? "Saving…" : "Save project details"}</Button><Button type="button" variant="secondary" disabled={!dirty} onClick={() => { setName(project.name); setDescription(project.description); }}>Discard detail changes</Button></div>
      </fieldset>
    </form>
    <ProjectRolesSettings project={project} onChange={setProject} />
    {workspace?.canManage && <ProjectPeople project={project} />}
    <section className="settings-card form-stack" aria-labelledby="workspace-access-heading">
      <h2 id="workspace-access-heading">People and workspace permissions</h2>
      <p className="muted">Workspace membership and project overrides control access. Manage members and invitations on dedicated pages with room to review every project. A None override denies access to this project; Inherit default uses the member’s workspace permissions.</p>
      {workspace?.canManage ? <Link className="btn btn-secondary" to={workspacePath(workspace.slug, "/settings")}>Manage workspace members</Link>
        : <p className="muted">Ask a workspace administrator to change membership or project permission overrides.</p>}
    </section>
  </div>;
}
