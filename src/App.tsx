import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type Ref } from "react";
import { createBrowserRouter, RouterProvider, Link, NavLink, Navigate, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { Building2, LayoutGrid, Columns3, ChartNoAxesCombined, List, Plus, Search, Settings, Menu, X, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import type { AuthStatus, Project, User, Workspace } from "../shared/types";
import { canCreateIssues } from "../shared/access";
import { api, AUTH_EXPIRED_EVENT, message, setApiWorkspace, getApiWorkspace } from "./lib/api";
import { WorkspaceContext, WorkspaceSelector, workspacePath, canEnterWorkspace, canCreateInWorkspace, useWorkspace, confirmWorkspaceSwitch } from "./lib/workspace";
import { PinnedProjectsProvider } from "./lib/pinned-projects";
import { NotificationsProvider, useNotifications } from "./lib/notifications";
import { NotificationsNavItem } from "./components/notifications";
import { SidebarProjects } from "./components/pinned-projects";
import { ProfileMenu } from "./components/profile-menu";
import { IssueHoverCards } from "./components/issue-hover-card";
import { useNavigationWidth } from "./lib/use-navigation-width";
import { NavigationProvider } from "./lib/navigation";
import { confirmUnsavedChanges, UnsavedChangesGuard } from "./lib/unsaved-changes";
import { ensureHistoryEntryKey } from "./lib/use-scroll-memory";
import { IssueCreationProvider, useIssueCreation } from "./lib/issue-creation";
import { NEW_ISSUE_KEYS, SEARCH_KEYS, newIssueTooltip, searchShortcutLabel, searchTooltip } from "./lib/issue-shortcuts";
import { GlobalSearchProvider, useOpenGlobalSearch } from "./components/global-search";
import { Tooltip, TooltipProvider } from "./components/ui/tooltip";
import { NotificationProvider } from "./components/ui/snackbar";
import { Button, ErrorNotice, Loading } from "./components/ui/primitives";
import { ThreadlineIcon } from "./components/brand";
import { AuthPage } from "./pages/auth";
import { ProjectsPage } from "./pages/projects";
import { WorkspacesPage, WorkspaceSettingsPage, WorkspaceMemberPage, AdminWorkspacesPage } from "./pages/workspaces";
const ProjectSettingsPage = lazy(() => import("./pages/project-settings").then(module => ({ default: module.ProjectSettingsPage })));
const IssuesPage = lazy(() => import("./pages/issues").then(module => ({ default: module.IssuesPage })));
const StatisticsPage = lazy(() => import("./pages/statistics").then(module => ({ default: module.StatisticsPage })));
const ViewsPage = lazy(() => import("./pages/views").then(module => ({ default: module.ViewsPage })));
const ViewPage = lazy(() => import("./pages/views").then(module => ({ default: module.ViewPage })));
const LegacyViewRedirect = lazy(() => import("./pages/views").then(module => ({ default: module.LegacyViewRedirect })));
const DetailPage = lazy(() => import("./pages/detail").then(module => ({ default: module.DetailPage })));
const AdminPage = lazy(() => import("./pages/admin").then(module => ({ default: module.AdminPage })));
const AdminUsersPage = lazy(() => import("./pages/admin-users").then(module => ({ default: module.AdminUsersPage })));
const AdminUserProfilePage = lazy(() => import("./pages/admin-users").then(module => ({ default: module.AdminUserProfilePage })));
const ApiAccessPage = lazy(() => import("./pages/api-access").then(module => ({ default: module.ApiAccessPage })));
const DeviceAuthorizationPage = lazy(() => import("./pages/device-authorization").then(module => ({ default: module.DeviceAuthorizationPage })));
const NotificationsPage = lazy(() => import("./pages/notifications").then(module => ({ default: module.NotificationsPage })));
const StandaloneCreateIssue = lazy(() => import("./components/create-issue-dialog").then(module => ({ default: module.CreateIssueDialog })));

const navigationClosedKey = "issue-tracker:navigation-closed";

function SidebarSearch() {
  const open = useOpenGlobalSearch();
  if (!open) return null;
  return <Tooltip content={searchTooltip()}><button type="button" className="nav-item sidebar-search" onClick={open}
    aria-label="Search" aria-keyshortcuts={SEARCH_KEYS} aria-haspopup="dialog">
    <Search size={14} strokeWidth={1.75} /><span>Search</span><kbd>{searchShortcutLabel().key}</kbd>
  </button></Tooltip>;
}
function SidebarCreateIssue() {
  const open = useIssueCreation();
  const { workspace, projects } = useWorkspace();
  if (!canCreateInWorkspace(workspace) && !projects.some(p => canCreateIssues(p.access) && !p.archivedAt)) return null;
  return <Tooltip content={newIssueTooltip()}><button type="button" className="nav-item sidebar-create-issue" onClick={open}
    aria-label="Create issue (Alt+N)" aria-keyshortcuts={NEW_ISSUE_KEYS}>
    <Plus size={14} strokeWidth={1.9} /><span>New issue</span><kbd>Alt N</kbd>
  </button></Tooltip>;
}
/** Reopens closed navigation; a dot shows unread notifications behind it. */
function OpenNavigationButton({ desktop, open, onOpen, buttonRef }: { desktop: boolean; open: boolean; onOpen: () => void; buttonRef: Ref<HTMLButtonElement> }) {
  const { unreadCount } = useNotifications();
  const label = unreadCount ? `Open navigation, ${unreadCount} unread notification${unreadCount === 1 ? "" : "s"}` : "Open navigation";
  return <Tooltip content={desktop ? label : null}><button ref={buttonRef} type="button" className="icon-button menu-button" aria-label={label} aria-expanded={open} aria-controls="workspace-navigation" onClick={onOpen}>
    {desktop ? <PanelLeftOpen size={20} /> : <Menu size={20} />}
    {unreadCount > 0 && <span className="menu-button-badge" aria-hidden="true" />}
  </button></Tooltip>;
}
function AppContent() {
  const [auth, setAuth] = useState<AuthStatus | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [allowUserWorkspaceCreation, setAllowUserWorkspaceCreation] = useState(false);
  const [ready, setReady] = useState(false);
  const [selectedSlug, setSelectedSlug] = useState<string | null>(null);
  const [loadedSlug, setLoadedSlug] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [mobile, setMobile] = useState(false);
  const [desktopNavigationClosed, setDesktopNavigationClosed] = useState(() => {
    try { return localStorage.getItem(navigationClosedKey) === "true"; }
    catch { return false; }
  });
  const navigation = useNavigationWidth(!!auth?.user && ready && !desktopNavigationClosed);
  const navigationOpen = navigation.desktop ? !desktopNavigationClosed : mobile;
  const menuButton = useRef<HTMLButtonElement>(null);
  const mobileTrigger = useRef<HTMLButtonElement>(null);
  const closeNavigation = useRef<HTMLButtonElement>(null);
  const wasNavigationOpen = useRef(navigationOpen);
  useEffect(() => {
    if (navigationOpen !== wasNavigationOpen.current) {
      if (navigationOpen) closeNavigation.current?.focus();
      else ((navigation.desktop ? null : mobileTrigger.current) ?? menuButton.current)?.focus();
    }
    wasNavigationOpen.current = navigationOpen;
  }, [navigationOpen, navigation.desktop]);
  useEffect(() => { if (navigation.desktop) setMobile(false); }, [navigation.desktop]);
  function setNavigationOpen(open: boolean) {
    if (!navigation.desktop) { setMobile(open); return; }
    setDesktopNavigationClosed(!open);
    try { localStorage.setItem(navigationClosedKey, String(!open)); }
    catch { /* Navigation remains usable when browser storage is blocked. */ }
  }
  const location = useLocation();
  const navigate = useNavigate();
  const routeSlug = /^\/w\/([^/]+)(?:\/|$)/.exec(location.pathname)?.[1];
  const requestedSlug = routeSlug ? (/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(routeSlug) ? routeSlug : null) : selectedSlug;
  const workspace = workspaces.find(item => item.slug === requestedSlug && canEnterWorkspace(item)) ?? null;
  const slug = workspace?.slug ?? null;
  const base = slug ? workspacePath(slug) : "/workspaces";
  const recheckingAuth = useRef(false);
  const reload = useCallback(async () => {
    setError("");
    setReady(false);
    setWorkspaces([]); setSelectedSlug(null); setLoadedSlug(null); setApiWorkspace(null);
    setAuth(await api<AuthStatus>("/api/auth/status"));
  }, []);
  const refreshWorkspaces = useCallback(async () => {
    const result = await api<{ workspaces: Workspace[]; allowUserWorkspaceCreation: boolean }>("/api/workspaces");
    setWorkspaces(result.workspaces);
    setAllowUserWorkspaceCreation(result.allowUserWorkspaceCreation);
    setSelectedSlug(current => {
      let remembered = current;
      if (!remembered && auth?.user) try { remembered = localStorage.getItem(`threadline:workspace:${auth.user.id}`); } catch {}
      return result.workspaces.find(item => item.slug === remembered && canEnterWorkspace(item))?.slug
        ?? result.workspaces.find(canEnterWorkspace)?.slug ?? null;
    });
    setReady(true);
  }, [auth?.user?.id]);
  const refresh = useCallback(async () => {
    const currentSlug = getApiWorkspace();
    if (!currentSlug) return;
    const [p, u] = await Promise.all([api<{ projects: Project[] }>("/api/projects"), api<{ users: User[] }>("/api/users")]);
    if (getApiWorkspace() !== currentSlug) return;
    setProjects(p.projects); setUsers(u.users); setLoadedSlug(currentSlug);
  }, []);
  const updateProject = useCallback((project: Project) => {
    if (project.workspaceSlug !== getApiWorkspace()) return;
    setProjects(current => project.access ? current.map(item => item.id === project.id ? project : item) : current.filter(item => item.id !== project.id));
  }, []);
  const selectWorkspace = useCallback((next: string) => {
    if (!workspaces.some(item => item.slug === next && canEnterWorkspace(item)) || next === slug || !confirmWorkspaceSwitch()) return;
    if (location.pathname === "/new") {
      setApiWorkspace(next);
      setProjects([]); setUsers([]); setLoadedSlug(null); setSelectedSlug(next);
    } else {
      // Let page navigation guards decide first. The slug effect invalidates the
      // old scope after navigation; scopedReady prevents mounting stale children.
      navigate(workspacePath(next));
    }
  }, [workspaces, auth?.user, location.pathname, navigate, slug]);
  useEffect(() => {
    function expireSession() {
      if (recheckingAuth.current) return;
      recheckingAuth.current = true;
      setAuth(null); setProjects([]); setUsers([]); setMobile(false);
      void reload().catch(e => setError(message(e))).finally(() => { recheckingAuth.current = false; });
    }
    window.addEventListener(AUTH_EXPIRED_EVENT, expireSession);
    return () => window.removeEventListener(AUTH_EXPIRED_EVENT, expireSession);
  }, [reload]);
  useEffect(() => { void reload().catch(e => setError(message(e))); }, [reload]);
  useEffect(() => { if (auth?.user) void refreshWorkspaces().catch(e => setError(message(e))); }, [auth, refreshWorkspaces]);
  useEffect(() => {
    setApiWorkspace(slug);
    setProjects([]); setUsers([]); setLoadedSlug(null); setError("");
    if (!slug) return;
    setSelectedSlug(slug);
    if (auth?.user) try { localStorage.setItem(`threadline:workspace:${auth.user.id}`, slug); } catch {}
    let active = true;
    void refresh().catch(e => { if (active && e?.name !== "AbortError") setError(message(e)); });
    return () => { active = false; };
  }, [slug, refresh, auth?.user?.id]);
  useEffect(() => setMobile(false), [location.pathname]);
  useEffect(() => {
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape" && !event.defaultPrevented) setMobile(false); };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, []);
  async function logout() {
    if (!confirmUnsavedChanges()) return;
    try { await api("/api/auth/logout", { method: "POST" }); setProjects([]); setUsers([]); await reload(); }
    catch (cause) { setError(message(cause)); }
  }
  const scopedUsers = loadedSlug === slug ? users : emptyUsers;
  const scopedProjects = loadedSlug === slug ? projects : emptyProjects;
  const workspaceValue = useMemo(() => (auth?.user ? {
    user: auth.user,
    users: scopedUsers,
    projects: scopedProjects,
    workspace,
    workspaces,
    allowUserWorkspaceCreation,
    selectWorkspace,
    refreshWorkspaces,
    refresh,
    updateProject,
  } : null), [
    auth?.user,
    scopedUsers,
    scopedProjects,
    workspace,
    workspaces,
    allowUserWorkspaceCreation,
    selectWorkspace,
    refreshWorkspaces,
    refresh,
    updateProject,
  ]);
  if (!auth) return <main className="bootstrap">{error ? <><ErrorNotice error={error} /><Button onClick={() => void reload().catch(e => setError(message(e)))}>Retry connection</Button></> : <Loading />}</main>;
  if (!auth.user) return <AuthPage status={auth} reload={reload} />;
  if (!ready) return <main className="bootstrap">{error ? <><ErrorNotice error={error} /><Button onClick={() => void refreshWorkspaces().catch(e => setError(message(e)))}>Retry workspace</Button><Button variant="ghost" onClick={() => void logout()}>Sign out</Button></> : <Loading />}</main>;
  const scopedReady = !slug || loadedSlug === slug;
  // Do not mount request-owning children until the new scope is installed and loaded.
  if (!scopedReady) return <main className="bootstrap"><ErrorNotice error={error} />{error ? <><Button onClick={() => void refresh().catch(e => setError(message(e)))}>Retry workspace</Button><Link to="/workspaces">Browse workspaces</Link></> : <Loading />}</main>;
  const value = workspaceValue!;
  if (location.pathname === "/new" && workspace && scopedReady) return <WorkspaceContext.Provider value={value}>
    <Suspense fallback={<Loading />}><StandaloneCreateIssue key={`${auth.user.id}:${slug}`} standalone onSignOut={() => void logout()} onCreated={() => {}} onClose={() => {}} canViewIssue={() => true} /></Suspense>
    <ErrorNotice error={error} />
  </WorkspaceContext.Provider>;
  return <WorkspaceContext.Provider value={value}><NotificationsProvider key={auth.user.id} userId={auth.user.id}
    onProjectAccessChange={() => void refresh().catch(() => { /* The next refresh catches up. */ })}>
    <PinnedProjectsProvider key={`${auth.user.id}:${slug}`}><IssueCreationProvider key={slug ?? "none"}><GlobalSearchProvider key={slug ?? "none"}><NavigationProvider desktop={navigation.desktop} open={navigationOpen} openNavigation={() => setNavigationOpen(true)} mobileTriggerRef={mobileTrigger}>
      <a className="skip-link" href="#main-content">Skip to content</a>
      <div className={`app-shell${!navigationOpen ? " is-navigation-closed" : ""}${navigation.resizing ? " is-resizing-navigation" : ""}`} style={{ "--navigation-width": `${navigation.width}px` } as CSSProperties}>
        {mobile && <button className="nav-backdrop" aria-label="Close navigation" onClick={() => setMobile(false)} />}
        <aside id="workspace-navigation" className={`sidebar ${mobile ? "is-open" : ""}`} inert={!navigationOpen}>
          <div className="sidebar-header">
            <Link to={base} className="brand"><ThreadlineIcon size={22} className="brand-mark" />Threadline</Link>
            <Tooltip content={navigation.desktop ? "Close navigation" : null}><button ref={closeNavigation} type="button" className="icon-button" aria-label="Close navigation" aria-expanded={navigationOpen} aria-controls="workspace-navigation" onClick={() => setNavigationOpen(false)}>
              {navigation.desktop ? <PanelLeftClose size={15} strokeWidth={1.75} /> : <X size={16} strokeWidth={1.75} />}
            </button></Tooltip>
          </div>
          <WorkspaceSelector />
          {workspace && scopedReady && <div className="sidebar-utilities">
            <SidebarSearch />
            <SidebarCreateIssue />
          </div>}
          <nav aria-label="Workspace">
            <NotificationsNavItem popover={navigation.desktop} workspaceSlug={slug} />
            {workspace && scopedReady && <>
              <NavLink end to={workspacePath(slug!, "/issues")} className="nav-item"><List size={15} strokeWidth={1.75} /><span>All issues</span></NavLink>
              <NavLink to={workspacePath(slug!, "/views")} className="nav-item"><Columns3 size={15} strokeWidth={1.75} /><span>Views</span></NavLink>
              <NavLink end to={base} className="nav-item"><LayoutGrid size={15} strokeWidth={1.75} /><span>All projects</span></NavLink>
              <NavLink to={workspacePath(slug!, "/statistics")} className="nav-item"><ChartNoAxesCombined size={15} strokeWidth={1.75} /><span>Statistics</span></NavLink>
              <SidebarProjects projects={value.projects} />
              <div className="sidebar-nav-footer">
                {workspace.canManage && <NavLink to={workspacePath(slug!, "/settings")} className="nav-item"><Settings size={15} strokeWidth={1.75} /><span>Workspace settings</span></NavLink>}
                <NavLink to="/workspaces" className="nav-item"><Building2 size={15} strokeWidth={1.75} /><span>Browse workspaces</span></NavLink>
              </div>
            </>}
            {(!workspace || !scopedReady) && <NavLink to="/workspaces" className="nav-item"><Building2 size={15} strokeWidth={1.75} /><span>Browse workspaces</span></NavLink>}
          </nav>
          <div className="sidebar-bottom">
            <ProfileMenu user={auth.user} navigationOpen={navigationOpen} onSignOut={() => void logout()} />
          </div>
          {navigation.desktop && navigationOpen && <div className="navigation-resizer" {...navigation.separatorProps} />}
        </aside>
        <div className="main-shell" inert={mobile && !navigation.desktop}>
        <main id="main-content" tabIndex={-1} className="main-content">
          <OpenNavigationButton desktop={navigation.desktop} open={navigationOpen} onOpen={() => setNavigationOpen(true)} buttonRef={menuButton} />
          <ErrorNotice error={error} /><Suspense fallback={<Loading />}>
          {routeSlug && !workspace ? <section className="empty-state"><h1>Workspace unavailable</h1><p>You do not have access to this workspace. Ask its administrator for an invitation.</p><Link to="/workspaces">Browse workspaces</Link></section>
            : !scopedReady ? <><Loading />{error && <Button onClick={() => void refresh().catch(e => setError(message(e)))}>Retry workspace</Button>}</>
            : <Routes key={slug ?? "none"}>
              <Route path="/w/:workspaceSlug/projects" element={<ProjectsPage />} />
              <Route path="/w/:workspaceSlug/issues" element={<IssuesPage />} />
              <Route path="/w/:workspaceSlug/statistics" element={<StatisticsPage />} />
              <Route path="/w/:workspaceSlug/views" element={<ViewsPage />} />
              <Route path="/w/:workspaceSlug/views/:viewId" element={<ViewPage />} />
              <Route path="/w/:workspaceSlug/canvas" element={<LegacyViewRedirect />} />
              <Route path="/w/:workspaceSlug/boards" element={<LegacyViewRedirect />} />
              <Route path="/w/:workspaceSlug/boards/:boardId" element={<LegacyViewRedirect />} />
              <Route path="/w/:workspaceSlug/workspace-boards" element={<LegacyViewRedirect />} />
              <Route path="/w/:workspaceSlug/workspace-boards/:boardId" element={<LegacyViewRedirect />} />
              <Route path="/w/:workspaceSlug/projects/:slug" element={<IssuesPage />} />
              <Route path="/w/:workspaceSlug/projects/:slug/list" element={<IssuesPage view="list" />} />
              <Route path="/w/:workspaceSlug/projects/:slug/board" element={<IssuesPage view="board" />} />
              <Route path="/w/:workspaceSlug/projects/:slug/settings" element={<ProjectSettingsPage />} />
              <Route path="/w/:workspaceSlug/issues/:number" element={<DetailPage />} />
              <Route path="/w/:workspaceSlug/settings" element={<WorkspaceSettingsPage />} />
              <Route path="/w/:workspaceSlug/settings/members/:userId" element={<WorkspaceMemberPage />} />
              <Route path="/w/:workspaceSlug/settings/invitations/new" element={<WorkspaceMemberPage />} />
              <Route path="/workspaces" element={<WorkspacesPage />} />
              <Route path="/new" element={<WorkspacesPage />} />
              <Route path="/admin/workspaces" element={<AdminWorkspacesPage />} />
              <Route path="/admin/users" element={<AdminUsersPage />} />
              <Route path="/admin/users/:userId" element={<AdminUserProfilePage />} />
              <Route path="/admin" element={<AdminPage />} />
              <Route path="/settings/api-access" element={<ApiAccessPage />} />
              <Route path="/notifications" element={<NotificationsPage />} />
              <Route path="/cli/authorize" element={<DeviceAuthorizationPage />} />
              <Route path="/" element={<Navigate to={base} replace />} />
              <Route path="*" element={<section className="empty-state"><h1>Page not found</h1><Link className="btn btn-primary" to={base}>Back to projects</Link></section>} />
            </Routes>}
        </Suspense></main></div>
      </div>
      <IssueHoverCards />
    </NavigationProvider></GlobalSearchProvider></IssueCreationProvider></PinnedProjectsProvider>
  </NotificationsProvider></WorkspaceContext.Provider>;
}
// Before the router reads the first entry, so remembered scroll positions stay per entry.
ensureHistoryEntryKey();
const emptyUsers: User[] = [];
const emptyProjects: Project[] = [];
const router = createBrowserRouter([
  { path: "*", element: <TooltipProvider><UnsavedChangesGuard /><NotificationProvider><AppContent /></NotificationProvider></TooltipProvider> },
]);
export default function App() {
  return <RouterProvider router={router} />;
}
