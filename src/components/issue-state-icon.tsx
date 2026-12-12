import { CircleCheck, CircleDot, CircleSlash, LockKeyhole } from "lucide-react";
import type { IssueCloseReason, IssueState } from "../../shared/types";

export type IssueStateKind = "open" | "completed" | "not_planned" | "duplicate" | "draft";

export function issueStateKind(state: IssueState, closeReason?: IssueCloseReason | null): IssueStateKind {
  if (state === "draft") return "draft";
  if (state === "open") return "open";
  return closeReason ?? "completed";
}

/** The issue state's icon: a circle with a dot (open), a tick (closed as completed), a slash
 * (not planned or duplicate) or a padlock (draft). The colour comes from the state's class.
 * Decorative unless labelled. */
export function IssueStateIcon({ kind, size = 16, label, className = "" }: {
  kind: IssueStateKind;
  size?: number;
  /** An accessible name; without one the icon is hidden from assistive technology. */
  label?: string;
  className?: string;
}) {
  const Icon = kind === "draft" ? LockKeyhole
    : kind === "open" ? CircleDot
    : kind === "completed" ? CircleCheck
    : CircleSlash;
  return (
    <Icon
      className={`issue-state-icon is-${kind}${className ? ` ${className}` : ""}`}
      size={size}
      strokeWidth={2}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      {label && <title>{label}</title>}
    </Icon>
  );
}
