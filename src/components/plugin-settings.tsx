import { useEffect, useState, type FormEvent } from "react";
import { PLUGIN_MEMBERS_LIMIT, type PluginAdminSettings, type PluginField, type PluginMembers } from "../../shared/plugins";
import type { Workspace, WorkspaceMember } from "../../shared/types";
import { api, message } from "../lib/api";
import { useWorkspace } from "../lib/workspace";
import { Button, ErrorNotice, Loading } from "./ui/primitives";
import { useNotification } from "./ui/snackbar";
import { GithubPullRequests } from "./github-pull-requests";
import { GitMcpChanges } from "./gitmcp-changes";
import { PeopleSelection } from "./bulk-access";
import "./plugins.css";

type Person = Pick<WorkspaceMember, "id" | "name" | "email">;
function initialValues(plugin: PluginAdminSettings): Record<string, unknown> {
  return Object.fromEntries(plugin.fields.map((field) => [field.name, field.type === "secret" ? "" : plugin.values[field.name] ?? (field.type === "project-table" ? [] : "")]));
}
/**
 * The selected people who are still members: someone removed from the workspace
 * on this page leaves every selection on the server, and so leaves the draft too.
 */
const currentMembers = (members: PluginMembers, people: Person[] | null) =>
  people ? members.userIds.filter((id) => people.some((person) => person.id === id)) : members.userIds;
/**
 * Who gets a plugin the workspace enables: every member, or the selected ones.
 * A selection is kept while Every member is chosen, until the form is saved.
 */
function PluginMembersField({ plugin, members, onChange, people, canEdit }: {
  plugin: PluginAdminSettings;
  members: PluginMembers;
  onChange: (members: PluginMembers) => void;
  /** The workspace's members; null while they load. */
  people: Person[] | null;
  canEdit: boolean;
}) {
  const { user } = useWorkspace();
  const radio = `plugin-${plugin.id}-members`, hintId = `${radio}-hint`;
  const selected = members.scope === "selected";
  const userIds = currentMembers(members, people);
  const sorted = people && [...people].sort((a, b) => a.name.localeCompare(b.name) || a.email.localeCompare(b.email));
  const named = (sorted ?? []).filter((person) => userIds.includes(person.id));
  return <fieldset className="plugin-members" aria-describedby={hintId}>
    <legend>Who gets {plugin.name}</legend>
    <label className="checkbox-label"><input type="radio" name={radio} checked={!selected} onChange={() => onChange({ ...members, scope: "all" })} />Every member of this workspace</label>
    <label className="checkbox-label"><input type="radio" name={radio} checked={selected} onChange={() => onChange({ ...members, scope: "selected" })} />Only selected members</label>
    {selected && (!sorted ? <Loading /> : canEdit
      ? <PeopleSelection users={sorted} selected={userIds} onChange={(ids) => onChange({ scope: "selected", userIds: ids })} limit={PLUGIN_MEMBERS_LIMIT} selectLabel="Select visible"
        itemLabel={(person) => `${plugin.name} for ${person.name} (${person.email})`} />
      : <p>{named.length ? `Selected: ${named.map((person) => person.name).join(", ")}` : "No members are selected."}</p>)}
    {selected && canEdit && !userIds.length && <p className="read-only-note">No one is selected: {plugin.name} is hidden from every member until you select someone.</p>}
    {selected && canEdit && sorted?.some((person) => person.id === user.id) && !userIds.includes(user.id) && userIds.length > 0 &&
      <p className="read-only-note">You are not selected, so you will not see {plugin.name} in this workspace yourself.</p>}
    <small id={hintId} className="muted">Members who don’t get {plugin.name} see none of its buttons, menus or badges and can’t use its CLI commands or MCP tools. Its background work still runs for the whole workspace. Removing someone from the workspace also removes them from the selection.</small>
  </fieldset>;
}
function PluginForm({ plugin, endpoint, canEdit, people, onSaved }: { plugin: PluginAdminSettings; endpoint: string; canEdit: boolean; people: Person[] | null; onSaved: (plugin: PluginAdminSettings) => void }) {
  const { projects } = useWorkspace();
  const notify = useNotification();
  const [enabled, setEnabled] = useState(plugin.enabled);
  const [members, setMembers] = useState(plugin.members);
  const [values, setValues] = useState(() => initialValues(plugin));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const update = (name: string, value: unknown) => setValues((current) => ({ ...current, [name]: value }));
  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy || !canEdit) return;
    setBusy(true); setError("");
    try {
      const body = { enabled, values, members: members.scope === "all" ? { scope: "all", userIds: [] } : { scope: "selected", userIds: currentMembers(members, people) } };
      const result = await api<{ plugin: PluginAdminSettings }>(`${endpoint}/${encodeURIComponent(plugin.id)}`, { method: "PUT", body: JSON.stringify(body) });
      setEnabled(result.plugin.enabled);
      setMembers(result.plugin.members);
      setValues(initialValues(result.plugin));
      onSaved(result.plugin);
      // The saved name: a renamed service (r5d's Display name) is named as saved.
      notify(`${result.plugin.name} settings saved.`);
    } catch (cause) { setError(message(cause)); }
    finally { setBusy(false); }
  }
  function fieldControl(field: PluginField) {
    if (field.type === "project-table") {
      const rows = (Array.isArray(values[field.name]) ? values[field.name] : []) as Record<string, string>[];
      const editRow = (index: number, name: string, value: string) => update(field.name, rows.map((row, i) => i === index ? { ...row, [name]: value } : row));
      return <fieldset className="plugin-project-table" key={field.name}>
        <legend>{field.label}</legend>
        {!rows.length && !canEdit && <p className="muted">No project mappings.</p>}
        {rows.map((row, index) => <div className="plugin-project-row" key={index}>
          <label>Project
            <select aria-label={`Project ${index + 1}`} value={row.projectId || ""} required={enabled} onChange={(event) => editRow(index, "projectId", event.target.value)}>
              <option value="">Choose project</option>
              {row.projectId && !projects.some((project) => project.id === row.projectId) && <option value={row.projectId}>Unavailable project</option>}
              {projects.map((project) => <option key={project.id} value={project.id} disabled={rows.some((other, i) => i !== index && other.projectId === project.id)}>{project.name}</option>)}
            </select>
          </label>
          {(field.columns || []).filter((column) => column.name !== "projectId").map((column) => <label key={column.name}>{column.label}
            <input aria-label={`${column.label} ${index + 1}`} type={column.type} value={row[column.name] || ""} required={enabled} onChange={(event) => editRow(index, column.name, event.target.value)} />
          </label>)}
          {canEdit && <Button type="button" variant="ghost" aria-label={`Remove project mapping ${index + 1}`} onClick={() => update(field.name, rows.filter((_, i) => i !== index))}>Remove</Button>}
        </div>)}
        {canEdit && <Button type="button" variant="secondary" onClick={() => update(field.name, [...rows, {}])}>Add project mapping</Button>}
      </fieldset>;
    }
    const descriptionId = field.description ? `plugin-${plugin.id}-${field.name}-description` : undefined;
    return <label key={field.name}>{field.label}
      {field.type === "select" ? <select aria-describedby={descriptionId} value={String(values[field.name] ?? "")} required={enabled && field.required} onChange={(event) => update(field.name, event.target.value)}>
        {(field.options || []).map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select> : <input aria-describedby={descriptionId} type={field.type === "secret" ? "password" : field.type} autoComplete={field.type === "secret" ? "new-password" : "off"}
        required={enabled && field.required && !(field.type === "secret" && plugin.hasSecrets[field.name])}
        placeholder={field.type === "secret" ? (plugin.hasSecrets[field.name] ? (canEdit ? "Secret saved — leave blank to keep" : "Secret saved") : canEdit ? undefined : "Not set") : field.placeholder}
        maxLength={field.maxLength}
        value={String(values[field.name] ?? "")} onChange={(event) => update(field.name, event.target.value)} />}
      {field.description && <small id={descriptionId} className="muted">{field.description}</small>}
      {/* A secret with a description of its own (git-mcp's token) gets the hint after a space. */}
      {field.type === "secret" && canEdit && <>{field.description && " "}<small className="muted">Leave blank to keep the saved secret. Secrets are never returned to your browser.</small></>}
    </label>;
  }
  return <section className="settings-card" aria-label={`${plugin.name} plugin settings`}>
    <h2>{plugin.name}</h2><p className="muted">{plugin.description}</p>
    <p role="status">Status: {plugin.status.state}</p>
    <ErrorNotice error={plugin.status.error || ""} /><ErrorNotice error={error} />
    <form className="form-stack" onSubmit={save}><fieldset disabled={busy || !canEdit}>
      <label className="checkbox-label"><input type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} />Enable {plugin.name}</label>
      <PluginMembersField plugin={plugin} members={members} onChange={setMembers} people={people} canEdit={canEdit} />
      {plugin.fields.map(fieldControl)}
      {canEdit && <Button disabled={busy}>{busy ? "Saving…" : `Save ${plugin.name} settings`}</Button>}
    </fieldset></form>
    {plugin.id === "github" && <GithubPullRequests plugin={plugin} endpoint={endpoint} canEdit={canEdit} />}
    {plugin.id === "gitmcp" && <GitMcpChanges plugin={plugin} endpoint={endpoint} canEdit={canEdit} />}
  </section>;
}

/** The workspace's own integrations. Owners see them read-only; administrators change them.
 * `members` are the workspace's members, who can be given a plugin one by one; null while they load. */
export function PluginSettings({ workspace, members }: { workspace: Workspace; members: Person[] | null }) {
  const endpoint = `/api/workspaces/${encodeURIComponent(workspace.slug)}/plugins`;
  const [plugins, setPlugins] = useState<PluginAdminSettings[] | null>(null);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const result = await api<{ plugins: PluginAdminSettings[] }>(endpoint);
        // Child forms own drafts; only live status/secret-presence metadata changes.
        if (active) { setPlugins(result.plugins); setError(""); }
      } catch (cause) { if (active) setError(message(cause)); }
      if (active) timer = setTimeout(refresh, 10000);
    }
    void refresh();
    return () => { active = false; clearTimeout(timer); };
  }, [endpoint, retry]);
  return <section className="plugin-settings" aria-labelledby="workspace-plugins-heading">
    <h2 id="workspace-plugins-heading">Plugins</h2>
    <p className="muted">First-party integrations for this workspace only: its issues, projects and members. Other workspaces configure their own.{" "}
      {workspace.canAdminister ? "Workspace administrators can change these settings." : "Only workspace administrators can change these settings."}</p>
    <ErrorNotice error={error} />
    {error && <Button variant="secondary" onClick={() => setRetry((value) => value + 1)}>Retry plugins</Button>}
    {!plugins && !error && <Loading />}
    {plugins?.map((plugin) => <PluginForm key={workspace.canAdminister ? plugin.id : JSON.stringify([plugin.id, plugin.enabled, plugin.members, plugin.values, plugin.hasSecrets])}
      plugin={plugin} endpoint={endpoint} canEdit={workspace.canAdminister} people={members}
      onSaved={(saved) => setPlugins((current) => current?.map((item) => item.id === saved.id ? saved : item) || [saved])} />)}
  </section>;
}
