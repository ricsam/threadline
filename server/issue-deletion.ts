import type { Database } from "bun:sqlite";

type Reference = { id?: unknown; unavailable?: true } | null;
type Position = { previous?: Reference; next?: Reference; unavailable?: true } | null;
type StoredChange = { field: string; before: unknown; after: unknown };
type CanvasConfig = { rootIds?: string[]; hiddenIds?: string[]; positions?: Record<string, unknown>; sides?: Record<string, unknown> };

/**
 * Permanently removes a workspace's issues and everything kept only about
 * them. Call inside the caller's immediate write transaction, after
 * authorizing every issue. Returns the IDs of deleted uploads; the caller
 * removes their files once the transaction has committed.
 *
 * Other issues' content is never edited: their prose references and
 * dependency directives stay as written and simply stop resolving. Display
 * numbers are not reused (each workspace keeps its counter) and neither are
 * internal IDs (AUTOINCREMENT), so a stale reference never reaches a new issue.
 */
export function purgeIssues(db: Database, workspaceId: string, issueIds: string[]): { deletedIds: string[]; attachmentIds: string[] } {
  const requested = [...new Set(issueIds)];
  if (!requested.length) return { deletedIds: [], attachmentIds: [] };
  const ids = (db.query(`SELECT CAST(id AS TEXT) AS id FROM issues WHERE workspaceId=? AND id IN (${requested.map(() => "?").join(",")})`)
    .all(workspaceId, ...requested) as { id: string }[]).map((row) => row.id);
  if (!ids.length) return { deletedIds: [], attachmentIds: [] };
  const deleted = new Set(ids);
  const list = ids.map(() => "?").join(",");
  const referenced = (db.query(`SELECT DISTINCT attachmentId FROM issue_attachments WHERE issueId IN (${list})`)
    .all(...ids) as { attachmentId: string }[]).map((row) => row.attachmentId);
  // A duplicate closure keeps its reason and loses the link, exactly as when
  // its target cannot be read. Comments have no cascading foreign key.
  db.query(`UPDATE issues SET duplicateOfId=NULL WHERE duplicateOfId IN (${list})`).run(...ids);
  db.query(`DELETE FROM comments WHERE issueId IN (${list})`).run(...ids);
  // Cascades remove board placements, tagged users, history, attachment
  // references, plugin links and saved-board cards (manual and synced).
  db.query(`DELETE FROM issues WHERE id IN (${list})`).run(...ids);

  // Canvases keep issue IDs in their configuration. Reads already omit IDs no
  // one can see, so pruning them changes no response and needs no revision:
  // an open canvas saves as before, without carrying the IDs back.
  for (const view of db.query("SELECT id,config FROM views WHERE workspaceId=? AND kind='canvas'").all(workspaceId) as { id: string; config: string }[]) {
    const config = JSON.parse(view.config) as CanvasConfig;
    let changed = false;
    const keep = (values: string[] | undefined) => {
      if (!values) return values;
      const next = values.filter((id) => !deleted.has(String(id)));
      if (next.length !== values.length) changed = true;
      return next;
    };
    const omit = (map: Record<string, unknown> | undefined) => {
      if (!map) return map;
      const entries = Object.entries(map).filter(([id]) => !deleted.has(id));
      if (entries.length !== Object.keys(map).length) changed = true;
      return Object.fromEntries(entries);
    };
    const next: CanvasConfig = { ...config, rootIds: keep(config.rootIds), hiddenIds: keep(config.hiddenIds), positions: omit(config.positions), sides: omit(config.sides) };
    for (const key of ["rootIds", "hiddenIds", "positions", "sides"] as const) if (config[key] === undefined) delete next[key];
    if (changed) db.query("UPDATE views SET config=? WHERE id=?").run(JSON.stringify(next), view.id);
  }

  // Plugin state about a single issue, in the formats migration 36 also
  // recognizes: r5d's manual session/branch links and GitHub's pull marks;
  // and git-mcp's change marks.
  const pluginState = db.query("DELETE FROM workspace_plugin_state WHERE workspaceId=? AND ((pluginId='r5d' AND key=?) OR (pluginId='github' AND key LIKE ?) OR (pluginId='gitmcp' AND key LIKE ?))");
  for (const id of ids) pluginState.run(workspaceId, `manual:${id}`, `pullUpdated:${id}:%`, `changeUpdated:${id}:%`);

  // Other issues' history keeps structured references to these issues (board
  // neighbours and legacy parent/sub-issue links) with their numbers and
  // titles. Reads already show them as unavailable; store them that way too,
  // so no copy of a deleted title remains.
  const history = db.query(`SELECT id,changes FROM issue_history WHERE instr(changes,'"field":"boardOrder"')>0
    OR instr(changes,'"field":"parent"')>0 OR instr(changes,'"field":"subIssue"')>0`).all() as { id: number; changes: string }[];
  for (const row of history) {
    const changes = JSON.parse(row.changes) as StoredChange[];
    let changed = false;
    const redact = (ref: Reference): Reference => {
      if (!ref || typeof ref !== "object" || !("id" in ref) || !deleted.has(String(ref.id))) return ref;
      changed = true;
      return { unavailable: true };
    };
    for (const change of changes) {
      if (change.field === "parent" || change.field === "subIssue") {
        change.before = redact(change.before as Reference);
        change.after = redact(change.after as Reference);
      } else if (change.field === "boardOrder") {
        for (const position of [change.before, change.after] as Position[]) {
          if (!position || typeof position !== "object" || position.unavailable) continue;
          position.previous = redact(position.previous ?? null);
          position.next = redact(position.next ?? null);
        }
      }
    }
    if (changed) db.query("UPDATE issue_history SET changes=? WHERE id=?").run(JSON.stringify(changes), row.id);
  }

  // Uploads that only these issues referenced (in their bodies, comments or
  // history) go too. Files another issue references, and unsaved uploads that
  // never belonged to an issue, stay.
  const attachmentIds = referenced.filter((id) =>
    !db.query("SELECT 1 FROM issue_attachments WHERE attachmentId=? LIMIT 1").get(id)
    && db.query("DELETE FROM attachments WHERE id=? AND workspaceId=?").run(id, workspaceId).changes > 0);
  return { deletedIds: ids, attachmentIds };
}
