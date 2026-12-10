import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router-dom";
import type { Project, Workspace, WorkspaceMember, WorkspacePermissions, WorkspaceProjectAccess, WorkspaceInvitation } from "../../shared/types";
import { permissionLabel } from "../../shared/access";
import { api, message } from "../lib/api";
import { canEnterWorkspace, useWorkspace, workspacePath } from "../lib/workspace";
import { useSettingsNavigationGuard } from "../lib/use-settings-navigation-guard";
import { Button, ErrorNotice, Loading, Modal } from "../components/ui/primitives";
import { AddWorkspaceMembers, BulkAccessEditor, PeopleSelection } from "../components/bulk-access";
import { ViewPermissionFields, emptyViewPermissions, viewPermissionsLabel } from "../components/view-permission-fields";
import { PluginSettings } from "../components/plugin-settings";
import type { ViewPermissions } from "../../shared/views";
import type { AccessView } from "../../shared/user-management";
import "./workspaces.css";

type Grant = WorkspaceProjectAccess;
type Member = WorkspaceMember;
type Invitation = WorkspaceInvitation;
const defaultPermissionLabels: Record<WorkspacePermissions, string> = {
  none: "None — explicit projects only",
  read: "Read — all current and future projects",
  "create-issue": "Create issues — all current and future projects",
  "read+create-issue": "Read + create issues — all current and future projects",
  full: "Full — all current and future projects",
};

function CreateWorkspace({ onClose, onCreated }: { onClose: () => void; onCreated: (workspace: Workspace) => void }) {
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [visibility, setVisibility] = useState<Workspace["visibility"]>("hidden");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function create(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError("");
    try {
      const result = await api<{ workspace: Workspace }>("/api/workspaces", { method: "POST", body: JSON.stringify({ name, slug, visibility }) });
      onCreated(result.workspace);
    } catch (cause) { setError(message(cause)); } finally { setBusy(false); }
  }
  return <Modal open title="Create workspace" onOpenChange={open => { if (!open && !busy) onClose(); }}>
    <form className="form-stack" onSubmit={create}><fieldset disabled={busy} className="form-stack">
      <label>Workspace name<input required maxLength={100} value={name} onChange={event => setName(event.target.value)} /></label>
      <label>Workspace slug<input required pattern="[a-z0-9]+(-[a-z0-9]+)*" maxLength={70} value={slug} onChange={event => setSlug(event.target.value.toLowerCase())} placeholder="design-team" /></label>
      <p className="muted">Used in URLs. The slug cannot be changed later. You will be this workspace’s administrator.</p>
      <Visibility value={visibility} onChange={setVisibility} />
      <ErrorNotice error={error} />
      <div className="form-actions"><Button type="button" variant="secondary" onClick={onClose}>Cancel</Button><Button>{busy ? "Creating…" : "Create workspace"}</Button></div>
    </fieldset></form>
  </Modal>;
}
function Visibility({ value, onChange }: { value: Workspace["visibility"]; onChange: (value: Workspace["visibility"]) => void }) {
  return <label>Discovery<select value={value} onChange={event => onChange(event.target.value as Workspace["visibility"])}>
    <option value="hidden">Hidden — visible to members only</option><option value="public">Public — discoverable, membership still required</option>
  </select></label>;
}
export function WorkspacesPage() {
  const { workspaces, user, allowUserWorkspaceCreation, refreshWorkspaces } = useWorkspace();
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState<Workspace | null>(null);
  const [error, setError] = useState("");
  const accessible = workspaces.filter(canEnterWorkspace);
  return <>
    <header className="page-heading"><div><h1>Workspaces</h1><p className="muted">Projects, issues, and permissions stay within their workspace.</p></div>
      {(user.role === "admin" || allowUserWorkspaceCreation) && <Button onClick={() => setCreating(true)}>Create workspace</Button>}
    </header>
    <ErrorNotice error={error} />
    {created && <p className="workspace-notice" role="status">Workspace created. <Link className="link" to={workspacePath(created.slug)}>Open {created.name}</Link></p>}
    {!accessible.length && <section className="empty-state compact"><h2>No workspace memberships yet</h2><p>Create a workspace if allowed, or ask a workspace administrator to invite your email address.</p><Button variant="secondary" onClick={() => void refreshWorkspaces().catch(cause => setError(message(cause)))}>Check invitations</Button></section>}
    <div className="project-grid">{workspaces.map(workspace => <article className="workspace-card" key={workspace.id}>
      <h2>{workspace.name}</h2><p className="muted">{workspace.slug} · {workspace.visibility === "public" ? "Discoverable" : "Hidden"}</p>
      {canEnterWorkspace(workspace) ? <><p>{workspace.ownerId === user.id ? "Workspace owner · Full access" : workspace.canAdminister ? "Workspace administrator" : `Member role · ${permissionLabel(workspace.defaultAccess)} default permissions`}</p><Link className="btn btn-secondary" to={workspacePath(workspace.slug)}>Open workspace</Link></> : <p className="muted">Invitation required. Contact this workspace’s administrator to join.</p>}
    </article>)}</div>
    {creating && <CreateWorkspace onClose={() => setCreating(false)} onCreated={workspace => { setCreating(false); setCreated(workspace); void refreshWorkspaces().catch(cause => setError(message(cause))); }} />}
  </>;
}
function Permissions({ permissions, setPermissions, grants, setGrants, projects }: { permissions: WorkspacePermissions; setPermissions: (value: WorkspacePermissions) => void; grants: Grant[]; setGrants: (value: Grant[]) => void; projects: Project[] }) {
  const [search, setSearch] = useState("");
  const visibleProjects = projects.filter(project => project.name.toLowerCase().includes(search.trim().toLowerCase()));
  return <>
    <label>Default permissions<select aria-label="Default permissions" value={permissions} onChange={event => setPermissions(event.target.value as WorkspacePermissions)}>{Object.entries(defaultPermissionLabels).map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></label>
    <p className="muted"><strong>Scope:</strong> default permissions apply to all current and future projects and unlinked issues. Select None to grant permissions to selected projects only. A project override replaces the default; Inherit default removes the override. Choose None on a project to deny access there without changing other projects or unlinked issues.</p>
    <p className="muted"><strong>Permissions:</strong> Create issues allows members to create issues and view their own issues only. Read + create issues also allows viewing everyone’s published issues. Full includes collaborative editing.</p>
    <p className="muted"><strong>Policies:</strong> issue authors can edit and comment on their own issues while they retain access. Only a project’s owner and editors can manage its shared board lanes; its owner and the workspace’s owners and administrators choose its editors. Archived projects remain read-only.</p>
    <label>Search projects<input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Find a project by name" /></label>
    <p className="muted">{visibleProjects.length} of {projects.length} projects · {grants.length} overrides selected. Filtering does not change permissions.</p>
    <fieldset className="workspace-project-grants"><legend>Project-scoped permission overrides</legend>{visibleProjects.length ? visibleProjects.map(project => <label key={project.id}><span>{project.name}{project.archivedAt ? " (archived)" : ""}</span>
      <select aria-label={`Permissions for ${project.name}`} value={grants.find(grant => grant.projectId === project.id)?.access ?? ""} onChange={event => setGrants([
        ...grants.filter(grant => grant.projectId !== project.id), ...(event.target.value ? [{ projectId: project.id, access: event.target.value as Grant["access"] }] : []),
      ])}><option value="">Inherit default</option><option value="none">None — no access</option><option value="read">Read</option><option value="create-issue">Create issues</option><option value="read+create-issue">Read + create issues</option><option value="full">Full</option></select>
    </label>) : <p className="muted">{projects.length ? "No projects match your search." : "No projects yet. Default permissions will apply to future projects."}</p>}</fieldset>
  </>;
}
export function WorkspaceMemberPage() {
  const { workspaceSlug, userId } = useParams();
  const { workspace } = useWorkspace();
  if (!workspace?.canManage || workspace.slug !== workspaceSlug) return <section className="empty-state"><h1>Workspace administration unavailable</h1><p>Workspace owners and administrators can manage members.</p></section>;
  return <WorkspaceMemberLoader key={`${workspaceSlug}:${userId ?? "invite"}`} slug={workspace.slug} userId={userId} />;
}
function WorkspaceMemberLoader({ slug, userId }: { slug: string; userId?: string }) {
  const { projects } = useWorkspace();
  const [member, setMember] = useState<Member | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [views, setViews] = useState<AccessView[]>([]);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    setLoaded(false); setError("");
    void api<{ members: Member[]; views: AccessView[] }>(`/api/workspaces/${encodeURIComponent(slug)}/members`).then(result => {
      if (active) { setMember(result.members.find(item => item.userId === userId) ?? null); setViews(result.views); setLoaded(true); }
    }).catch(cause => { if (active) setError(message(cause)); });
    return () => { active = false; };
  }, [slug, userId, attempt]);
  if (error) return <section className="workspace-card"><h1>Could not load member</h1><ErrorNotice error={error} /><Button onClick={() => setAttempt(value => value + 1)}>Retry</Button> <Link className="link" to={workspacePath(slug, "/settings")}>Back to workspace settings</Link></section>;
  if (!loaded) return <Loading />;
  if (userId && !member) return <section className="empty-state"><h1>Member not found</h1><p>This person is no longer a member of this workspace.</p><Link className="link" to={workspacePath(slug, "/settings")}>Back to workspace settings</Link></section>;
  return <WorkspaceMemberForm slug={slug} member={member} projects={projects} views={views} />;
}
function WorkspaceMemberForm({ slug, member, projects, views }: { slug: string; member: Member | null; projects: Project[]; views: AccessView[] }) {
  const { workspace, refreshWorkspaces, refresh } = useWorkspace();
  const canAdminister = !!workspace?.canAdminister;
  const readOnly = !canAdminister && member?.role === "admin";
  const active = useRef(true);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  const [email, setEmail] = useState(member?.email ?? "");
  const [role, setRole] = useState(member?.role ?? "member");
  const [permissions, setPermissions] = useState<WorkspacePermissions>(member?.defaultAccess ?? "none");
  const [grants, setGrants] = useState<Grant[]>(member?.projectAccess ?? []);
  const [viewPermissions, setViewPermissions] = useState<ViewPermissions>(member ? { viewScope: member.viewScope, viewPermission: member.viewPermission, viewIds: member.viewIds } : emptyViewPermissions);
  const canonicalViews = (value: ViewPermissions) => JSON.stringify([value.viewScope, value.viewPermission, [...value.viewIds].sort()]);
  const canonicalGrants = (value: Grant[]) => JSON.stringify([...value].sort((a, b) => a.projectId.localeCompare(b.projectId)));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [committed, setCommitted] = useState(false);
  const [refreshError, setRefreshError] = useState("");
  const dirty = !committed && (email !== (member?.email ?? "") || role !== (member?.role ?? "member") || permissions !== (member?.defaultAccess ?? "none") || canonicalGrants(grants) !== canonicalGrants(member?.projectAccess ?? []) || canonicalViews(viewPermissions) !== canonicalViews(member ?? emptyViewPermissions));
  useSettingsNavigationGuard(!readOnly && dirty, busy);
  async function refreshSaved() {
    setBusy(true); setRefreshError("");
    try {
      // Refresh project data first: refreshing membership can revoke our admin access and unmount this page.
      const failures: string[] = [];
      try { await refresh(); } catch (cause) { failures.push(message(cause)); }
      if (active.current) {
        try { await refreshWorkspaces(); } catch (cause) { failures.push(message(cause)); }
      }
      if (failures.length) throw new Error(failures.join("; "));
    } catch (cause) { if (active.current) setRefreshError(`Your changes were saved, but workspace data could not be refreshed: ${message(cause)}`); }
    finally { if (active.current) setBusy(false); }
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy || committed || readOnly) return;
    setBusy(true); setError("");
    try {
      const path = `/api/workspaces/${encodeURIComponent(slug)}/${member ? `members/${encodeURIComponent(member.userId)}` : "invitations"}`;
      await api(path, { method: member ? "PATCH" : "POST", body: JSON.stringify({ ...(member ? (canAdminister ? { role } : {}) : { email }), defaultAccess: permissions, projectAccess: grants, ...viewPermissions }) });
    } catch (cause) { if (active.current) { setError(message(cause)); setBusy(false); } return; }
    if (!active.current) return;
    setCommitted(true);
    await refreshSaved();
  }
  return <div className="workspace-member-page">
    <header className="page-heading"><div>
      <nav className="breadcrumbs" aria-label="Breadcrumb"><Link to={workspacePath(slug, "/settings")}>Workspace settings</Link></nav>
      <h1>{member ? `Permissions for ${member.name}` : "Invite member"}</h1><p className="muted">{member ? member.email : "Choose project permissions and shared-view access."}</p>
    </div></header>
    {committed && <section className="workspace-card" role="status"><h2>{member ? "Permissions updated" : "Invitation created"}</h2><p>Your changes have been saved.</p><ErrorNotice error={refreshError} />{refreshError && <Button disabled={busy} variant="secondary" onClick={() => void refreshSaved()}>Retry refresh</Button>}</section>}
    <form onSubmit={save} className="form-stack workspace-card"><fieldset disabled={busy || committed || readOnly} className="form-stack">
      {member && !canAdminister && <p>Workspace role: {member.role === "admin" ? "Administrator" : "Member"} — only administrators can change roles.</p>}
      {readOnly && <p className="read-only-note">Only administrators can edit an existing workspace administrator.</p>}
      {member?.isOwner && <p className="read-only-note">Workspace owner — Full access, independently of role and permission defaults. An administrator must clear or transfer ownership before this membership can be removed.</p>}
      {member ? canAdminister && <label>Workspace role<select value={role} onChange={event => setRole(event.target.value as Member["role"])}><option value="member">Member</option><option value="admin">Administrator</option></select></label> : <label>Email address<input type="email" required value={email} onChange={event => setEmail(event.target.value)} /></label>}
      {role === "admin" && <p className="muted">The administrator role can manage members and grants Full permissions across the workspace. The project-creator lane policy still applies.</p>}
      <Permissions permissions={permissions} setPermissions={setPermissions} grants={grants} setGrants={setGrants} projects={projects} />
      <ViewPermissionFields value={viewPermissions} onChange={setViewPermissions} views={views} />
      {!member && <p className="muted">No email is sent. The invitation is applied when this email address next signs in or checks workspace invitations.</p>}
      <ErrorNotice error={error} /><div className="form-actions">{!readOnly && <Button>{committed ? "Saved" : busy ? "Saving…" : member ? "Save permissions" : "Create invitation"}</Button>}{!committed && <Link className="btn btn-secondary" to={workspacePath(slug, "/settings")}>Cancel</Link>}</div>
    </fieldset></form>
  </div>;
}
export function WorkspaceSettingsPage() {
  const { workspace } = useWorkspace();
  if (!workspace?.canManage) return <section className="empty-state"><h1>Workspace administration unavailable</h1><p>Workspace owners and administrators can manage members.</p></section>;
  return <WorkspaceSettingsForm key={workspace.id} workspace={workspace} />;
}
function WorkspaceSettingsForm({ workspace }: { workspace: Workspace }) {
  const { projects, refreshWorkspaces, refresh } = useWorkspace();
  const [selectedMembers, setSelectedMembers] = useState<string[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [views, setViews] = useState<AccessView[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [name, setName] = useState(workspace?.name ?? "");
  const [visibility, setVisibility] = useState<Workspace["visibility"]>(workspace.visibility);
  const [ownerId, setOwnerId] = useState(workspace.ownerId ?? "");
  const [savedDetails, setSavedDetails] = useState(workspace);
  const [refreshError, setRefreshError] = useState("");
  useEffect(() => {
    setName(workspace.name); setVisibility(workspace.visibility); setOwnerId(workspace.ownerId ?? ""); setSavedDetails(workspace);
  }, [workspace.name, workspace.visibility, workspace.ownerId, workspace.canAdminister]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const endpoint = `/api/workspaces/${encodeURIComponent(workspace?.slug ?? "")}`;
  async function load() {
    const result = await api<{ members: Member[]; invitations: Invitation[]; views: AccessView[] }>(`${endpoint}/members`);
    setMembers(result.members); setInvitations(result.invitations); setViews(result.views); setLoaded(true);
  }
  useEffect(() => { if (workspace?.canManage) void load().catch(cause => setError(message(cause))); }, [workspace?.slug, workspace?.canManage]);
  useSettingsNavigationGuard(workspace.canAdminister && (name !== savedDetails.name || visibility !== savedDetails.visibility || (ownerId || null) !== savedDetails.ownerId), busy);
  async function save(event: FormEvent) {
    event.preventDefault();
    if (!workspace.canAdminister || busy || refreshError) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const result = await api<{ workspace: Workspace }>(endpoint, { method: "PATCH", body: JSON.stringify({ name, visibility, ownerId: ownerId || null }) });
      setSavedDetails(result.workspace); setName(result.workspace.name); setVisibility(result.workspace.visibility); setOwnerId(result.workspace.ownerId ?? "");
      setNotice("Workspace updated");
    } catch (cause) { setError(message(cause)); setBusy(false); return; }
    await refreshSavedDetails();
  }
  async function refreshSavedDetails() {
    setBusy(true); setRefreshError("");
    try { await refreshMembers(); }
    catch (cause) { setRefreshError(`Workspace saved, but the view could not be refreshed: ${message(cause)}`); }
    finally { setBusy(false); }
  }
  async function remove(kind: "members" | "invitations", id: string, label: string) {
    if (!window.confirm(`Remove ${label} from this workspace?`)) return;
    setBusy(true); setError("");
    try { await api(`${endpoint}/${kind}/${encodeURIComponent(id)}`, { method: "DELETE" }); await load(); await refreshWorkspaces(); await refresh(); }
    catch (cause) { setError(message(cause)); } finally { setBusy(false); }
  }
  async function refreshMembers() {
    // Removal from a hidden workspace can make its detail endpoint disappear.
    // Refresh the visible list first and never keep privileged controls mounted.
    const result = await api<{ workspaces: Workspace[] }>("/api/workspaces");
    const current = result.workspaces.find(item => item.id === workspace?.id);
    try {
      if (current?.canManage) await load();
      else { setMembers([]); setSelectedMembers([]); }
      if (current && canEnterWorkspace(current)) await refresh();
    } finally { await refreshWorkspaces(); }
  }
  return <div className="workspace-settings">
    <header className="page-heading"><div><h1>Workspace settings</h1><p className="muted">{workspace.name} · {workspace.slug}</p></div></header>
    <ErrorNotice error={error} />{notice && <p className="workspace-notice" role="status">{notice}</p>}
    <form className="form-stack workspace-card" onSubmit={save}><fieldset disabled={busy || !workspace.canAdminister || !!refreshError} className="form-stack"><legend>Workspace details and ownership</legend>
      <label>Workspace name<input required maxLength={100} value={name} onChange={event => setName(event.target.value)} /></label><Visibility value={visibility} onChange={setVisibility} />
      <label>Workspace owner<select aria-label="Workspace owner" value={ownerId} disabled={!loaded} onChange={event => setOwnerId(event.target.value)}><option value="">No owner assigned</option>{ownerId && !members.some(member => member.userId === ownerId) && <option value={ownerId}>Current owner (loading member details)</option>}{members.map(member => <option key={member.userId} value={member.userId}>{member.name} ({member.email})</option>)}</select></label>
      <p className="muted">Ownership is separate from the Administrator/Member role. The owner has Full access and can manage members and project permissions. Ownership alone cannot change workspace details, ownership, administrator roles, or existing administrators; an owner who is also an administrator keeps those powers. Clear or transfer ownership before removing the owner’s membership.</p>
      {workspace.canAdminister ? <Button disabled={!loaded}>Save workspace</Button> : <p className="read-only-note">Only workspace or instance administrators can change these settings.</p>}
    </fieldset></form>
    <ErrorNotice error={refreshError} />{refreshError && <Button disabled={busy} variant="secondary" onClick={() => void refreshSavedDetails()}>Retry refresh</Button>}
    <section className="workspace-card"><header className="page-heading"><h2>Members</h2><Link className="btn btn-secondary" to={workspacePath(workspace.slug, "/settings/invitations/new")}>Invite member</Link></header>
      {!loaded && !error && <Loading />}
      {loaded && <PeopleSelection users={members} selected={selectedMembers} onChange={setSelectedMembers} isSelectable={id => workspace.canAdminister || members.find(member => member.id === id)?.role !== "admin"} profileBase={workspacePath(workspace.slug, "/settings/members")} profileLabel="Edit permissions"
        renderDetails={id => { const member = members.find(item => item.id === id)!; return `${member.isOwner ? "Workspace owner (Full access) · " : ""}${member.role} role · ${permissionLabel(member.defaultAccess)} default · ${member.projectAccess.length} project overrides · ${viewPermissionsLabel(member)}${member.systemRole === "admin" ? " · System administrator (Full access)" : ""}`; }} />}
    </section>
    {loaded && <BulkAccessEditor canAdminister={workspace.canAdminister} userIds={selectedMembers.filter(id => members.some(member => member.id === id && (workspace.canAdminister || member.role !== "admin")))} workspaces={[{ ...workspace, projects, views }]} fixedWorkspaceId={workspace.id} endpoint={`${endpoint}/members/bulk`} onSaved={async () => { setSelectedMembers([]); await refreshMembers(); }} />}
    <AddWorkspaceMembers endpoint={`${endpoint}/members/add`} views={views} onSaved={refreshMembers} />
    <section className="workspace-card"><h2>Pending invitations</h2>{invitations.length ? invitations.map(invitation => <div className="workspace-member" key={invitation.id}><div><strong>{invitation.email}</strong><p>{permissionLabel(invitation.defaultAccess)} default permissions · {invitation.projectAccess.length} project overrides · {viewPermissionsLabel(invitation)}</p></div><Button variant="ghost" disabled={busy} onClick={() => void remove("invitations", invitation.id, invitation.email)}>Revoke invitation</Button></div>) : <p className="muted">No pending invitations.</p>}</section>
    <PluginSettings workspace={workspace} members={loaded ? members : null} />
  </div>;
}
export function AdminWorkspacesPage() {
  const { user, refreshWorkspaces } = useWorkspace();
  const [workspaces, setWorkspaces] = useState<Workspace[] | null>(null);
  const [allow, setAllow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  useEffect(() => {
    if (user.role !== "admin") return;
    void Promise.all([api<{ workspaces: Workspace[] }>("/api/admin/workspaces"), api<{ allowUserWorkspaceCreation: boolean }>("/api/admin/workspace-settings")])
      .then(([result, settings]) => { setWorkspaces(result.workspaces); setAllow(settings.allowUserWorkspaceCreation); }).catch(cause => setError(message(cause)));
  }, [user.role]);
  if (user.role !== "admin") return <h1>Administrator access required</h1>;
  async function save() {
    setBusy(true); setError(""); setNotice("");
    try { await api("/api/admin/workspace-settings", { method: "PATCH", body: JSON.stringify({ allowUserWorkspaceCreation: allow }) }); await refreshWorkspaces(); setNotice("Workspace creation policy updated"); }
    catch (cause) { setError(message(cause)); } finally { setBusy(false); }
  }
  return <>
    <header className="page-heading"><div>
      <nav className="breadcrumbs" aria-label="Breadcrumb"><Link to="/admin">Administration</Link></nav>
      <h1>All workspaces</h1>
    </div></header>
    <section className="workspace-card form-stack"><h2>Workspace creation</h2><label className="checkbox-label"><input type="checkbox" checked={allow} disabled={busy || !workspaces} onChange={event => setAllow(event.target.checked)} />Allow users to create workspaces</label><p className="muted">{allow ? "Every signed-in user can create a workspace and becomes its administrator." : "Only application administrators can create workspaces."}</p><Button disabled={busy || !workspaces} onClick={() => void save()}>Save creation policy</Button></section>
    <ErrorNotice error={error} />{notice && <p className="workspace-notice" role="status">{notice}</p>}{!workspaces && !error && <Loading />}
    <div className="project-grid">{workspaces?.map(workspace => <article key={workspace.id} className="workspace-card"><h2>{workspace.name}</h2><p>{workspace.slug} · {workspace.visibility}</p><div className="workspace-card-links"><Link className="link" to={workspacePath(workspace.slug)}>Open workspace</Link><Link className="link" to={workspacePath(workspace.slug, "/settings")}>Manage workspace</Link></div></article>)}</div>
  </>;
}
