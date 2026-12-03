import { useWorkspace } from "../lib/workspace";
import { NotificationList } from "../components/notifications";

export function NotificationsPage() {
  const { workspace } = useWorkspace();
  return <section className="notifications-page">
    <header className="page-heading">
      <div>
        <h1>Notifications</h1>
        <p className="muted">Mentions of you, changes and comments on issues you are mentioned in, and edit access to projects, from all your workspaces. Opening an issue marks its notifications as read.</p>
      </div>
    </header>
    <NotificationList variant="page" workspaceSlug={workspace?.slug ?? null} />
  </section>;
}
