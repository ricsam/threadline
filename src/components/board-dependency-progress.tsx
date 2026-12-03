import type { CSSProperties } from "react";
import type { DependencyProgress } from "../../shared/types";
import "./board-dependency-progress.css";

/** A single lightweight bar, with one segment per dependency up to 20 segments. */
export function BoardDependencyProgress({ issueNumber, progress }: { issueNumber: number; progress?: DependencyProgress }) {
  if (!progress || progress.total <= 0) return null;
  const { total } = progress;
  const closed = Math.min(total, Math.max(0, progress.closed));
  const percent = closed === total ? 100 : Math.min(99, Math.round(closed / total * 100));
  return <span className="board-dependency-progress" role="progressbar"
    aria-label={`Dependencies for issue !${issueNumber}`} aria-valuemin={0} aria-valuemax={total} aria-valuenow={closed}
    aria-valuetext={`${closed} of ${total} dependencies closed (${percent}%)`}>
    <span className="board-dependency-count" aria-hidden="true">{closed} / {total}</span>
    <span className="board-dependency-track" aria-hidden="true" style={{
      "--dependency-segments": Math.min(total, 20),
      "--dependency-completion": `${closed / total * 100}%`,
    } as CSSProperties} />
    <span className="board-dependency-percent" aria-hidden="true">{percent}%</span>
  </span>;
}
