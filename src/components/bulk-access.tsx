import { useState, type FormEvent, type ReactNode } from "react";
import { Link } from "react-router-dom";
import type { Role, User, WorkspacePermissions } from "../../shared/types";
import type { AccessWorkspace, AccessView, BulkMemberChange } from "../../shared/user-management";
import type { ViewPermissions } from "../../shared/views";
import { ViewPermissionFields, emptyViewPermissions, viewPermissionsLabel } from "./view-permission-fields";
import { permissionLabel } from "../../shared/access";
import { api, message } from "../lib/api";
import { useSettingsNavigationGuard } from "../lib/use-settings-navigation-guard";
import { Avatar } from "./ui/avatar";
import { Button, ErrorNotice } from "./ui/primitives";
import "./bulk-access.css";

const levels: WorkspacePermissions[] = ["none", "read", "create-issue", "read+create-issue", "full"];
export function PermissionOptions() {
  return <>{levels.map(value => <option key={value} value={value}>{permissionLabel(value)}</option>)}</>;
}

export function PeopleSelection({ users, selected, onChange, profileBase, profileLabel = "View profile", renderDetails, isSelectable = () => true, limit = 100, selectLabel, itemLabel = user => `Select ${user.name} (${user.email})` }: {
  users: Pick<User, "id" | "name" | "email">[];
  selected: string[];
  onChange: (ids: string[]) => void;
  profileBase?: string;
  profileLabel?: string;
  renderDetails?: (id: string) => ReactNode;
  isSelectable?: (id: string) => boolean;
  /** The most people that can be selected; bulk changes take 100 at a time. */
  limit?: number;
  /** The select-visible button's text, which by default names the limit. */
  selectLabel?: string;
  /** Each person's checkbox label, distinct where a page has several lists of people. */
  itemLabel?: (user: Pick<User, "name" | "email">) => string;
}) {
  const [search, setSearch] = useState("");
  const visible = users.filter(user => `${user.name} ${user.email}`.toLowerCase().includes(search.trim().toLowerCase()));
  const visibleIds = new Set(visible.map(user => user.id));
  const selectable = visible.filter(user => isSelectable(user.id));
  const hiddenCount = selected.filter(id => !visibleIds.has(id)).length;
  return <div className="people-selection">
    <label>Search people<input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Name or email" /></label>
    <div className="access-toolbar"><Button type="button" variant="secondary" disabled={!selectable.length} onClick={() => onChange([...new Set([...selected, ...selectable.map(user => user.id)])].slice(0, limit))}>{selectLabel ?? `Select visible (up to ${limit})`}</Button>
      <Button type="button" variant="ghost" disabled={!selected.length} onClick={() => onChange([])}>Clear selection</Button>
      <span role="status">{selected.length} selected{hiddenCount ? ` (${hiddenCount} hidden by search)` : ""} · {visible.length} of {users.length} shown</span>
    </div>
    {visible.map(user => <div className="people-row" key={user.id}>
      <label className="checkbox-label"><input type="checkbox" aria-label={itemLabel(user)} checked={selected.includes(user.id)} disabled={!isSelectable(user.id) || (selected.length >= limit && !selected.includes(user.id))}
        onChange={event => onChange(event.target.checked ? [...selected, user.id] : selected.filter(id => id !== user.id))} />
        <Avatar name={user.name} id={user.id} />
        <span><strong>{user.name}</strong><small>{user.email}</small>{renderDetails && <small>{renderDetails(user.id)}</small>}</span></label>
      {profileBase && <Link className="link" to={`${profileBase}/${encodeURIComponent(user.id)}`}>{profileLabel}<span className="sr-only"> for {user.name}</span></Link>}
    </div>)}
    {!visible.length && <p className="muted">No matching people.</p>}
  </div>;
}

/** A single atomic request, with deliberately opt-in field and project patches. */
export function BulkAccessEditor({ userIds, workspaces, endpoint, allowAdd = false, fixedWorkspaceId, fixedProjectId, canAdminister = true, onSaved }: {
  userIds: string[];
  workspaces: AccessWorkspace[];
  endpoint: string;
  allowAdd?: boolean;
  fixedWorkspaceId?: string;
  fixedProjectId?: string;
  canAdminister?: boolean;
  onSaved: () => Promise<void>;
}) {
  const [selectedWorkspaces, setSelectedWorkspaces] = useState<string[]>([]);
  const [action, setAction] = useState<BulkMemberChange["action"]>("update");
  const [role, setRole] = useState<Role | "">("");
  const [defaultAccess, setDefaultAccess] = useState<WorkspacePermissions | "">("");
  const [changeViews, setChangeViews] = useState(false);
  const [viewPermissions, setViewPermissions] = useState<ViewPermissions>(emptyViewPermissions);
  const [selectedProjects, setSelectedProjects] = useState<string[]>([]);
  const [projectSearch, setProjectSearch] = useState("");
  const [projectPermission, setProjectPermission] = useState<WorkspacePermissions | "inherit" | "">("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [refreshError, setRefreshError] = useState("");
  const workspaceIds = fixedWorkspaceId ? [fixedWorkspaceId] : selectedWorkspaces;
  const chosenWorkspaces = workspaces.filter(workspace => workspaceIds.includes(workspace.id));
  const views = chosenWorkspaces.flatMap(workspace => (workspace.views ?? []).map(view => ({ ...view, name: fixedWorkspaceId ? view.name : `${workspace.name} / ${view.name}` })));
  const effectiveViewPermissions = { ...viewPermissions, viewIds: viewPermissions.viewIds.filter(id => views.some(view => view.id === id)) };
  const projects = chosenWorkspaces.flatMap(workspace => workspace.projects.map(project => ({ ...project, workspaceName: workspace.name })));
  const projectIds = fixedProjectId ? [fixedProjectId] : selectedProjects.filter(id => projects.some(project => project.id === id));
  const visibleProjects = projects.filter(project => `${project.workspaceName} ${project.name}`.toLowerCase().includes(projectSearch.trim().toLowerCase()));
  const effectiveRole = canAdminister ? role : "";
  const dirty = action !== "update" || !!effectiveRole || !!defaultAccess || !!projectPermission || changeViews;
  useSettingsNavigationGuard(dirty, busy);
  const hasChanges = action !== "update" || !!effectiveRole || !!defaultAccess || (!!projectPermission && !!projectIds.length) || changeViews;
  const valid = userIds.length > 0 && userIds.length <= 100 && workspaceIds.length > 0 && workspaceIds.length <= 100
    && userIds.length * workspaceIds.length <= 1000 && hasChanges && (!projectPermission || !!projectIds.length);
  function reset() { setAction("update"); setRole(""); setDefaultAccess(""); setSelectedProjects([]); setProjectPermission(""); setChangeViews(false); setViewPermissions(emptyViewPermissions); }
  async function refreshSaved() {
    setBusy(true); setRefreshError("");
    try { await onSaved(); }
    catch (cause) { setRefreshError(`Changes were saved, but the view could not be refreshed: ${message(cause)}`); }
    finally { setBusy(false); }
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !valid || refreshError) return;
    const description = action === "remove" ? "Remove workspace memberships and all their project overrides" : action === "add" ? "Add missing memberships (existing members stay unchanged)" : "Update only the specified permissions";
    const fields = action === "remove" ? [] : [effectiveRole && `workspace role: ${effectiveRole}`, defaultAccess && `default: ${permissionLabel(defaultAccess)}`, projectPermission && `${projectIds.length} project(s): ${projectPermission === "inherit" ? "Inherit default" : permissionLabel(projectPermission)}`, changeViews && viewPermissionsLabel(effectiveViewPermissions)].filter(Boolean);
    if (!window.confirm(`${description} for ${userIds.length} selected user(s) across ${workspaceIds.length} workspace(s)?\n${chosenWorkspaces.map(workspace => workspace.name).join(", ")}\n${fields.join("; ")}\n\nThis is one atomic change. System administrators retain their implicit access.`)) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const input: BulkMemberChange = { userIds, action, ...(action !== "remove" ? {
        ...(changeViews ? effectiveViewPermissions : {}),
        ...(effectiveRole ? { role: effectiveRole } : {}), ...(defaultAccess ? { defaultAccess } : {}),
        ...(projectPermission ? { projectAccess: projectIds.map(projectId => ({ projectId, access: projectPermission === "inherit" ? null : projectPermission })) } : {}),
      } : {}) };
      const result = await api<{ changed: number }>(endpoint, { method: "POST", body: JSON.stringify({ ...input, ...(!fixedWorkspaceId ? { workspaceIds } : {}) }) });
      reset(); setNotice(`Saved. ${result.changed} membership${result.changed === 1 ? "" : "s"} changed.`);
    } catch (cause) { setError(message(cause)); setBusy(false); return; }
    await refreshSaved();
  }
  return <section className="workspace-card bulk-access">
    <h2>{fixedProjectId ? "Bulk project permissions" : "Bulk membership changes"}</h2>
    <p className="muted">{userIds.length} user(s) selected. Changes apply only to the chosen fields and projects; all other permissions stay unchanged.</p>
    <ErrorNotice error={error} />{notice && <p role="status">{notice}</p>}<ErrorNotice error={refreshError} />
    {refreshError && <Button disabled={busy} variant="secondary" onClick={() => void refreshSaved()}>Retry refresh</Button>}
    <form className="form-stack" onSubmit={event => void submit(event)}><fieldset className="form-stack" disabled={busy || !!refreshError}>
      {!fixedWorkspaceId && <fieldset className="access-choices"><legend>Target workspaces</legend>
        {workspaces.map(workspace => <label className="checkbox-label" key={workspace.id}><input type="checkbox" checked={workspaceIds.includes(workspace.id)} disabled={workspaceIds.length >= 100 && !workspaceIds.includes(workspace.id)}
          onChange={event => { setSelectedWorkspaces(event.target.checked ? [...workspaceIds, workspace.id] : workspaceIds.filter(id => id !== workspace.id)); setSelectedProjects([]); }} />{workspace.name}</label>)}
        {!workspaces.length && <p>No workspaces available.</p>}
      </fieldset>}
      {!fixedProjectId && <label>Membership action<select aria-label="Membership action" value={action} onChange={event => { setAction(event.target.value as BulkMemberChange["action"]); setRole(""); setDefaultAccess(""); setProjectPermission(""); setChangeViews(false); }}>
        <option value="update">Update existing members</option>{allowAdd && <option value="add">Add to workspaces</option>}<option value="remove">Remove from workspaces</option>
      </select></label>}
      {action === "add" && <p className="muted">Adds missing memberships only, defaulting to Member with no project access. Existing members and their permissions are never overwritten. Use Update to change existing memberships.</p>}
      {action === "remove" ? <p className="read-only-note">Removes selected memberships and their overrides. It does not delete accounts, authored content, or memberships in other workspaces. The last workspace administrator cannot be removed. Clear or transfer workspace ownership before removing the assigned owner.</p> : <>
        {!fixedProjectId && <div className="access-fields">{canAdminister && <label>Workspace role<select aria-label="Workspace role" value={role} onChange={event => setRole(event.target.value as Role | "")}><option value="">{action === "add" ? "Member (new memberships)" : "Leave unchanged"}</option><option value="member">Member</option><option value="admin">Administrator</option></select></label>}
          <label>Default permissions<select aria-label="Default permissions" value={defaultAccess} onChange={event => setDefaultAccess(event.target.value as WorkspacePermissions | "")}><option value="">{action === "add" ? "None (new memberships)" : "Leave unchanged"}</option><PermissionOptions /></select></label></div>}
        {!fixedProjectId && <>
          <label className="checkbox-label"><input type="checkbox" checked={changeViews} onChange={event => setChangeViews(event.target.checked)} />Replace shared-view access for selected members</label>
          {changeViews && <ViewPermissionFields value={effectiveViewPermissions} onChange={setViewPermissions} views={views} />}
          {!changeViews && <p className="muted">Shared-view permissions stay unchanged. New memberships start with no shared-view selections.</p>}
        </>}
        <p className="muted">Workspace owners and administrators have Full access to every project. System administrators have Full access across all workspaces, even without membership. Defaults apply to all current and future projects and unlinked issues.</p>
        {!fixedProjectId && <fieldset className="access-choices"><legend>Projects to change</legend>
          <label>Search target projects<input type="search" value={projectSearch} onChange={event => setProjectSearch(event.target.value)} /></label>
          <div className="access-toolbar"><Button type="button" variant="secondary" disabled={!visibleProjects.length} onClick={() => setSelectedProjects([...new Set([...projectIds, ...visibleProjects.map(project => project.id)])].slice(0, 1000))}>Select visible projects</Button><Button type="button" variant="ghost" onClick={() => setSelectedProjects([])}>Clear projects</Button><span>{projectIds.length} selected, including filtered projects</span></div>
          {visibleProjects.map(project => <label className="checkbox-label" key={project.id}><input type="checkbox" checked={projectIds.includes(project.id)} disabled={projectIds.length >= 1000 && !projectIds.includes(project.id)}
            onChange={event => setSelectedProjects(event.target.checked ? [...projectIds, project.id] : projectIds.filter(id => id !== project.id))} />{fixedWorkspaceId ? "" : `${project.workspaceName} / `}{project.name}{project.archivedAt ? " (archived)" : ""}</label>)}
          {!projects.length && <p className="muted">Choose a workspace with projects to change project permissions.</p>}
        </fieldset>}
        <label>{fixedProjectId ? "Project permissions" : "Permissions for selected projects"}<select aria-label={fixedProjectId ? "Project permissions" : "Permissions for selected projects"} value={projectPermission} onChange={event => setProjectPermission(event.target.value as typeof projectPermission)}>
          <option value="">Leave unchanged</option><PermissionOptions /><option value="inherit">Inherit workspace default (remove override)</option>
        </select></label>
        <p className="muted">Choose None to remove project access; inheritance can grant access again. Project overrides replace the workspace default. Owner and administrator access cannot be restricted by overrides. Archived projects remain read-only.</p>
      </>}
      <p className="muted">Limit: 100 people, 100 workspaces, 1,000 membership pairs per change. Update/remove requires every selected membership to exist.</p>
      <div className="form-actions"><Button disabled={!valid}>{busy ? "Saving…" : "Review and apply changes"}</Button><Button type="button" variant="secondary" onClick={reset} disabled={!dirty}>Discard changes</Button></div>
    </fieldset></form>
  </section>;
}

export function AddWorkspaceMembers({ endpoint, views = [], onSaved }: { endpoint: string; views?: AccessView[]; onSaved: () => Promise<void> }) {
  const [emails, setEmails] = useState("");
  const [permission, setPermission] = useState<WorkspacePermissions>("none");
  const [viewPermissions, setViewPermissions] = useState<ViewPermissions>(emptyViewPermissions);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [refreshError, setRefreshError] = useState("");
  useSettingsNavigationGuard(!!emails.trim(), busy);
  async function refreshSaved() {
    setBusy(true); setRefreshError("");
    try { await onSaved(); } catch (cause) { setRefreshError(`Members were added, but refresh failed: ${message(cause)}`); } finally { setBusy(false); }
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    const addresses = [...new Set(emails.split(/[\s,;]+/).map(email => email.trim().toLowerCase()).filter(Boolean))];
    if (!addresses.length || busy || refreshError) return;
    if (addresses.length > 100) { setError("Add up to 100 email addresses at a time."); return; }
    if (!window.confirm(`Add ${addresses.length} registered user(s) to this workspace with ${permissionLabel(permission)} default permissions and ${viewPermissionsLabel(viewPermissions)}? Existing members stay unchanged.`)) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const result = await api<{ changed: number }>(endpoint, { method: "POST", body: JSON.stringify({ emails: addresses, defaultAccess: permission, ...viewPermissions }) });
      setEmails(""); setNotice(`Saved. ${result.changed} member(s) added.`);
    } catch (cause) { setError(message(cause)); setBusy(false); return; }
    await refreshSaved();
  }
  return <section className="workspace-card"><h2>Add existing users</h2><p className="muted">Enter exact registered email addresses, separated by commas or new lines. This adds members immediately without exposing the global user directory. For people who have not signed in yet, use Invite member.</p>
    <ErrorNotice error={error} />{notice && <p role="status">{notice}</p>}<ErrorNotice error={refreshError} />{refreshError && <Button disabled={busy} onClick={() => void refreshSaved()}>Retry refresh</Button>}
    <form onSubmit={event => void submit(event)} className="form-stack"><fieldset disabled={busy || !!refreshError} className="form-stack">
      <label>Email addresses<textarea required rows={3} maxLength={25600} value={emails} onChange={event => setEmails(event.target.value)} /></label>
      <label>New members’ default permissions<select aria-label="New members’ default permissions" value={permission} onChange={event => setPermission(event.target.value as WorkspacePermissions)}><PermissionOptions /></select></label>
      <p className="muted">Added with Member role. None allows only explicitly assigned projects. Other defaults cover all current and future projects and unlinked issues. Existing memberships are unchanged; if any address is unknown, nothing is added.</p>
      <ViewPermissionFields value={viewPermissions} onChange={setViewPermissions} views={views} />
      <Button disabled={!emails.trim()}>{busy ? "Adding…" : "Add users to workspace"}</Button>
    </fieldset></form>
  </section>;
}
