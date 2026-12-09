import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router-dom";
import { ShieldCheck, UserPlus } from "lucide-react";
import type { User, WorkspacePermissions } from "../../shared/types";
import type { AccessWorkspace, UserAccessProfile, UserMembership } from "../../shared/user-management";
import { api, message } from "../lib/api";
import { useWorkspace } from "../lib/workspace";
import { BulkAccessEditor, PeopleSelection } from "../components/bulk-access";
import { viewPermissionsLabel } from "../components/view-permission-fields";
import { Button, ErrorNotice, Loading } from "../components/ui/primitives";
import { useNotification } from "../components/ui/snackbar";

type Directory = { users: User[]; workspaces: AccessWorkspace[] };
const permissionLabels: Record<WorkspacePermissions, string> = {
  none: "No access", read: "Read", "create-issue": "Create issues",
  "read+create-issue": "Read and create issues", full: "Full",
};

function AdminRequired() {
  return <div className="empty-state"><ShieldCheck /><h1>Administrator access required</h1><p>Only system administrators can manage users across workspaces.</p></div>;
}

export function AdminUsersPage() {
  const { user } = useWorkspace();
  return user.role === "admin" ? <AdminUsersDirectory /> : <AdminRequired />;
}

function AdminUsersDirectory() {
  const { refresh: refreshWorkspace, refreshWorkspaces } = useWorkspace();
  const [directory, setDirectory] = useState<Directory | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [busy, setBusy] = useState(false);
  const [createError, setCreateError] = useState("");
  const notify = useNotification();
  const refresh = useCallback(async () => {
    const next = await api<Directory>("/api/admin/user-management");
    setDirectory(next);
    setSelected(ids => ids.filter(id => next.users.some(user => user.id === id)));
    setError("");
    await refreshWorkspace();
    await refreshWorkspaces();
  }, [refreshWorkspace, refreshWorkspaces]);
  useEffect(() => {
    let active = true;
    setError("");
    api<Directory>("/api/admin/user-management").then(next => {
      if (active) setDirectory(next);
    }).catch(cause => { if (active) setError(message(cause)); });
    return () => { active = false; };
  }, [retry]);

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    setBusy(true);
    setCreateError("");
    try {
      await api("/api/admin/users", { method: "POST", body: JSON.stringify(Object.fromEntries(new FormData(form))) });
      form.reset();
      notify("Local user created. Share their credentials securely.");
      try { await refresh(); }
      catch (cause) { setError(`User created, but the directory could not be refreshed: ${message(cause)}`); }
    } catch (cause) { setCreateError(message(cause)); }
    finally { setBusy(false); }
  }

  return <>
    <header className="page-heading"><div>
      <nav className="breadcrumbs" aria-label="Breadcrumb"><Link to="/admin">Administration</Link></nav>
      <h1>Manage users</h1><p className="muted">Find accounts, inspect access, and manage workspace memberships in bulk.</p>
    </div></header>
    <ErrorNotice error={error} />
    {error && <Button onClick={() => setRetry(value => value + 1)}>Retry directory</Button>}
    {!directory && !error && <Loading />}
    {directory && <>
      <section className="workspace-card">
        <h2>Users <span className="count">{directory.users.length}</span></h2>
        <p className="muted">Select up to 100 users, or open a profile to review their effective access.</p>
        <PeopleSelection users={directory.users} selected={selected} onChange={setSelected} profileBase="/admin/users" />
      </section>
      <BulkAccessEditor userIds={selected} workspaces={directory.workspaces} endpoint="/api/admin/users/bulk" allowAdd onSaved={refresh} />
    </>}
    <section className="workspace-card">
      <h2><UserPlus size={20} /> Create local user</h2>
      <p className="muted">New accounts have no workspace memberships. After creation, select the user above to grant access.</p>
      <ErrorNotice error={createError} />
      <form className="form-stack" onSubmit={create}>
        <fieldset disabled={busy} className="form-stack">
          <label>Full name<input name="name" maxLength={100} required autoComplete="off" /></label>
          <label>Email address<input name="email" maxLength={254} type="email" required autoComplete="off" /></label>
          <label>Temporary password<input name="password" type="password" required minLength={12} maxLength={1024} autoComplete="new-password" /></label>
          <small className="muted">Use at least 12 characters and share credentials securely.</small>
          <Button disabled={busy}>{busy ? "Creating…" : "Create user"}</Button>
        </fieldset>
      </form>
    </section>
  </>;
}

export function AdminUserProfilePage() {
  const { user } = useWorkspace();
  const { userId } = useParams<{ userId: string }>();
  if (user.role !== "admin") return <AdminRequired />;
  if (!userId) return <ErrorNotice error="No user selected." />;
  return <AdminUserProfile key={userId} userId={userId} />;
}

function AdminUserProfile({ userId }: { userId: string }) {
  const { refresh: refreshWorkspace, refreshWorkspaces } = useWorkspace();
  const [data, setData] = useState<{ profile: UserAccessProfile; directory: Directory } | null>(null);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const load = useCallback(async () => {
    const [profile, directory] = await Promise.all([
      api<UserAccessProfile>(`/api/admin/users/${encodeURIComponent(userId)}`),
      api<Directory>("/api/admin/user-management"),
    ]);
    return { profile, directory };
  }, [userId]);
  const refresh = useCallback(async () => {
    setData(await load()); setError("");
    await refreshWorkspace(); await refreshWorkspaces();
  }, [load, refreshWorkspace, refreshWorkspaces]);
  useEffect(() => {
    let active = true;
    setError("");
    load().then(next => { if (active) setData(next); }).catch(cause => { if (active) setError(message(cause)); });
    return () => { active = false; };
  }, [load, retry]);

  const profile = data?.profile;
  const isSystemAdmin = profile?.user.role === "admin";
  return <>
    <header className="page-heading"><div>
      <nav className="breadcrumbs" aria-label="Breadcrumb"><Link to="/admin">Administration</Link><span className="breadcrumb-separator" aria-hidden="true">/</span><Link to="/admin/users">Users</Link></nav>
      <h1>User profile</h1><p className="muted">Account details and effective access across workspaces.</p>
    </div></header>
    <ErrorNotice error={error} />
    {error && <Button onClick={() => setRetry(value => value + 1)}>Retry profile</Button>}
    {!data && !error && <Loading />}
    {data && profile && <>
      <section className="workspace-card access-profile">
        <h2>{profile.user.name}</h2>
        <dl>
          <dt>Email</dt><dd>{profile.user.email}</dd>
          <dt>Global role</dt><dd>{isSystemAdmin ? "System administrator" : "Member"}</dd>
          <dt>Created</dt><dd><time dateTime={profile.user.createdAt}>{new Date(profile.user.createdAt).toLocaleString()}</time></dd>
        </dl>
        {isSystemAdmin && <p>System administrators retain implicit Full access to every workspace and project, even without membership. Membership roles, defaults, overrides, and removal cannot restrict this access.</p>}
      </section>
      <section className="workspace-card">
        <h2>Workspace memberships <span className="count">{profile.memberships.length}</span></h2>
        {!profile.memberships.length && <p>{isSystemAdmin ? "No explicit memberships. Implicit administrator access is shown below." : "No workspace memberships. This account has no workspace or project access."}</p>}
        {data.directory.workspaces.filter(workspace => isSystemAdmin || profile.memberships.some(member => member.workspaceId === workspace.id)).map(workspace => <WorkspaceAccess key={workspace.id} workspace={workspace} membership={profile.memberships.find(member => member.workspaceId === workspace.id)} isSystemAdmin={Boolean(isSystemAdmin)} />)}
      </section>
      <BulkAccessEditor userIds={[userId]} workspaces={data.directory.workspaces} endpoint="/api/admin/users/bulk" allowAdd onSaved={refresh} />
    </>}
  </>;
}

function WorkspaceAccess({ workspace, membership, isSystemAdmin }: { workspace: AccessWorkspace; membership?: UserMembership; isSystemAdmin: boolean }) {
  const administrator = isSystemAdmin || membership?.role === "admin";
  const manager = administrator || membership?.isOwner;
  return <details className="access-profile">
    <summary>{workspace.name}{membership ? ` — ${membership.isOwner ? "Workspace owner · " : ""}${membership.role === "admin" ? "Workspace administrator" : "Member"}` : " — Implicit system administrator access"}</summary>
    {membership && <p>Stored workspace default: <strong>{permissionLabels[membership.defaultAccess]}</strong>{manager ? " (owner/administrator Full access takes precedence)" : ""}.</p>}
    {membership && <p>Shared-view access: <strong>{manager ? "All shared views · Read + write" : viewPermissionsLabel(membership)}</strong>. Private views remain owner-only; view creators retain control while members.</p>}
    {!workspace.projects.length && <p className="muted">No projects in this workspace.</p>}
    <ul className="access-profile-projects">
      {workspace.projects.map(project => {
        const override = membership?.projectAccess.find(entry => entry.projectId === project.id);
        const effective = manager ? "full" : override?.access ?? membership?.defaultAccess ?? "none";
        const source = isSystemAdmin ? "system administrator" : membership?.isOwner ? "workspace owner" : administrator ? "workspace administrator" : override ? "project override" : "inherited workspace default";
        return <li key={project.id}>
          <strong>{project.name}</strong>{project.archivedAt && <span className="tag">Archived</span>}
          <div>{permissionLabels[effective]} — {source}</div>
          {manager && override && <small className="muted">Stored project override: {permissionLabels[override.access]} (does not restrict owner/administrator access).</small>}
          {project.archivedAt && <small className="muted">Archived projects remain read-only.</small>}
        </li>;
      })}
    </ul>
  </details>;
}
