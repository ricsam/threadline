import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import type { Project, WorkspaceMember } from "../../shared/types";
import { permissionLabel } from "../../shared/access";
import { api, message } from "../lib/api";
import { useWorkspace, workspacePath } from "../lib/workspace";
import { Button, ErrorNotice, Loading } from "./ui/primitives";
import { BulkAccessEditor, PeopleSelection } from "./bulk-access";

export function ProjectPeople({ project }: { project: Project }) {
  const { workspace, refresh, refreshWorkspaces } = useWorkspace();
  const [members, setMembers] = useState<WorkspaceMember[] | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const endpoint = `/api/workspaces/${encodeURIComponent(workspace!.slug)}/members`;
  useEffect(() => {
    const controller = new AbortController();
    setError(""); setMembers(null);
    void api<{ members: WorkspaceMember[] }>(endpoint, { signal: controller.signal }).then(result => { if (!controller.signal.aborted) setMembers(result.members); })
      .catch(cause => { if (!controller.signal.aborted) setError(message(cause)); });
    return () => controller.abort();
  }, [endpoint, attempt]);
  async function reload() {
    setMembers((await api<{ members: WorkspaceMember[] }>(endpoint)).members);
    setSelected([]);
    await refresh(); await refreshWorkspaces();
  }
  return <>
    <section className="workspace-card"><h2>Project people</h2><p className="muted">Select workspace members to grant, change, or remove access to {project.name}. Members with no access are included so you can add them to this project. The project's owner and editors keep Full access whatever their permissions here say; change their roles under Owner and editors.</p>
      <p><Link className="link" to={workspacePath(workspace!.slug, "/settings")}>Add or invite users to the workspace</Link></p>
      <ErrorNotice error={error} />{!members && (error ? <Button onClick={() => setAttempt(value => value + 1)}>Retry members</Button> : <Loading />)}
      {members && <PeopleSelection users={members} selected={selected} onChange={setSelected} isSelectable={id => !!workspace?.canAdminister || members.find(member => member.id === id)?.role !== "admin"} renderDetails={id => {
        const member = members.find(item => item.id === id)!;
        const override = member.projectAccess.find(grant => grant.projectId === project.id);
        return member.systemRole === "admin" ? "Full — system administrator" : member.isOwner ? "Full — workspace owner" : member.role === "admin" ? "Full — workspace administrator"
          : project.ownerId === member.id ? "Full — project owner" : project.editors.some(editor => editor.id === member.id) ? "Full — project editor"
          : `${permissionLabel(override?.access ?? member.defaultAccess)} — ${override ? "project override" : "inherited default"}`;
      }} />}
    </section>
    {members && <BulkAccessEditor canAdminister={workspace!.canAdminister} userIds={selected.filter(id => workspace!.canAdminister || members.find(member => member.id === id)?.role !== "admin")} workspaces={[{ ...workspace!, projects: [project] }]} fixedWorkspaceId={workspace!.id} fixedProjectId={project.id} endpoint={`${endpoint}/bulk`} onSaved={reload} />}
  </>;
}
