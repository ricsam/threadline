import { useCallback, useEffect, useRef, useState } from "react";
import type { SavedTableView, TableViewConfig, ViewSummary } from "../../shared/views";
import { api, message } from "./api";
import { useWorkspaceDraftGuard } from "./workspace";

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") return `{${Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`).join(",")}}`;
  return JSON.stringify(value);
}
export function sameTableViewConfig(a: TableViewConfig, b: TableViewConfig) {
  const wire = (config: TableViewConfig) => JSON.parse(JSON.stringify({ filters: config.filters, search: config.search }));
  return canonical(wire(a)) === canonical(wire(b));
}
export function tableViewRetryOutcome(baseline: SavedTableView, attempted: TableViewConfig | null, remote: SavedTableView): "unchanged" | "saved" | "conflict" {
  if (remote.revision === baseline.revision && sameTableViewConfig(remote, baseline)) return "unchanged";
  if (attempted && remote.revision === baseline.revision + 1 && sameTableViewConfig(remote, attempted)) return "saved";
  return "conflict";
}

/** Explicit conditional saves: no background write can replace a shared filter set. */
export function useTableView(view: ViewSummary | undefined, slug: string | undefined) {
  const endpoint = view ? `/api/views/${encodeURIComponent(view.id)}/table` : null;
  const [saved, setSaved] = useState<SavedTableView | null>(null);
  const [draft, setDraft] = useState<TableViewConfig | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [recovery, setRecovery] = useState<"check" | "conflict" | null>(null);
  const attempted = useRef<TableViewConfig | null>(null);
  const pending = useRef(false);
  const alive = useRef(true);
  const generation = useRef(0);
  const readOnly = view?.access !== "write";
  const dirty = !!view && !!saved && !!draft && (!sameTableViewConfig(saved, draft) || !!recovery);
  useWorkspaceDraftGuard(dirty, !!view && busy);
  const read = useCallback(async () => {
    const data = await api<{ table: SavedTableView }>(endpoint!, { headers: { "X-Workspace-Slug": slug! } });
    return data.table;
  }, [endpoint, slug]);
  useEffect(() => {
    alive.current = true;
    const request = ++generation.current;
    setSaved(null); setDraft(null); setError(""); setRecovery(null); attempted.current = null;
    if (!endpoint) return;
    pending.current = true; setBusy(true);
    void read().then(table => {
      if (alive.current && generation.current === request) { setSaved(table); setDraft(table); }
    }).catch(cause => { if (alive.current && generation.current === request) setError(message(cause)); })
      .finally(() => { if (alive.current && generation.current === request) { pending.current = false; setBusy(false); } });
    return () => { alive.current = false; ++generation.current; };
  }, [endpoint, read]);
  function update(patch: Partial<TableViewConfig>) {
    if (readOnly || pending.current || recovery) return;
    setDraft(current => current && ({ ...current, ...patch }));
  }
  async function save() {
    if (!endpoint || readOnly || pending.current || recovery || !saved || !draft || !dirty) return;
    pending.current = true; setBusy(true); setError("");
    attempted.current = draft;
    try {
      const { table } = await api<{ table: SavedTableView }>(endpoint, {
        headers: { "X-Workspace-Slug": slug! }, method: "PATCH",
        body: JSON.stringify({ revision: saved.revision, filters: draft.filters, search: draft.search }),
      });
      if (alive.current) { setSaved(table); setDraft(table); attempted.current = null; }
    } catch (cause) {
      if (alive.current) {
        setRecovery("check");
        setError(`${message(cause)} Your filter changes remain here. Check the saved version before retrying, or reload to discard them.`);
      }
    } finally { pending.current = false; if (alive.current) setBusy(false); }
  }
  async function checkSaved() {
    if (!endpoint || pending.current || !saved || recovery !== "check") return;
    pending.current = true; setBusy(true); setError("");
    try {
      const remote = await read();
      if (!alive.current) return;
      const outcome = tableViewRetryOutcome(saved, attempted.current, remote);
      if (outcome === "conflict") {
        setRecovery("conflict");
        setError("This view changed elsewhere. Your filter changes have not overwritten it. Reload the saved version to continue.");
      } else {
        setSaved(remote); setRecovery(null); attempted.current = null;
        if (outcome === "saved") setDraft(remote);
      }
    } catch (cause) { if (alive.current) setError(`Could not check the saved version: ${message(cause)}`); }
    finally { pending.current = false; if (alive.current) setBusy(false); }
  }
  async function reload() {
    if (!endpoint || pending.current || (dirty && !window.confirm("Discard your unsaved table filters and search, and reload the saved version?"))) return;
    pending.current = true; setBusy(true); setError("");
    try {
      const table = await read();
      if (alive.current) { setSaved(table); setDraft(table); setRecovery(null); attempted.current = null; }
    } catch (cause) { if (alive.current) setError(`Could not reload table filters: ${message(cause)}`); }
    finally { pending.current = false; if (alive.current) setBusy(false); }
  }
  function discard() {
    // A failed request may already be committed. Check/reload instead of claiming
    // the older local baseline is authoritative after an uncertain write.
    if (pending.current || recovery || !saved || !dirty || !window.confirm("Discard your unsaved table filters and search?")) return;
    setDraft(saved); setError("");
  }
  return { draft, dirty, busy, error, recovery, loaded: !!saved, controlsDisabled: readOnly || busy || !!recovery,
    update, save, checkSaved, reload, discard };
}
