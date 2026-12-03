import type { BoardSettings, Lane } from "../../shared/types";

export type ProjectBoardCardOp =
  | { kind: "reorder"; ids: string[]; lane: Lane; beforeIssueId: string | null }
  | { kind: "move"; ids: string[]; lane: Lane }
  | { kind: "remove"; ids: string[] };

/**
 * Project a card placement operation onto a project board using the server's
 * lane ordering rules, preserving every untouched lane and filtered-out card.
 */
export function applyProjectBoardOperation(board: BoardSettings, op: ProjectBoardCardOp): BoardSettings {
  if (op.kind === "remove") {
    const removed = new Set(op.ids);
    const cards = board.cards.filter((card) => !removed.has(card.issueId));
    return cards.length === board.cards.length ? board : { ...board, cards };
  }
  if (!board.lanes.includes(op.lane)) return board;
  const byId = new Map(board.cards.map((card) => [card.issueId, card]));
  if (op.kind === "move") {
    const movingIds = op.ids.filter((id) => {
      const card = byId.get(id);
      return card !== undefined && card.lane !== op.lane;
    });
    if (!movingIds.length) return board;
    const moving = new Set(movingIds);
    const otherLanes = board.cards.filter((card) => card.lane !== op.lane && !moving.has(card.issueId));
    const destination = board.cards.filter((card) => card.lane === op.lane && !moving.has(card.issueId));
    destination.push(...movingIds.map((issueId) => ({ issueId, lane: op.lane })));
    return { ...board, cards: [...otherLanes, ...destination] };
  }
  const movingIds = op.ids.filter((id) => byId.has(id));
  if (!movingIds.length) return board;
  const moving = new Set(movingIds);
  if (op.beforeIssueId !== null && moving.has(op.beforeIssueId)) return board;
  const otherLanes = board.cards.filter((card) => card.lane !== op.lane && !moving.has(card.issueId));
  const destination = board.cards.filter((card) => card.lane === op.lane && !moving.has(card.issueId));
  const index = op.beforeIssueId === null
    ? destination.length
    : destination.findIndex((card) => card.issueId === op.beforeIssueId);
  if (op.beforeIssueId !== null && index < 0) return board;
  destination.splice(index, 0, ...movingIds.map((issueId) => ({ issueId, lane: op.lane })));
  return { ...board, cards: [...otherLanes, ...destination] };
}

/**
 * Only cross-lane entries into a lane with configured triggers can mutate issue
 * fields (state, labels, comments, related moves). Within-lane reorders,
 * removals and moves into triggerless lanes only change board placement.
 */
export function projectBoardOpMayModifyIssues(
  previous: BoardSettings,
  next: BoardSettings,
  op: ProjectBoardCardOp,
): boolean {
  if (op.kind === "remove") return false;
  const previousLane = new Map(previous.cards.map((card) => [card.issueId, card.lane]));
  const entered = op.ids.some((id) => {
    const lane = previousLane.get(id);
    return lane !== undefined && lane !== op.lane;
  });
  if (!entered) return false;
  return Boolean(previous.laneTriggers?.[op.lane]?.length || next.laneTriggers?.[op.lane]?.length);
}

interface QueuedProjectBoardOp {
  op: ProjectBoardCardOp;
  run: (confirmed: BoardSettings) => Promise<BoardSettings>;
  onSuccess?: (result: { previous: BoardSettings; next: BoardSettings }) => void;
  onError?: (error: unknown) => void;
}

/**
 * Serialized optimistic queue for project-board card moves, reorders and removals.
 * Each user action projects immediately on top of the last confirmed server board
 * so rapid sequential drags never wait for earlier network round trips, while
 * requests execute one at a time in submission order against authoritative server state.
 */
export class ProjectBoardQueue {
  private confirmed: BoardSettings;
  private queue: QueuedProjectBoardOp[] = [];
  private running = false;
  private disposed = false;
  private waiters: (() => void)[] = [];

  constructor(
    initial: BoardSettings,
    private onUpdate: (projected: BoardSettings, pending: boolean) => void,
    private onDrain?: () => void,
  ) {
    this.confirmed = initial;
  }

  get pending(): boolean {
    return this.running || this.queue.length > 0;
  }

  get confirmedBoard(): BoardSettings {
    return this.confirmed;
  }

  projected(): BoardSettings {
    let board = this.confirmed;
    for (const entry of this.queue) board = applyProjectBoardOperation(board, entry.op);
    return board;
  }

  adopt(boardOrUpdater: BoardSettings | ((current: BoardSettings) => BoardSettings)) {
    if (this.disposed) return;
    this.confirmed = typeof boardOrUpdater === "function"
      ? boardOrUpdater(this.confirmed)
      : boardOrUpdater;
    this.onUpdate(this.projected(), this.pending);
  }

  enqueue(
    op: ProjectBoardCardOp,
    run: (confirmed: BoardSettings) => Promise<BoardSettings>,
    hooks?: {
      onSuccess?: (result: { previous: BoardSettings; next: BoardSettings }) => void;
      onError?: (error: unknown) => void;
    },
  ) {
    if (this.disposed) return;
    this.queue.push({ op, run, onSuccess: hooks?.onSuccess, onError: hooks?.onError });
    this.onUpdate(this.projected(), true);
    void this.flush();
  }

  whenIdle(): Promise<void> {
    if (!this.pending || this.disposed) return Promise.resolve();
    return new Promise((resolve) => this.waiters.push(resolve));
  }

  dispose() {
    this.disposed = true;
    this.queue = [];
    for (const resolve of this.waiters.splice(0)) resolve();
  }

  private async flush() {
    if (this.running || this.disposed) return;
    if (!this.queue.length) {
      for (const resolve of this.waiters.splice(0)) resolve();
      return;
    }
    this.running = true;
    let ranAny = false;
    try {
      while (!this.disposed && this.queue.length > 0) {
        ranAny = true;
        const entry = this.queue[0]!;
        const previous = this.confirmed;
        try {
          const next = await entry.run(previous);
          if (this.disposed) break;
          this.confirmed = next;
          this.queue.shift();
          this.onUpdate(this.projected(), this.queue.length > 0);
          entry.onSuccess?.({ previous, next });
        } catch (error) {
          if (this.disposed) break;
          this.queue.shift();
          this.onUpdate(this.projected(), this.queue.length > 0);
          entry.onError?.(error);
        }
      }
    } finally {
      this.running = false;
      if (!this.disposed && ranAny) this.onDrain?.();
      for (const resolve of this.waiters.splice(0)) resolve();
    }
  }
}
