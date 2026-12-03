import { useState } from "react";
import * as Popover from "@radix-ui/react-popover";
import { Info, X } from "lucide-react";
import type { BoardSettings } from "../../shared/types";
import type { BoardFilterState } from "./board-filters";
import { api, message } from "../lib/api";
import { Button } from "./ui/primitives";
import { useNotification } from "./ui/snackbar";
import "./project-board-defaults.css";

// Shared defaults follow the creator's lane-management permission; normal edits stay local.
export function ProjectBoardDefaults({ slug, defaults, filters, overridden, canManage, disabled, onReset, onSaved }: {
  slug: string;
  defaults: BoardFilterState | null | undefined;
  filters: BoardFilterState;
  overridden: boolean;
  canManage: boolean;
  disabled: boolean;
  onReset: () => void;
  onSaved: (filters: BoardFilterState | null) => void;
}) {
  const [busy, setBusy] = useState(false);
  const notify = useNotification();
  async function save(filters: BoardFilterState | null) {
    if (busy || disabled || !canManage) return;
    setBusy(true);
    try {
      const { board } = await api<{ board: BoardSettings }>(`/api/projects/${encodeURIComponent(slug)}/board/default-filters`, {
        method: "PATCH", body: JSON.stringify({ filters }),
      });
      onSaved(board.defaultFilters ?? null);
      notify(filters ? "Project defaults saved. Browser overrides are unchanged." : "Project defaults removed. Browsers without overrides now hide closed issues.");
    } catch (cause) { notify(message(cause), "error"); }
    finally { setBusy(false); }
  }
  return <section className="project-board-defaults" aria-label="Project filter defaults">
    {overridden && <Button type="button" variant="ghost" disabled={busy || disabled}
      aria-label="Restore default filters"
      title="Remove this browser's filter override and use the project defaults, or open issues if none are saved."
      onClick={() => { onReset(); notify("Default filters restored for this browser."); }}>Restore default</Button>}
    {canManage && <>
      <Button type="button" variant="ghost" disabled={busy || disabled}
        aria-label="Save filters as project default"
        title="Set default filters for everyone without a browser override. Search and lane visibility stay personal."
        onClick={() => void save(filters)}>{busy ? "Saving…" : "Save default"}</Button>
      {defaults && <Button type="button" variant="ghost" disabled={busy || disabled}
        aria-label="Remove project default"
        title="Use open issues as the default again. Existing browser overrides are unchanged."
        onClick={() => void save(null)}>Reset default</Button>}
    </>}
    <Popover.Root>
      <Popover.Trigger asChild>
        <Button type="button" variant="ghost" className="project-board-defaults-info" aria-label="About project filters" title="About project filters">
          <Info size={13} strokeWidth={1.8} aria-hidden="true" />
        </Button>
      </Popover.Trigger>
      <Popover.Portal><Popover.Content className="project-board-defaults-help" align="start" sideOffset={8} collisionPadding={12} aria-label="About project filters">
        <div className="project-board-defaults-help-heading">
          <strong>Project filters</strong>
          <Popover.Close asChild><Button type="button" variant="secondary" aria-label="Close filter information"><X size={16} aria-hidden="true" /></Button></Popover.Close>
        </div>
        <p>{overridden ? "Using your browser's filter overrides." : defaults ? "Using project default filters." : "Using the default open-issues filter."} Filter changes affect only this browser.</p>
        <p>{canManage ? "As the project's owner or an editor, you can set defaults for everyone without a browser override." : "Only the project's owner and editors can set defaults for everyone without a browser override."} Search and lane visibility stay personal.</p>
      </Popover.Content></Popover.Portal>
    </Popover.Root>
  </section>;
}
