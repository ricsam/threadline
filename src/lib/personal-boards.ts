import type { SavedBoard } from "../../shared/types";
import {
  boardConfig,
  canonicalJson as canonical,
  movePersonalCards,
  personalBoardCards,
  type PersonalBoardConfig,
} from "../../shared/saved-board-edits";
export type { PersonalBoard, SavedBoard } from "../../shared/types";
// Card and lane edits are shared with the CLI and MCP view tools.
export {
  boardConfig, configurePersonalLanes, movePersonalCards, personalBoardCards, removePersonalLane, reorderPersonalCards,
  type PersonalBoardConfig,
} from "../../shared/saved-board-edits";
export type SavedBoardCardOp =
  | { kind: "move"; ids: string[]; lane: string; beforeIssueId: string | null }
  | { kind: "remove"; ids: string[] }
  | { kind: "add"; ids: string[]; lane: string };
export function applySavedBoardCardOp(board: PersonalBoardConfig, op: SavedBoardCardOp): PersonalBoardConfig {
  if (op.kind === "remove") {
    const removed = new Set(op.ids);
    return { ...board, cards: board.cards.filter((card) => !removed.has(card.issueId)) };
  }
  if (!board.lanes.includes(op.lane)) return board;
  if (op.kind === "add") {
    const placed = new Set(board.cards.map((card) => card.issueId));
    const additions = [...new Set(op.ids)].filter((id) => !placed.has(id));
    if (!additions.length) return board;
    return { ...board, cards: [...personalBoardCards(board), ...additions.map((issueId) => ({ issueId, lane: op.lane }))] };
  }
  return { ...board, cards: movePersonalCards(board, op.ids, op.lane, op.beforeIssueId) };
}
// Compare exactly what JSON sends: undefined object properties disappear,
// undefined array entries become null, and object key order is immaterial.
const wireConfig = (board: PersonalBoardConfig): PersonalBoardConfig =>
  JSON.parse(JSON.stringify(boardConfig(board)));
const equal = (a: PersonalBoardConfig, b: PersonalBoardConfig) =>
  canonical(wireConfig(a)) === canonical(wireConfig(b));
export type SaveState = "saved" | "saving" | "error" | "conflict";
/** Carry only edits made since submission onto a normalized, authoritative response.
 * Card operations queued during an in-flight write are replayed onto the server's
 * authoritative cards so triggers and synced additions are never overwritten by a
 * stale full-board snapshot.
 */
function rebaseConfig(
  sent: PersonalBoardConfig,
  desired: PersonalBoardConfig,
  saved: SavedBoard,
  queuedCardOps: readonly SavedBoardCardOp[] = [],
): PersonalBoardConfig {
  let next = wireConfig(saved);
  sent = wireConfig(sent);
  for (const key of Object.keys(desired) as (keyof PersonalBoardConfig)[]) {
    if (key === "cards") continue;
    if (canonical(desired[key]) !== canonical(sent[key])) Object.assign(next, { [key]: desired[key] });
  }
  if (queuedCardOps.length) {
    for (const op of queuedCardOps) next = applySavedBoardCardOp(next, op);
    next = wireConfig(next);
  } else if (canonical(desired.cards) !== canonical(sent.cards)) {
    next = { ...next, cards: desired.cards };
  }
  return next;
}
/** One in-flight write. Server cards, sync and normalization are authoritative. */
export class SavedBoardSaveQueue {
  private acknowledged: SavedBoard;
  private desired: PersonalBoardConfig;
  private attempted: PersonalBoardConfig | null = null;
  private inFlightCardOps: SavedBoardCardOp[] = [];
  private queuedCardOps: SavedBoardCardOp[] = [];
  private active = true;
  private running = false;
  private stopped = false;
  private waiters: { resolve: () => void; reject: (error: Error) => void }[] = [];
  get pending() { return this.running || !equal(this.desired, this.acknowledged); }
  constructor(
    board: SavedBoard,
    private patch: (
      config: PersonalBoardConfig,
      revision: number,
    ) => Promise<SavedBoard>,
    private read: () => Promise<SavedBoard>,
    private report: (state: SaveState, error?: string) => void,
    private onAcknowledged?: (board: SavedBoard, cardsChanged: boolean) => void,
  ) {
    this.acknowledged = board;
    this.desired = wireConfig(board);
  }
  dispose() {
    this.active = false;
    this.finish(new Error("Board closed before saving completed."));
  }
  private finish(error?: Error) {
    for (const waiter of this.waiters.splice(0)) {
      if (error) waiter.reject(error); else waiter.resolve();
    }
  }
  private accept(saved: SavedBoard, sent = this.acknowledged as PersonalBoardConfig, attemptAccepted = true) {
    const cardsChanged = canonical(saved.cards) !== canonical(this.acknowledged.cards);
    const replay = attemptAccepted ? this.queuedCardOps : [...this.inFlightCardOps, ...this.queuedCardOps];
    this.inFlightCardOps = [];
    this.queuedCardOps = [...replay];
    this.desired = rebaseConfig(sent, this.desired, saved, replay);
    this.acknowledged = saved;
    if (this.active) this.onAcknowledged?.({ ...saved, ...this.desired }, cardsChanged);
  }
  async save(config: PersonalBoardConfig) {
    this.update(config);
    if (this.stopped) throw new Error("Resolve the board save error before saving more changes.");
    if (!this.pending) return;
    await new Promise<void>((resolve, reject) => this.waiters.push({ resolve, reject }));
  }
  async reload() {
    if (this.pending || this.stopped) throw new Error("Save or reload unsaved changes before refreshing this board.");
    this.running = true;
    this.report("saving");
    try {
      this.accept(await this.read());
    } finally {
      this.running = false;
      // Search/layout edits may arrive during GET. Flush their rebased intent
      // before reporting saved, without putting old synchronized cards back.
      if (this.active) await this.flush();
    }
  }
  update(config: PersonalBoardConfig) {
    this.desired = wireConfig(config);
    if (!this.stopped) void this.flush();
  }
  /** Enqueue a card move/add/remove that replays cleanly over authoritative server
   * responses (including triggered or synced cards), allowing rapid sequential moves. */
  enqueueCardOp(op: SavedBoardCardOp): SavedBoard {
    this.queuedCardOps.push(op);
    this.desired = wireConfig(applySavedBoardCardOp(this.desired, op));
    const projected: SavedBoard = { ...this.acknowledged, ...this.desired };
    if (!this.stopped) void this.flush();
    return projected;
  }
  private async flush() {
    if (!this.active || this.running || this.stopped) return;
    if (equal(this.desired, this.acknowledged)) {
      this.queuedCardOps = [];
      this.report("saved");
      this.finish();
      return;
    }
    this.running = true;
    this.report("saving");
    try {
      while (this.active && !equal(this.desired, this.acknowledged)) {
        this.attempted = this.desired;
        const sent = this.attempted;
        this.inFlightCardOps = this.queuedCardOps.splice(0);
        this.accept(await this.patch(sent, this.acknowledged.revision), sent, true);
      }
      if (this.active) {
        this.queuedCardOps = [];
        this.report("saved");
      }
      this.finish();
    } catch (error) {
      this.stopped = true;
      this.finish(error instanceof Error ? error : new Error("Could not save board."));
      if (this.active)
        this.report(
          "error",
          error instanceof Error ? error.message : "Could not save board.",
        );
    } finally {
      this.running = false;
    }
  }
  async retry() {
    if (!this.active || this.running) return;
    this.running = true;
    this.report("saving");
    try {
      const remote = await this.read();
      if (!this.active) return;
      // A response may have been lost after a successful write. Only retry when
      // the server still contains our baseline or the exact attempted snapshot.
      const unchanged = remote.revision === this.acknowledged.revision && equal(remote, this.acknowledged);
      const acceptedAttempt = remote.revision === this.acknowledged.revision + 1 && this.attempted && equal(remote, this.attempted);
      if (!unchanged && !acceptedAttempt) {
        this.report(
          "conflict",
          "This board changed in another tab or by another member. Reload the saved version to continue; your unsaved changes have not overwritten it.",
        );
        return;
      }
      this.accept(remote, acceptedAttempt ? this.attempted! : this.acknowledged, !!acceptedAttempt);
      this.stopped = false;
    } catch (error) {
      this.report(
        "error",
        error instanceof Error
          ? error.message
          : "Could not check the saved board.",
      );
    } finally {
      this.running = false;
    }
    if (!this.stopped) await this.flush();
  }
}

// Preserve the personal-board API for existing consumers.
export { SavedBoardSaveQueue as PersonalBoardSaveQueue };
