import type { BoardProjectMove, BoardProjectMoveSkip, BoardSettings, Issue, Project } from "../../shared/types";
import { orderedLanes } from "../../shared/board";

const reasons: Record<BoardProjectMoveSkip, string> = {
  notMapped: "its project has no lane mapped here",
  draft: "drafts are not on project boards",
  permission: "you can't edit it",
  archived: "its project is archived",
  laneUnavailable: "its mapped project lane no longer exists",
};

/** Project lane by stable value, with its current name when that board is loaded. */
export function projectLaneName(boards: Record<string, BoardSettings>, projectId: string, lane: string) {
  const board = boards[projectId];
  return board ? orderedLanes([lane], board.customLanes, board.laneLabels)[0]?.label ?? lane : lane;
}

/** Feedback for the best-effort project-board moves of cards that entered mirrored lanes.
 * Issues outside the mirrored projects are expected to stay put and are not reported. */
export function projectMoveNotice(moves: readonly BoardProjectMove[], context: {
  issues: readonly Issue[]; projects: readonly Project[]; boards: Record<string, BoardSettings>;
}): { message: string; variant: "success" | "error" } | null {
  const name = (issueId: string) => {
    const number = context.issues.find((issue) => issue.id === issueId)?.number;
    return number === undefined ? "An issue" : `!${number}`;
  };
  const moved = moves.filter((move) => move.result === "moved");
  const skipped = moves.filter((move) => move.result === "skipped" && move.reason !== "notMapped");
  if (skipped.length) {
    const why = [...new Set(skipped.map((move) => reasons[move.reason!] ?? move.reason))];
    const message = skipped.length === 1
      ? `${name(skipped[0]!.issueId)} was not moved on its project board: ${why[0]}.`
      : `${skipped.length} issues were not moved on their project boards (${why.join("; ")}).`;
    return { message: `${message}${moved.length ? ` ${moved.length} other ${moved.length === 1 ? "issue was" : "issues were"} moved there.` : ""} Synced cards return to their project-board lane.`, variant: "error" };
  }
  if (!moved.length) return null;
  if (moved.length > 1) return { message: `Also moved ${moved.length} issues on their project boards.`, variant: "success" };
  const move = moved[0]!;
  const project = context.projects.find((item) => item.id === move.projectId)?.name ?? "its project";
  return { message: `Also moved ${name(move.issueId)} to ${projectLaneName(context.boards, move.projectId!, move.projectLane!)} on ${project}'s board.`, variant: "success" };
}
