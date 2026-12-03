import { useState } from "react";
import type { ViewPermissions } from "../../shared/views";
import type { AccessView } from "../../shared/user-management";

export const emptyViewPermissions: ViewPermissions = { viewScope: "selected", viewPermission: "read", viewIds: [] };
export function viewPermissionsLabel(value: ViewPermissions) {
  return `${value.viewScope === "all" ? "All current and future shared views" : `${value.viewIds.length} selected shared view(s)`} · ${value.viewPermission === "write" ? "Read + write" : "Read only"}`;
}
export function ViewPermissionFields({ value, onChange, views }: {
  value: ViewPermissions;
  onChange: (value: ViewPermissions) => void;
  views: AccessView[];
}) {
  const [search, setSearch] = useState("");
  const visible = views.filter(view => view.name.toLowerCase().includes(search.trim().toLowerCase()));
  return <fieldset className="form-stack"><legend>View access</legend>
    <label>View scope<select aria-label="View scope" value={value.viewScope} onChange={event => onChange({ ...value, viewScope: event.target.value as ViewPermissions["viewScope"], viewIds: [] })}>
      <option value="selected">Only selected shared views</option><option value="all">All current and future shared views</option>
    </select></label>
    <label>View permissions<select aria-label="View permissions" value={value.viewPermission} onChange={event => onChange({ ...value, viewPermission: event.target.value as ViewPermissions["viewPermission"] })}>
      <option value="read">Read only</option><option value="write">Read + write</option>
    </select></label>
    {value.viewScope === "selected" && <>
      <label>Search shared views<input type="search" value={search} onChange={event => setSearch(event.target.value)} /></label>
      <p className="muted">{value.viewIds.length} selected · {visible.length} of {views.length} shown. Search does not change the selection. No selections means no shared-view access.</p>
      <div className="workspace-project-grants">{visible.map(view => <label className="checkbox-label" key={view.id}>
        <input type="checkbox" aria-label={`Access to ${view.name}`} checked={value.viewIds.includes(view.id)} disabled={value.viewIds.length >= 1000 && !value.viewIds.includes(view.id)}
          onChange={event => onChange({ ...value, viewIds: event.target.checked ? [...value.viewIds, view.id] : value.viewIds.filter(id => id !== view.id) })} />
        <span>{view.name} · {view.kind === "table" ? "Table" : view.kind === "board" ? "Board" : "Canvas"}</span>
      </label>)}</div>
      {!visible.length && <p className="muted">{views.length ? "No matching shared views." : "No workspace-shared views yet."}</p>}
    </>}
    <p className="muted">Private views stay owner-only. View permissions control saved layouts and settings, not issue/project access. Each person sees only issues they can already access. Members can create their own private views; all-views Read + write also allows creating shared views.</p>
    <p className="muted">Workspace owners and administrators can manage all shared views. View creators retain control of their own views while they remain workspace members.</p>
  </fieldset>;
}
