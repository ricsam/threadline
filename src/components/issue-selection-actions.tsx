import type { ReactNode, RefObject } from "react";
import {
  AtSign,
  ChevronDown,
  CircleCheck,
  Columns3,
  Copy,
  FolderPlus,
  GitBranchPlus,
  ListTree,
  MoreHorizontal,
  RotateCcw,
  Tag,
  Trash2,
  X,
} from "lucide-react";
import type { IssueReference } from "../../shared/types";
import type { DependencyAction } from "./bulk-dependency-dialog";
import { DropdownMenu, DropdownMenuContent } from "./ui/dropdown-menu";
import { Button } from "./ui/primitives";
import { Tooltip } from "./ui/tooltip";
import "./issue-selection-actions.css";

export interface IssueSelectionActionsProps {
  issues: readonly IssueReference[];
  writableIds: ReadonlySet<string>;
  busy?: boolean;
  closing?: boolean;
  reopening?: boolean;
  readOnly?: boolean;
  onClose?: (ids: string[]) => void;
  onReopen?: (ids: string[]) => void;
  onMention?: (ids: string[]) => void;
  onTag?: (ids: string[]) => void;
  onSendToBoard?: (ids: string[]) => void;
  onCreateParent?: () => void;
  onDependencies?: (ids: string[], mode: DependencyAction) => void;
  /** Saved-board placement rights differ from issue edit rights. */
  dependencyWritableIds?: ReadonlySet<string>;
  /** Shows Delete selected issues; it opens the caller's confirmation. */
  onDelete?: (ids: string[]) => void;
  /** Why the selection cannot be deleted, shown on the disabled action. */
  deleteBlocker?: string | null;
  onClear: () => void;
  onCopy?: () => void;
  toolbarRef?: RefObject<HTMLDivElement | null>;
  children?: ReactNode;
  label?: string;
  className?: string;
}

/** Unified Floating Bottom Command Dock shared by Board and Table.
 * Shows count + clear, <= 4 primary inline actions, and a More menu for secondary/destructive commands. */
export function IssueSelectionActions({
  issues,
  writableIds,
  busy = false,
  closing = false,
  reopening = false,
  readOnly = false,
  onClose,
  onReopen,
  onMention,
  onTag,
  onSendToBoard,
  onCreateParent,
  onDependencies,
  dependencyWritableIds = writableIds,
  onDelete,
  deleteBlocker = null,
  onClear,
  onCopy,
  toolbarRef,
  children,
  label = "Selected issue actions",
  className = "",
}: IssueSelectionActionsProps) {
  if (!issues.length) return null;
  const ids = issues.map((issue) => issue.id);
  const openIds = issues
    .filter((issue) => issue.state === "open" && writableIds.has(issue.id))
    .map((issue) => issue.id);
  const closedIds = issues
    .filter((issue) => issue.state === "closed" && writableIds.has(issue.id))
    .map((issue) => issue.id);
  const pending = busy || closing || reopening;
  const mutationDisabled = pending || readOnly || !ids.every((id) => writableIds.has(id));
  const hasDrafts = issues.some((issue) => issue.state === "draft");
  const depPrereqDisabled =
    pending || readOnly || hasDrafts || ids.some((id) => !dependencyWritableIds.has(id));
  const depParentDisabled = pending || hasDrafts;

  // Promote Reopen to primary lifecycle slot when only closed issues are selected.
  const primaryIsReopen = !!onReopen && openIds.length === 0 && closedIds.length > 0;
  const showSecondaryReopen = !!onReopen && !primaryIsReopen;
  const hasMoreItems = !!(
    onMention ||
    showSecondaryReopen ||
    onDependencies ||
    onCreateParent ||
    onDelete
  );

  return (
    <div
      ref={toolbarRef}
      className={`issue-selection-actions bulk-command-dock ${className}`}
      role="group"
      aria-label={label}
      aria-busy={pending}
    >
      <div className="dock-count-group">
        <span className="issue-selection-count">
          <span className="dock-count-dot" aria-hidden="true" />
          <span className="dock-count-num">{issues.length}</span>
          <span className="dock-count-word"> selected</span>
        </span>
        <Tooltip content="Clear selection">
          <button
            type="button"
            className="icon-button dock-clear-btn"
            disabled={pending}
            aria-label="Clear selection"
            onClick={onClear}
          >
            <X size={14} strokeWidth={2} aria-hidden="true" />
          </button>
        </Tooltip>
      </div>

      <span className="dock-divider" aria-hidden="true" />

      <div className="dock-primary-actions">
        {children}
        {onSendToBoard && (
          <Tooltip content="Change project board lane">
            <Button
              type="button"
              variant="ghost"
              className="dock-action-btn"
              disabled={mutationDisabled}
              onClick={() => onSendToBoard(ids)}
            >
              <Columns3 size={14} strokeWidth={1.8} aria-hidden="true" />
              <span>Board lane</span>
            </Button>
          </Tooltip>
        )}
        {onTag && (
          <Tooltip content="Tag selected issues with labels">
            <Button
              type="button"
              variant="ghost"
              className="dock-action-btn"
              disabled={mutationDisabled}
              onClick={() => onTag(ids)}
            >
              <Tag size={14} strokeWidth={1.8} aria-hidden="true" />
              <span>Tag</span>
            </Button>
          </Tooltip>
        )}
        {primaryIsReopen ? (
          <Button
            type="button"
            variant="ghost"
            className="dock-action-btn"
            disabled={pending || readOnly || !closedIds.length}
            aria-label="Reopen selected issues"
            onClick={() => onReopen?.(closedIds)}
          >
            <RotateCcw size={14} strokeWidth={1.85} aria-hidden="true" />
            <span>{reopening ? "Reopening…" : "Reopen"}</span>
          </Button>
        ) : onClose ? (
          <Button
            type="button"
            variant="ghost"
            className="dock-action-btn"
            disabled={pending || readOnly || !openIds.length}
            aria-label="Close selected issues"
            onClick={() => onClose(openIds)}
          >
            <CircleCheck size={14} strokeWidth={1.85} aria-hidden="true" />
            <span>{closing ? "Closing…" : "Close"}</span>
          </Button>
        ) : null}
        {onCopy && (
          <Tooltip content="Copy selected issues as Markdown (⌘C / Ctrl+C)">
            <Button
              type="button"
              variant="ghost"
              className="dock-action-btn dock-copy-btn"
              aria-label="Copy selected issues"
              aria-keyshortcuts="Meta+C Control+C"
              onClick={onCopy}
            >
              <Copy size={14} strokeWidth={1.8} aria-hidden="true" />
              <span>Copy</span>
            </Button>
          </Tooltip>
        )}
      </div>

      {hasMoreItems && (
        <>
          <span className="dock-divider" aria-hidden="true" />
          <DropdownMenu.Root>
            <DropdownMenu.Trigger asChild>
              <Button
                type="button"
                variant="ghost"
                className="dock-action-btn dock-more-btn"
                disabled={pending}
                aria-label="More selected issue actions"
              >
                <MoreHorizontal size={15} strokeWidth={1.85} className="dock-more-icon" aria-hidden="true" />
                <span className="dock-more-label">More</span>
                <ChevronDown size={12} strokeWidth={1.9} className="dock-more-chevron" aria-hidden="true" />
              </Button>
            </DropdownMenu.Trigger>
            <DropdownMenuContent side="top" align="end" sideOffset={10} className="dock-more-menu">
              {onCopy && (
                <DropdownMenu.Item
                  className="dropdown-menu-item dock-mobile-only-item"
                  onSelect={onCopy}
                >
                  <Copy size={14} strokeWidth={1.8} aria-hidden="true" />
                  <span>Copy as Markdown</span>
                </DropdownMenu.Item>
              )}
              {onMention && (
                <DropdownMenu.Item
                  className="dropdown-menu-item"
                  disabled={mutationDisabled}
                  onSelect={() => onMention(ids)}
                >
                  <AtSign size={14} strokeWidth={1.8} aria-hidden="true" />
                  <span>Mention teammates…</span>
                </DropdownMenu.Item>
              )}
              {showSecondaryReopen && (
                <DropdownMenu.Item
                  className="dropdown-menu-item"
                  disabled={pending || readOnly || !closedIds.length}
                  onSelect={() => onReopen?.(closedIds)}
                >
                  <RotateCcw size={14} strokeWidth={1.8} aria-hidden="true" />
                  <span>{reopening ? "Reopening…" : "Reopen selected"}</span>
                </DropdownMenu.Item>
              )}
              {onDependencies && (
                <>
                  {(onMention || showSecondaryReopen) && (
                    <DropdownMenu.Separator className="dropdown-menu-separator" />
                  )}
                  <DropdownMenu.Item
                    className="dropdown-menu-item"
                    disabled={depPrereqDisabled}
                    onSelect={() => onDependencies(ids, "dependencies")}
                  >
                    <GitBranchPlus size={14} strokeWidth={1.8} aria-hidden="true" />
                    <span>Add dependencies…</span>
                  </DropdownMenu.Item>
                  <DropdownMenu.Item
                    className="dropdown-menu-item"
                    disabled={depParentDisabled}
                    onSelect={() => onDependencies(ids, "parent")}
                  >
                    <ListTree size={14} strokeWidth={1.8} aria-hidden="true" />
                    <span>Make dependencies of…</span>
                  </DropdownMenu.Item>
                </>
              )}
              {onCreateParent && (
                <DropdownMenu.Item
                  className="dropdown-menu-item"
                  disabled={pending || hasDrafts}
                  onSelect={onCreateParent}
                >
                  <FolderPlus size={14} strokeWidth={1.8} aria-hidden="true" />
                  <span>Create parent issue</span>
                </DropdownMenu.Item>
              )}
              {onDelete && (
                <>
                  <DropdownMenu.Separator className="dropdown-menu-separator" />
                  <DropdownMenu.Item
                    className="dropdown-menu-item dropdown-menu-item-danger"
                    disabled={pending || !!deleteBlocker}
                    onSelect={() => onDelete(ids)}
                  >
                    <Trash2 size={14} strokeWidth={1.8} aria-hidden="true" />
                    <span>Delete selected…</span>
                  </DropdownMenu.Item>
                  {deleteBlocker && (
                    <div className="dropdown-menu-note">{deleteBlocker}</div>
                  )}
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu.Root>
        </>
      )}
    </div>
  );
}
