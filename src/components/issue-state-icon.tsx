import type { IssueCloseReason, IssueState } from "../../shared/types";

export type IssueStateKind = "open" | "completed" | "not_planned" | "duplicate" | "draft";

export function issueStateKind(state: IssueState, closeReason?: IssueCloseReason | null): IssueStateKind {
  if (state === "draft") return "draft";
  if (state === "open") return "open";
  return closeReason ?? "completed";
}

/** The issue state as GitHub marks it: a ring with a dot (open), a tick (closed as
 * completed), a slash (not planned or duplicate) or a dashed ring (draft). Drawn on a
 * 16 px grid; the colour comes from the state's class. Decorative unless labelled. */
export function IssueStateIcon({ kind, size = 16, label, className = "" }: {
  kind: IssueStateKind;
  size?: number;
  /** An accessible name; without one the icon is hidden from assistive technology. */
  label?: string;
  className?: string;
}) {
  return (
    <svg
      className={`issue-state-icon is-${kind}${className ? ` ${className}` : ""}`}
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      {label && <title>{label}</title>}
      {kind === "draft"
        ? <circle cx="8" cy="8" r="6.25" strokeDasharray="2.6 2.3" />
        : <circle cx="8" cy="8" r="6.25" />}
      {kind === "open" && <circle cx="8" cy="8" r="1.75" fill="currentColor" stroke="none" />}
      {kind === "completed" && <path d="m5.25 8.25 1.9 1.9 3.6-4" />}
      {(kind === "not_planned" || kind === "duplicate") && <path d="m4.1 11.9 7.8-7.8" />}
    </svg>
  );
}
