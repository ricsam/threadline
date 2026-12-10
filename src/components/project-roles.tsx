import { useEffect, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { UserRoundCheck } from "lucide-react";
import type { Project, ProjectAccessRequest } from "../../shared/types";
import { api, message } from "../lib/api";
import { useWorkspace, workspacePath } from "../lib/workspace";
import { Avatar } from "./ui/avatar";
import { Button, ErrorNotice, Modal } from "./ui/primitives";
import { useNotification } from "./ui/snackbar";
import "./project-roles.css";

const enc = encodeURIComponent;
const projectApi = (project: Project, path = "") => `/api/projects/${enc(project.slug)}${path}`;
/** Project-scoped writes go to the project's own workspace, also from the cross-workspace inbox. */
const scoped = (project: Pick<Project, "workspaceSlug">, init: RequestInit = {}): RequestInit =>
  ({ ...init, headers: { ...init.headers as Record<string, string>, "X-Workspace-Slug": project.workspaceSlug } });
const names = (people: { name: string }[]) => people.map((person) => person.name).join(", ");
const date = (at: string) => new Date(at).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });

/** "Owner: Alice · Editors: Bob, Carol", or that the project has no owner. */
export function ProjectOwnership({ project, compact = false }: { project: Project; compact?: boolean }) {
  return <span className={`project-ownership${compact ? " is-compact" : ""}`}>
    <span>{project.owner ? <>Owner: <strong>{project.owner.name}</strong></> : "No owner"}</span>
    {project.editors.length > 0 && <span title={compact ? names(project.editors) : undefined}>
      {compact ? `${project.editors.length} ${project.editors.length === 1 ? "editor" : "editors"}` : <>Editors: {names(project.editors)}</>}
    </span>}
  </span>;
}

/**
 * Ask the project's owner for edit access, or see and withdraw the request you
 * made. Shown to members who can see the project but not manage it.
 */
export function RequestEditAccess({ project, onChange }: { project: Project; onChange: (project: Project) => void }) {
  const { updateProject } = useWorkspace();
  const notify = useNotification();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!project.canRequestEdit) return null;
  const pending = project.editRequest;
  const decider = project.owner ? project.owner.name : "The workspace's owners and administrators";
  function changed(next: Project) { onChange(next); updateProject(next); }
  async function send(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setError("");
    try {
      const result = await api<{ project: Project }>(projectApi(project, "/access-requests"), scoped(project, { method: "POST", body: JSON.stringify({ message: note }) }));
      changed(result.project); setOpen(false); setNote("");
      notify(`Asked for edit access. ${project.owner ? `${project.owner.name} was` : "The workspace's managers were"} notified.`);
    } catch (cause) { setError(message(cause)); }
    finally { setBusy(false); }
  }
  async function withdraw() {
    if (busy || !pending) return;
    setBusy(true); setError("");
    try {
      const result = await api<{ project: Project }>(projectApi(project, `/access-requests/${enc(pending.id)}`), scoped(project, { method: "DELETE" }));
      changed(result.project); setOpen(false);
      notify("Withdrew your request for edit access.");
    } catch (cause) { setError(message(cause)); }
    finally { setBusy(false); }
  }
  return <>
    <Button variant="secondary" onClick={() => { setError(""); setOpen(true); }} aria-haspopup="dialog">
      <UserRoundCheck size={16} aria-hidden="true" />{pending ? "Edit access requested" : "Request edit access"}
    </Button>
    <Modal title={pending ? "Edit access requested" : "Request edit access"} open={open} onOpenChange={(value) => { if (!busy) setOpen(value); }}
      description={pending ? undefined : `${decider} ${project.owner ? "gets" : "get"} a notification and can make you an editor of ${project.name}.`}>
      {pending ? <div className="form-stack">
        <p>You asked for edit access on {date(pending.createdAt)}. {decider} can approve or decline it; you'll get a notification either way.</p>
        <ErrorNotice error={error} />
        <div className="form-actions">
          <Button type="button" variant="secondary" disabled={busy} onClick={() => void withdraw()}>{busy ? "Withdrawing…" : "Withdraw request"}</Button>
          <Button type="button" disabled={busy} onClick={() => setOpen(false)}>Done</Button>
        </div>
      </div> : <form className="form-stack" onSubmit={(event) => void send(event)}>
        <p className="muted">Editors can change the project and all its issues, and manage its board: lanes, lane triggers and default filters.</p>
        <label>Message (optional)<textarea rows={3} maxLength={1000} value={note} placeholder="What would you like to work on?" onChange={(event) => setNote(event.target.value)} /></label>
        <ErrorNotice error={error} />
        <div className="form-actions">
          <Button type="button" variant="secondary" disabled={busy} onClick={() => setOpen(false)}>Cancel</Button>
          <Button disabled={busy}>{busy ? "Sending…" : "Send request"}</Button>
        </div>
      </form>}
    </Modal>
  </>;
}

/** Approve or decline a request, from project settings or the inbox. */
export async function decideAccessRequest(project: Pick<Project, "slug" | "workspaceSlug">, requestId: string, decision: "approve" | "decline") {
  return api<{ request: ProjectAccessRequest; project: Project }>(`/api/projects/${enc(project.slug)}/access-requests/${enc(requestId)}/${decision}`,
    scoped(project, { method: "POST" }));
}

/**
 * Project settings: the owner and editors, transferring ownership, and pending
 * requests for edit access. Changes are for the owner and the workspace's owners
 * and administrators; editors can step down.
 */
export function ProjectRolesSettings({ project, onChange }: { project: Project; onChange: (project: Project) => void }) {
  const { user, users, workspace, updateProject, refresh } = useWorkspace();
  const navigate = useNavigate();
  const notify = useNotification();
  const [requests, setRequests] = useState<ProjectAccessRequest[] | null>(null);
  const [requestsError, setRequestsError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [newEditor, setNewEditor] = useState("");
  const [newOwner, setNewOwner] = useState(project.ownerId ?? "");
  const [keepAsEditor, setKeepAsEditor] = useState(true);
  const manager = !!workspace?.canManage || user.role === "admin";
  useEffect(() => { setNewOwner(project.ownerId ?? ""); }, [project.ownerId]);
  useEffect(() => {
    if (!project.canManageEditors) { setRequests([]); return; }
    const controller = new AbortController();
    setRequestsError("");
    void api<{ requests: ProjectAccessRequest[] }>(projectApi(project, "/access-requests"), { signal: controller.signal })
      .then((result) => { if (!controller.signal.aborted) setRequests(result.requests); })
      .catch((cause) => { if (!controller.signal.aborted) setRequestsError(message(cause)); });
    return () => controller.abort();
  }, [project.slug, project.canManageEditors, project.pendingEditRequests, attempt]);
  async function run(key: string, action: () => Promise<{ project: Project | null }>, done: string) {
    if (busy) return false;
    setBusy(key); setError("");
    try {
      const result = await action();
      notify(done);
      if (!result.project) {
        // The change took your own access to the project away.
        await refresh().catch(() => {});
        navigate(workspacePath(project.workspaceSlug));
        return true;
      }
      onChange(result.project); updateProject(result.project);
      setAttempt((value) => value + 1);
      return true;
    } catch (cause) { setError(message(cause)); return false; }
    finally { setBusy(null); }
  }
  const roleIds = new Set([project.ownerId, ...project.editors.map((editor) => editor.id)]);
  const candidates = users.filter((member) => !roleIds.has(member.id));
  const ownerChoices = users.filter((member) => member.id !== project.ownerId);
  const canManage = project.canManageEditors;
  const transferringOwn = project.ownerId === user.id;
  const keepLabel = transferringOwn ? "Keep me as an editor" : project.owner ? `Keep ${project.owner.name} as an editor` : null;
  return <section className="settings-card form-stack project-roles" aria-labelledby="project-roles-heading">
    <h2 id="project-roles-heading">Owner and editors</h2>
    <p className="muted">The owner and editors have Full access to this project and manage its board: lanes, lane triggers and default filters.
      {" "}The owner, and the workspace's owners and administrators, decide requests for edit access, add and remove editors and can hand ownership to another member.</p>
    <ErrorNotice error={error} />
    <dl className="project-roles-summary">
      <dt>Owner</dt><dd>{project.owner ? <><Avatar name={project.owner.name} id={project.owner.id} />{project.owner.name}{project.owner.id === user.id ? " (you)" : ""}</> : <span className="muted">No owner. Requests for edit access go to the workspace's owners and administrators.</span>}</dd>
    </dl>
    <div className="form-stack">
      <h3>Editors</h3>
      {project.editors.length ? <ul className="project-roles-list">{project.editors.map((editor) => <li key={editor.id}>
        <span className="project-roles-person"><Avatar name={editor.name} id={editor.id} />{editor.name}{editor.id === user.id ? " (you)" : ""}</span>
        {(canManage || editor.id === user.id) && <Button variant="secondary" disabled={!!busy}
          onClick={() => void run(`remove:${editor.id}`, () => api(projectApi(project, `/editors/${enc(editor.id)}`), { method: "DELETE" }),
            editor.id === user.id ? `You are no longer an editor of ${project.name}.` : `${editor.name} is no longer an editor.`)}>
          {busy === `remove:${editor.id}` ? "Removing…" : editor.id === user.id ? "Stop being an editor" : "Remove"}</Button>}
      </li>)}</ul> : <p className="muted">No editors yet.</p>}
      {canManage && <form className="project-roles-add" onSubmit={(event) => {
        event.preventDefault();
        const name = users.find((member) => member.id === newEditor)?.name ?? "They";
        if (newEditor) void run("add", () => api(projectApi(project, `/editors/${enc(newEditor)}`), { method: "PUT" }), `${name} can now edit ${project.name}.`)
          .then((saved) => { if (saved) setNewEditor(""); });
      }}>
        <label>Add an editor<select value={newEditor} disabled={!!busy || !candidates.length} onChange={(event) => setNewEditor(event.target.value)}>
          <option value="">{candidates.length ? "Choose a workspace member" : "Every member already has a role"}</option>
          {candidates.map((member) => <option key={member.id} value={member.id}>{member.name} ({member.email})</option>)}
        </select></label>
        <Button disabled={!!busy || !newEditor}>{busy === "add" ? "Adding…" : "Add editor"}</Button>
      </form>}
      {canManage && !manager && <p className="muted">You can add members who can already see this project. A workspace administrator can give access to others.</p>}
    </div>
    {canManage && <div className="form-stack" id="edit-access-requests">
      <h3>Requests for edit access{requests?.length ? ` (${requests.length})` : ""}</h3>
      <ErrorNotice error={requestsError} />
      {requestsError && <Button variant="secondary" onClick={() => setAttempt((value) => value + 1)}>Retry requests</Button>}
      {requests && (requests.length ? <ul className="project-roles-list">{requests.map((request) => <li key={request.id}>
        <span className="project-roles-request"><Avatar name={request.user.name} id={request.user.id} /><strong>{request.user.name}</strong> <span className="muted">asked {date(request.createdAt)}</span>
          {request.message && <span className="project-roles-message">“{request.message}”</span>}</span>
        <span className="project-roles-actions">
          <Button variant="secondary" disabled={!!busy} onClick={() => void run(`decline:${request.id}`, () => decideAccessRequest(project, request.id, "decline"), `Declined ${request.user.name}'s request.`)}>
            {busy === `decline:${request.id}` ? "Declining…" : "Decline"}</Button>
          <Button disabled={!!busy} onClick={() => void run(`approve:${request.id}`, () => decideAccessRequest(project, request.id, "approve"), `${request.user.name} is now an editor.`)}>
            {busy === `approve:${request.id}` ? "Approving…" : "Approve"}</Button>
        </span>
      </li>)}</ul> : <p className="muted">No pending requests.</p>)}
    </div>}
    {canManage && <form className="form-stack project-roles-transfer" onSubmit={(event) => {
      event.preventDefault();
      const next = newOwner || null;
      if (next === project.ownerId) return;
      const nextName = users.find((member) => member.id === next)?.name;
      if (!window.confirm(next ? `Make ${nextName ?? "this member"} the owner of ${project.name}?` : `Leave ${project.name} without an owner?`)) return;
      void run("owner", () => api(projectApi(project, "/owner"), { method: "PUT", body: JSON.stringify({ userId: next, keepPreviousOwnerAsEditor: !!keepLabel && keepAsEditor }) }),
        next ? `${nextName ?? "They"} now owns ${project.name}.` : `${project.name} has no owner.`);
    }}>
      <h3>Transfer ownership</h3>
      <label>New owner<select value={newOwner} disabled={!!busy} onChange={(event) => setNewOwner(event.target.value)}>
        {project.ownerId === null && <option value="">No owner</option>}
        {project.owner && <option value={project.owner.id}>{project.owner.name} (current owner)</option>}
        {manager && project.ownerId !== null && <option value="">No owner</option>}
        {ownerChoices.map((member) => <option key={member.id} value={member.id}>{member.name} ({member.email})</option>)}
      </select></label>
      {keepLabel && <label className="checkbox-label"><input type="checkbox" checked={keepAsEditor} onChange={(event) => setKeepAsEditor(event.target.checked)} />{keepLabel}</label>}
      <div className="form-actions"><Button disabled={!!busy || (newOwner || null) === project.ownerId}>{busy === "owner" ? "Saving…" : "Transfer ownership"}</Button></div>
    </form>}
    {!canManage && <p className="muted">Ask {project.owner ? project.owner.name : "a workspace owner or administrator"} to add or remove editors.</p>}
  </section>;
}
