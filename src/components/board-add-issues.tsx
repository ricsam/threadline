import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Search } from "lucide-react";
import {
  type BoardSettings,
  type Issue,
  type Lane,
} from "../../shared/types";
import { orderedLanes } from "../../shared/board";
import { api, message } from "../lib/api";
import { Button, ErrorNotice, Modal } from "./ui/primitives";

export function BoardAddIssuesDialog({
  slug,
  settings,
  issues,
  onSaved,
  onClose,
  initialLane,
  onClosed,
}: {
  slug: string;
  settings: BoardSettings;
  issues: Issue[];
  onSaved: (settings: BoardSettings) => void;
  onClose: () => void;
  initialLane?: Lane;
  onClosed?: () => void;
}) {
  return <AddIssuesToBoardDialog
    settings={settings}
    initialLane={initialLane}
    onClosed={onClosed}
    issues={issues.filter((issue) => issue.access === "full" && issue.state !== "draft")}
    closedOptional
    onAdd={async (issueIds, lane) => {
      const result = await api<{ board: BoardSettings }>(
        `/api/projects/${encodeURIComponent(slug)}/board/issues`,
        { method: "POST", body: JSON.stringify({ issueIds, lane }) },
      );
      onSaved(result.board);
    }}
    onClose={onClose}
  />;
}

/** Shared picker; each board adapter owns eligibility and persistence.
 * closedOptional lists open issues until the user also includes closed ones. */
export function AddIssuesToBoardDialog({
  settings, issues, onAdd, onClose, initialLane, onClosed, disabled = false, closedOptional = false,
}: {
  settings: BoardSettings;
  issues: Issue[];
  onAdd: (issueIds: string[], lane: Lane) => void | Promise<void>;
  onClose: () => void;
  initialLane?: Lane;
  onClosed?: () => void;
  disabled?: boolean;
  closedOptional?: boolean;
}) {
  const laneId = useId();
  const [lane, setLane] = useState<Lane>(initialLane ?? settings.lanes[0]);
  const targetLane = settings.lanes.includes(lane) ? lane : settings.lanes[0];
  const [selected, setSelected] = useState(() => new Set<string>());
  const [query, setQuery] = useState("");
  const [includeClosed, setIncludeClosed] = useState(false);
  const anchor = useRef<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const placed = new Set(settings.cards.map((card) => card.issueId));
  const offBoard = issues.filter((issue) => !placed.has(issue.id));
  const closedOffBoard = closedOptional ? offBoard.filter((issue) => issue.state === "closed").length : 0;
  const openOnly = closedOptional && !includeClosed;
  const available = openOnly ? offBoard.filter((issue) => issue.state !== "closed") : offBoard;
  const matches = available.filter((issue) =>
    `${issue.number} ${issue.title} ${issue.labels.join(" ")}`
      .toLowerCase()
      .includes(query.trim().replace(/^!(?=\d)/, "").toLowerCase()),
  );

  const availableKey = available.map((issue) => issue.id).join(",");
  useEffect(() => {
    const valid = new Set(available.map((issue) => issue.id));
    setSelected((current) => new Set([...current].filter((id) => valid.has(id))));
    if (anchor.current && !valid.has(anchor.current)) anchor.current = null;
  }, [availableKey]);
  const allMatching = matches.length > 0 && matches.every((issue) => selected.has(issue.id));
  const someMatching = matches.some((issue) => selected.has(issue.id));
  function selectIssue(id: string, checked: boolean, shift: boolean) {
    const start = matches.findIndex((issue) => issue.id === anchor.current);
    const end = matches.findIndex((issue) => issue.id === id);
    const ids = shift && start >= 0 && end >= 0
      ? matches.slice(Math.min(start, end), Math.max(start, end) + 1).map((issue) => issue.id)
      : [id];
    setSelected((current) => {
      const next = new Set(current);
      for (const issueId of ids) checked ? next.add(issueId) : next.delete(issueId);
      return next;
    });
    if (!shift || start < 0) anchor.current = id;
  }

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const availableIds = new Set(available.map((issue) => issue.id));
    const issueIds = [...selected].filter((id) => availableIds.has(id));
    if (!issueIds.length || busy || disabled || !targetLane) return;
    setBusy(true);
    setError("");
    try {
      await onAdd(issueIds, targetLane);
      onClose();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title="Add issues to board"
      description={closedOptional
        ? "Choose issues and place them in a lane. Open issues are listed by default; include closed issues to place them too, without reopening them. Shift-click to select a range."
        : "Choose issues you can access and place them in a lane. Board filters may hide added cards; adding never changes the issues or other boards. Shift-click to select a range."}
      open
      onOpenChange={(open) => !open && !busy && onClose()}
      onCloseAutoFocus={onClosed ? (event) => { event.preventDefault(); onClosed(); } : undefined}
      className="board-settings-dialog"
    >
      <form className="form-stack" onSubmit={add}>
        <fieldset disabled={busy || disabled} className="board-settings-fields">
          <div>
            <label htmlFor={laneId}>Lane</label>
            <select
              id={laneId}
              value={targetLane}
              onChange={(event) => setLane(event.target.value as Lane)}
            >
              {orderedLanes(settings.lanes, settings.customLanes, settings.laneLabels).map(
                (item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ),
              )}
            </select>
          </div>
          <div className="selection-toolbar">
            <div className="search-field">
              <Search size={16} />
              <input
                aria-label="Search issues to add to board"
                placeholder="Find issues by title, number, or tag…"
                value={query}
                onChange={(event) => { setQuery(event.target.value); anchor.current = null; }}
              />
            </div>
            {closedOptional && <label className="checkbox-option board-include-closed">
              <input type="checkbox" checked={includeClosed}
                onChange={(event) => { setIncludeClosed(event.target.checked); anchor.current = null; }} />
              <span>Include closed issues</span>
              <span className="muted">({closedOffBoard})</span>
            </label>}
          </div>
          <p className="settings-help muted" role="status">
            {selected.size} selected · {available.length} {openOnly ? "open issues" : "issues"} not on
            board
          </p>
          <div className="board-issue-options">
            <label className="checkbox-option board-issue-option board-select-all">
              <input type="checkbox" aria-label="Select all matching issues"
                checked={allMatching}
                ref={(element) => { if (element) element.indeterminate = someMatching && !allMatching; }}
                disabled={!matches.length}
                onChange={(event) => {
                  const checked = event.target.checked;
                  anchor.current = null;
                  setSelected((current) => {
                    const next = new Set(current);
                    for (const issue of matches) checked ? next.add(issue.id) : next.delete(issue.id);
                    return next;
                  });
                }} />
              <span>Select all matching issues</span>
              <span className="muted">({matches.length})</span>
            </label>
            {matches.map((issue) => (
              <label
                className="checkbox-option board-issue-option"
                key={issue.id}
              >
                <input
                  type="checkbox"
                  aria-label={`Add issue !${issue.number}: ${issue.title}`}
                  checked={selected.has(issue.id)}
                  onChange={(event) => selectIssue(issue.id, event.target.checked, (event.nativeEvent as MouseEvent).shiftKey)}
                />
                <span className="issue-number">!{issue.number}</span>
                <span className="board-option-title">{issue.title}</span>
                {issue.state !== "open" && <span className="muted">{issue.state === "draft" ? "Personal draft" : "Closed"}</span>}
              </label>
            ))}
            {!matches.length && (
              <p className="column-empty">
                {available.length
                  ? "No matching issues. Try another search."
                  : openOnly && closedOffBoard
                    ? `No open issues to add. Include closed issues to show ${closedOffBoard} more.`
                    : !issues.length
                      ? "No issues available to add."
                      : "All available issues are already on the board."}
              </p>
            )}
          </div>
        </fieldset>
        <ErrorNotice error={error} />
        <div className="form-actions">
          <Button
            type="button"
            variant="secondary"
            disabled={busy}
            onClick={onClose}
          >
            Cancel
          </Button>
          <Button disabled={busy || disabled || !selected.size}>
            {busy ? "Adding…" : "Add to board"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
