import { useState, type RefObject } from "react";
import * as Popover from "@radix-ui/react-popover";
import {
  CheckSquare,
  ChevronDown,
  Columns3,
  Inbox,
  ListPlus,
  RefreshCw,
  RotateCcw,
  Save,
  SlidersHorizontal,
  Trash2,
} from "lucide-react";
import type { BoardSettings } from "../../shared/types";
import type { BoardFilterState } from "./board-filters";
import { api, message } from "../lib/api";
import { Button } from "./ui/primitives";
import { useNotification } from "./ui/snackbar";
import "./collection-display-menu.css";

export interface BoardFilterDefaultsConfig {
  slug: string;
  defaults: BoardFilterState | null | undefined;
  filters: BoardFilterState;
  overridden: boolean;
  canManage: boolean;
  disabled: boolean;
  onReset: () => void;
  onSaved: (filters: BoardFilterState | null) => void;
}

export interface BoardDisplayOptions {
  laneCount: number;
  hiddenLaneCount?: number;
  unassignedCount?: number;
  onManageLanes: () => void;
  manageLanesDisabled?: boolean;
  onAddExisting?: () => void;
  addExistingDisabled?: boolean;
  onViewUnassigned?: () => void;
  viewUnassignedDisabled?: boolean;
  onRefreshIssues?: () => void;
  refreshDisabled?: boolean;
  filterDefaults?: BoardFilterDefaultsConfig;
  onSelectVisible: () => void;
  selectVisibleDisabled?: boolean;
}

export interface TableDisplayOptions {
  visibleColumnCount: number;
  totalColumnCount: number;
  onConfigureColumns: () => void;
  pageSize: number;
  pageSizes?: readonly number[];
  onPageSizeChange: (size: number) => void;
  onSelectAllPage: () => void;
  selectAllPageDisabled?: boolean;
}

export interface CollectionDisplayProps {
  mode: "board" | "table";
  hasIndicator?: boolean;
  disabled?: boolean;
  summaryText: string;
  board?: BoardDisplayOptions;
  table?: TableDisplayOptions;
  mobileSelectMode?: boolean;
  onToggleMobileSelectMode?: () => void;
  triggerRef?: RefObject<HTMLButtonElement | null>;
}

/** Shared structured content rendered inside both Desktop Display ▾ Popover and Mobile Display Sheet. */
export function CollectionDisplayContent({
  mode,
  summaryText,
  board,
  table,
  mobileSelectMode,
  onToggleMobileSelectMode,
  onClose,
  sheet = false,
}: Omit<CollectionDisplayProps, "hasIndicator" | "disabled" | "triggerRef"> & {
  onClose?: () => void;
  sheet?: boolean;
}) {
  const [savingDefaults, setSavingDefaults] = useState(false);
  const notify = useNotification();
  const filterDefaults = board?.filterDefaults;

  async function saveFilterDefaults(next: BoardFilterState | null) {
    if (!filterDefaults || savingDefaults || filterDefaults.disabled || !filterDefaults.canManage) return;
    setSavingDefaults(true);
    try {
      const { board: saved } = await api<{ board: BoardSettings }>(
        `/api/projects/${encodeURIComponent(filterDefaults.slug)}/board/default-filters`,
        { method: "PATCH", body: JSON.stringify({ filters: next }) },
      );
      filterDefaults.onSaved(saved.defaultFilters ?? null);
      notify(
        next
          ? "Project defaults saved. Browser overrides are unchanged."
          : "Project defaults removed. Browsers without overrides now hide closed issues.",
      );
    } catch (cause) {
      notify(message(cause), "error");
    } finally {
      setSavingDefaults(false);
    }
  }

  const runAndClose = (fn?: () => void) => {
    if (!fn) return;
    onClose?.();
    fn();
  };

  const pageSizes = table
    ? table.pageSizes ?? (table.pageSize === 10 ? [10, 25, 50, 100] : [25, 50, 100])
    : [];

  return (
    <div className={`display-menu-body${sheet ? " is-sheet" : ""}`}>
      {mode === "board" && board && (
        <>
          <div className="display-section">
            <div className="display-section-title">Board layout</div>
            <button
              type="button"
              className="display-item"
              disabled={board.manageLanesDisabled}
              onClick={() => runAndClose(board.onManageLanes)}
            >
              <Columns3 size={14} strokeWidth={1.8} aria-hidden="true" />
              <span className="display-item-label">Manage lanes…</span>
              <span className="display-item-badge">
                {board.hiddenLaneCount ? `${board.hiddenLaneCount} hidden` : `${board.laneCount}`}
              </span>
            </button>
            {board.onAddExisting && (
              <button
                type="button"
                className="display-item"
                disabled={board.addExistingDisabled}
                onClick={() => runAndClose(board.onAddExisting)}
              >
                <ListPlus size={14} strokeWidth={1.8} aria-hidden="true" />
                <span className="display-item-label">Add existing issues…</span>
                {typeof board.unassignedCount === "number" && board.unassignedCount > 0 && (
                  <span className="display-item-badge">{board.unassignedCount} unassigned</span>
                )}
              </button>
            )}
            {board.onViewUnassigned && (
              <button
                type="button"
                className="display-item"
                disabled={board.viewUnassignedDisabled}
                onClick={() => runAndClose(board.onViewUnassigned)}
              >
                <Inbox size={14} strokeWidth={1.8} aria-hidden="true" />
                <span className="display-item-label">View unassigned</span>
                {typeof board.unassignedCount === "number" && (
                  <span className="display-item-badge">{board.unassignedCount}</span>
                )}
              </button>
            )}
            {board.onRefreshIssues && (
              <button
                type="button"
                className="display-item"
                disabled={board.refreshDisabled}
                onClick={() => runAndClose(board.onRefreshIssues)}
              >
                <RefreshCw size={14} strokeWidth={1.8} aria-hidden="true" />
                <span className="display-item-label">Refresh issues</span>
              </button>
            )}
          </div>

          {filterDefaults && (
            <div className="display-section">
              <div className="display-section-title">Filter defaults</div>
              <div className="display-defaults-status">
                <span className={`display-defaults-dot${filterDefaults.overridden ? " is-overridden" : ""}`} aria-hidden="true" />
                <span>
                  {filterDefaults.overridden
                    ? "Custom browser overrides"
                    : filterDefaults.defaults
                      ? "Using project defaults"
                      : "Using default open filter"}
                </span>
              </div>
              <div className="display-defaults-actions">
                {filterDefaults.overridden && (
                  <Button
                    type="button"
                    variant="secondary"
                    className="display-mini-btn"
                    disabled={savingDefaults || filterDefaults.disabled}
                    onClick={() => {
                      filterDefaults.onReset();
                      notify("Default filters restored for this browser.");
                    }}
                  >
                    <RotateCcw size={12} strokeWidth={1.9} aria-hidden="true" />
                    Restore defaults
                  </Button>
                )}
                {filterDefaults.canManage && (
                  <Button
                    type="button"
                    variant="secondary"
                    className="display-mini-btn"
                    disabled={savingDefaults || filterDefaults.disabled}
                    onClick={() => void saveFilterDefaults(filterDefaults.filters)}
                  >
                    <Save size={12} strokeWidth={1.9} aria-hidden="true" />
                    {savingDefaults ? "Saving…" : "Save as project default"}
                  </Button>
                )}
                {filterDefaults.canManage && filterDefaults.defaults && (
                  <Button
                    type="button"
                    variant="ghost"
                    className="display-mini-btn"
                    disabled={savingDefaults || filterDefaults.disabled}
                    onClick={() => void saveFilterDefaults(null)}
                  >
                    <Trash2 size={12} strokeWidth={1.9} aria-hidden="true" />
                    Reset project default
                  </Button>
                )}
              </div>
              <p className="display-defaults-note">
                Filter changes stay in this browser. Search and lane visibility are always personal.
              </p>
            </div>
          )}

          <div className="display-section">
            <div className="display-section-title">Selection</div>
            {sheet && onToggleMobileSelectMode && (
              <button
                type="button"
                className={`display-item${mobileSelectMode ? " is-active" : ""}`}
                onClick={() => runAndClose(onToggleMobileSelectMode)}
              >
                <CheckSquare size={14} strokeWidth={1.8} aria-hidden="true" />
                <span className="display-item-label">
                  {mobileSelectMode ? "Exit selection mode" : "Select issues"}
                </span>
              </button>
            )}
            <button
              type="button"
              className="display-item"
              disabled={board.selectVisibleDisabled}
              onClick={() => runAndClose(board.onSelectVisible)}
            >
              <CheckSquare size={14} strokeWidth={1.8} aria-hidden="true" />
              <span className="display-item-label">Select all visible issues</span>
            </button>
          </div>
        </>
      )}

      {mode === "table" && table && (
        <>
          <div className="display-section">
            <div className="display-section-title">Columns</div>
            <button
              type="button"
              className="display-item"
              onClick={() => runAndClose(table.onConfigureColumns)}
            >
              <Columns3 size={14} strokeWidth={1.8} aria-hidden="true" />
              <span className="display-item-label">Configure columns…</span>
              <span className="display-item-badge">
                {table.visibleColumnCount}/{table.totalColumnCount}
              </span>
            </button>
          </div>

          <div className="display-section">
            <div className="display-section-title">Rows per page</div>
            <div className="display-segmented" role="group" aria-label="Rows per page">
              {pageSizes.map((size) => (
                <button
                  key={size}
                  type="button"
                  aria-pressed={table.pageSize === size}
                  className={table.pageSize === size ? "is-active" : ""}
                  onClick={() => table.onPageSizeChange(size)}
                >
                  {size}
                </button>
              ))}
            </div>
          </div>

          <div className="display-section">
            <div className="display-section-title">Selection</div>
            {sheet && onToggleMobileSelectMode && (
              <button
                type="button"
                className={`display-item${mobileSelectMode ? " is-active" : ""}`}
                onClick={() => runAndClose(onToggleMobileSelectMode)}
              >
                <CheckSquare size={14} strokeWidth={1.8} aria-hidden="true" />
                <span className="display-item-label">
                  {mobileSelectMode ? "Exit selection mode" : "Select issues"}
                </span>
              </button>
            )}
            <button
              type="button"
              className="display-item"
              disabled={table.selectAllPageDisabled}
              onClick={() => runAndClose(table.onSelectAllPage)}
            >
              <CheckSquare size={14} strokeWidth={1.8} aria-hidden="true" />
              <span className="display-item-label">Select all on this page</span>
            </button>
          </div>
        </>
      )}

      <div className="display-footer">{summaryText}</div>
    </div>
  );
}

/** Desktop Bar 1 unified Display ▾ popover control. */
export function CollectionDisplayMenu({
  mode,
  hasIndicator = false,
  disabled = false,
  summaryText,
  board,
  table,
  triggerRef,
}: CollectionDisplayProps) {
  const [open, setOpen] = useState(false);
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <Button
          ref={triggerRef}
          type="button"
          variant="secondary"
          className="workspace-action-btn display-menu-trigger"
          disabled={disabled}
          aria-expanded={open}
          aria-haspopup="dialog"
        >
          <SlidersHorizontal size={14} strokeWidth={1.75} aria-hidden="true" />
          <span>Display</span>
          {hasIndicator && <span className="display-indicator-dot" aria-label="Active display or filter overrides" />}
          <ChevronDown size={13} strokeWidth={1.85} className="display-trigger-chevron" aria-hidden="true" />
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          className="display-popover"
          align="end"
          sideOffset={6}
          collisionPadding={12}
          aria-label="Display options"
        >
          <CollectionDisplayContent
            mode={mode}
            summaryText={summaryText}
            board={board}
            table={table}
            onClose={() => setOpen(false)}
          />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
